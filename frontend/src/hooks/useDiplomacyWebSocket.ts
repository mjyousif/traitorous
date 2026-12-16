import { useCallback, useEffect, useRef, useState } from 'react';
import { notificationStore } from '../lib/notificationStore';
import { pressStore } from '../lib/pressStore';
import { getAuthHeaders } from '../lib/supabase';
import type {
  WebSocketGameUpdate,
  WebSocketLobbyUpdate,
  WebSocketMessage,
} from '../types/diplomacy';
import type { ViewMode } from '../utils/viewMode';

export function getWebSocketUrl(path: string): string {
  const protocol =
    typeof window !== 'undefined' && window.location.protocol === 'https:'
      ? 'wss:'
      : 'ws:';
  const host =
    typeof window !== 'undefined' ? window.location.host : 'localhost:5173';
  return `${protocol}//${host}${path}`;
}

export function resolveWebSocketPath(
  viewMode: ViewMode,
  activeGameId: string | null,
  power?: string | null,
): string | null {
  if (
    viewMode === 'lobby' ||
    viewMode === 'profile' ||
    viewMode === 'settings' ||
    viewMode === 'notifications' ||
    viewMode === 'stats' ||
    viewMode === 'privacy' ||
    viewMode === 'newGame' ||
    viewMode === 'terms'
  )
    return '/ws/lobby';
  if (viewMode === 'sandbox') {
    // Solo sandboxes receive all state updates synchronously from HTTP POST responses.
    return null;
  }
  if (activeGameId) {
    const params = new URLSearchParams();
    // The server waits for an `auth` message first, which says who is connecting and holds the
    // passcode of a private match (`buildAuthMessage`). A browser cannot put an Authorization
    // header on a socket, and a token or passcode in the URL would be logged.
    params.set('handshake', '1');
    // Only picks among the player's own seats; the server never shows another power's orders.
    if (power) params.set('power', power);
    const qs = params.toString();
    return `/ws/games/${encodeURIComponent(activeGameId)}${qs ? `?${qs}` : ''}`;
  }
  return null;
}

/** The first message on a game socket: who is connecting, and the passcode of a private match. */
export function buildAuthMessage(
  token: string | null,
  passcode?: string | null,
): string {
  return JSON.stringify({
    type: 'auth',
    token,
    ...(passcode ? { passcode } : {}),
  });
}

/**
 * Close codes the server sends when retrying cannot help: the game is gone (4004),
 * the passcode is missing or wrong (4403), or too many wrong passcodes came from
 * this address (4429). The hook stops reconnecting and the caller falls back to
 * HTTP polling, which knows who the player is.
 */
export const PERMANENT_CLOSE_CODES: ReadonlySet<number> = new Set([
  4004, 4403, 4429,
]);

export function shouldReconnect(closeCode: number): boolean {
  return closeCode !== 1000 && !PERMANENT_CLOSE_CODES.has(closeCode);
}

/** Base delay for exponential WebSocket reconnect backoff (ms). */
export const RECONNECT_BASE_DELAY_MS = 1000;

/** Ceiling for exponential WebSocket reconnect backoff (ms). */
export const RECONNECT_MAX_DELAY_MS = 30_000;

/**
 * Computes an exponential backoff delay with equal jitter in [capped / 2, capped],
 * capped at RECONNECT_MAX_DELAY_MS, to avoid synchronized reconnect storms.
 */
export function getReconnectDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const capped = Math.min(
    RECONNECT_MAX_DELAY_MS,
    RECONNECT_BASE_DELAY_MS * 2 ** safeAttempt,
  );
  const half = capped / 2;
  const r = Math.min(1, Math.max(0, random()));
  return Math.round(half + r * half);
}

/**
 * Idle timeout while document is hidden before closing the WebSocket to allow Cloud Run to scale to zero.
 * 5 minutes of background inactivity stops keep-alive pings and frees serverless compute.
 */
export const BACKGROUND_DISCONNECT_MS = 5 * 60 * 1000;

/**
 * Idle timeout while document is visible with no user input before closing the WebSocket.
 * Stops Cloud Run active-request billing on tabs left open without interaction; user activity reconnects.
 */
export const IDLE_DISCONNECT_MS = 5 * 60 * 1000;

const USER_ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart'] as const;

/** The bearer token from getAuthHeaders, or null when signed out. */
async function getSocketToken(): Promise<string | null> {
  try {
    const headers = await getAuthHeaders();
    const value = headers.Authorization;
    return value?.startsWith('Bearer ') ? value.slice('Bearer '.length) : null;
  } catch {
    return null;
  }
}

interface UseDiplomacyWebSocketProps {
  activeGameId: string | null;
  viewMode: ViewMode;
  power?: string | null;
  passcode?: string | null;
  /** Changes when the player signs in or out, so the socket reconnects as them. */
  authKey?: string | null;
  onGameUpdate: (update: WebSocketGameUpdate) => void;
  onLobbyUpdate: (update: WebSocketLobbyUpdate) => void;
}

export function useDiplomacyWebSocket({
  activeGameId,
  viewMode,
  power,
  passcode,
  authKey,
  onGameUpdate,
  onLobbyUpdate,
}: UseDiplomacyWebSocketProps) {
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [isIdleDisconnected, setIsIdleDisconnected] = useState<boolean>(false);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const backgroundTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const wasBackgroundDisconnectedRef = useRef<boolean>(false);
  const wasIdleDisconnectedRef = useRef<boolean>(false);
  const wsRef = useRef<WebSocket | null>(null);

  // Keep callback refs fresh without resetting websocket connection
  const onGameUpdateRef = useRef(onGameUpdate);
  onGameUpdateRef.current = onGameUpdate;
  const onLobbyUpdateRef = useRef(onLobbyUpdate);
  onLobbyUpdateRef.current = onLobbyUpdate;

  useEffect(() => {
    let isCancelled = false;
    let reconnectAttempt = 0;

    // Determine target WS endpoint based on current viewMode & activeGameId
    const targetPath = resolveWebSocketPath(viewMode, activeGameId, power);

    if (!targetPath) {
      setIsConnected(false);
      setIsIdleDisconnected(false);
      return;
    }

    const needsHandshake = targetPath.includes('handshake=1');

    const clearIdleTimer = () => {
      if (idleTimerRef.current !== null) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    const clearReconnectTimer = () => {
      if (reconnectTimeoutRef.current !== null) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
    };

    const scheduleReconnect = () => {
      if (isCancelled) return;
      clearReconnectTimer();
      const delayMs = getReconnectDelayMs(reconnectAttempt);
      reconnectAttempt += 1;
      reconnectTimeoutRef.current = window.setTimeout(() => {
        reconnectTimeoutRef.current = null;
        connect();
      }, delayMs);
    };

    const scheduleIdleDisconnect = () => {
      clearIdleTimer();
      idleTimerRef.current = window.setTimeout(() => {
        idleTimerRef.current = null;
        if (!isCancelled && wsRef.current) {
          wasIdleDisconnectedRef.current = true;
          setIsIdleDisconnected(true);
          wsRef.current.close(1000);
        }
      }, IDLE_DISCONNECT_MS);
    };

    const connect = async () => {
      if (isCancelled) return;

      const wsUrl = getWebSocketUrl(targetPath);
      const token = needsHandshake ? await getSocketToken() : null;
      if (isCancelled) return;

      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        // Each socket owns its heartbeat, so a late close from an old socket
        // cannot stop the heartbeat of the one that replaced it.
        let heartbeat: number | null = null;

        ws.onopen = () => {
          if (isCancelled || wsRef.current !== ws) {
            ws.close(1000);
            return;
          }
          reconnectAttempt = 0;
          clearReconnectTimer();
          wasBackgroundDisconnectedRef.current = false;
          wasIdleDisconnectedRef.current = false;
          setIsIdleDisconnected(false);
          if (needsHandshake) {
            ws.send(buildAuthMessage(token, passcode));
          }
          setIsConnected(true);
          if (needsHandshake) pressStore.setSocketOpen(true);
          scheduleIdleDisconnect();

          // Heartbeat ping every 25 seconds to keep proxies & Cloud Run alive
          heartbeat = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25000);
        };

        ws.onmessage = (event) => {
          try {
            const data: WebSocketMessage = JSON.parse(event.data);
            if (data.type === 'game_update') {
              onGameUpdateRef.current(data);
            } else if (data.type === 'lobby_update') {
              onLobbyUpdateRef.current(data);
              // The lobby socket is anonymous: any change may be a turn that told this player.
              notificationStore.requestRefresh();
            } else if (data.type === 'notifications_changed') {
              notificationStore.requestRefresh();
            } else if (data.type === 'press') {
              // The store ignores press for any match or seat but the one on screen.
              pressStore.addMessages(data.game_id, data.power, data.messages);
            } else if (data.type === 'press_read') {
              pressStore.syncReadMarks(
                data.game_id,
                data.power,
                data.last_read,
              );
            }
          } catch (err) {
            console.error('Failed to parse WebSocket message:', err);
          }
        };

        ws.onclose = (event) => {
          if (heartbeat !== null) {
            clearInterval(heartbeat);
            heartbeat = null;
          }
          // A socket that has already been replaced says nothing about the current one.
          if (wsRef.current !== ws) return;
          wsRef.current = null;
          setIsConnected(false);
          pressStore.setSocketOpen(false);
          // Only attempt reconnect if not intentionally closed by navigation/unmount,
          // not suspended by background/idle timeout, and not refused for a reason a retry cannot fix.
          if (
            !isCancelled &&
            !wasBackgroundDisconnectedRef.current &&
            !wasIdleDisconnectedRef.current &&
            shouldReconnect(event.code)
          ) {
            scheduleReconnect();
          }
        };

        ws.onerror = (err) => {
          console.warn('WebSocket connection error:', err);
          // onclose will trigger next and handle reconnection
        };
      } catch (e) {
        console.error('WebSocket connection instantiation error:', e);
        scheduleReconnect();
      }
    };

    connect();

    // Suspend WebSocket after 5 minutes of document being hidden, allowing Cloud Run to scale to zero.
    // When tab becomes visible again, reconnect or refresh state immediately.
    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;

      if (document.visibilityState === 'hidden') {
        if (backgroundTimerRef.current === null) {
          backgroundTimerRef.current = window.setTimeout(() => {
            backgroundTimerRef.current = null;
            if (
              typeof document !== 'undefined' &&
              document.visibilityState === 'hidden' &&
              wsRef.current
            ) {
              wasBackgroundDisconnectedRef.current = true;
              wsRef.current.close(1000);
            }
          }, BACKGROUND_DISCONNECT_MS);
        }
      } else if (document.visibilityState === 'visible') {
        if (backgroundTimerRef.current !== null) {
          clearTimeout(backgroundTimerRef.current);
          backgroundTimerRef.current = null;
        }
        if (
          wasBackgroundDisconnectedRef.current ||
          wasIdleDisconnectedRef.current
        ) {
          wasBackgroundDisconnectedRef.current = false;
          wasIdleDisconnectedRef.current = false;
          setIsIdleDisconnected(false);
          reconnectAttempt = 0;
          clearReconnectTimer();
          connect();
          scheduleIdleDisconnect();
        } else if (
          wsRef.current &&
          wsRef.current.readyState === WebSocket.OPEN
        ) {
          wsRef.current.send(JSON.stringify({ type: 'refresh' }));
          scheduleIdleDisconnect();
        }
      }
    };

    const handleUserActivity = () => {
      if (isCancelled) return;
      if (wasIdleDisconnectedRef.current) {
        wasIdleDisconnectedRef.current = false;
        setIsIdleDisconnected(false);
        reconnectAttempt = 0;
        clearReconnectTimer();
        connect();
        scheduleIdleDisconnect();
      } else if (wsRef.current) {
        scheduleIdleDisconnect();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      for (const eventName of USER_ACTIVITY_EVENTS) {
        window.addEventListener(eventName, handleUserActivity, {
          passive: true,
        });
      }
    }

    return () => {
      isCancelled = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange,
        );
      }
      if (typeof window !== 'undefined') {
        for (const eventName of USER_ACTIVITY_EVENTS) {
          window.removeEventListener(eventName, handleUserActivity);
        }
      }
      if (backgroundTimerRef.current !== null) {
        clearTimeout(backgroundTimerRef.current);
        backgroundTimerRef.current = null;
      }
      clearIdleTimer();
      wasBackgroundDisconnectedRef.current = false;
      wasIdleDisconnectedRef.current = false;
      clearReconnectTimer();
      if (wsRef.current) {
        const ws = wsRef.current;
        wsRef.current = null;
        // Its onclose still clears its own heartbeat.
        ws.close(1000);
      }
      setIsConnected(false);
      setIsIdleDisconnected(false);
      pressStore.setSocketOpen(false);
    };
  }, [viewMode, activeGameId, power, passcode, authKey]);

  const sendPing = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'ping' }));
    }
  }, []);

  /** Asks the server to run the turn clock and send the current state back. */
  const sendRefresh = useCallback((): boolean => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'refresh' }));
      return true;
    }
    return false;
  }, []);

  return { isConnected, isIdleDisconnected, sendPing, sendRefresh };
}
