import { parseGameRoute } from '../utils/gameRoute';
import { API_BASE } from './apiBase';

export type ClientErrorSource =
  'error_boundary' | 'window_error' | 'unhandled_rejection';

export interface ClientErrorInput {
  message: string;
  componentStack?: string;
  source: ClientErrorSource;
}

const MAX_MESSAGE_LENGTH = 500;
const MAX_STACK_LENGTH = 2000;
const MAX_REPORTS_PER_SESSION = 5;

const URL_QUERY_RE = /(https?:\/\/[^\s?#]+)[?#]\S*/g;
const STANDALONE_QUERY_RE = /\?(?:[A-Za-z0-9_.-]+=[^&\s]*&?)+/g;
const UUID_RE =
  /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;
const GAME_ID_RE = /\b(?:mp|solo|sb|sbx|saved|game)_[A-Za-z0-9_-]{3,}\b/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*\b/g;

let sentCount = 0;
const seenKeys = new Set<string>();

/** Collapse a URL pathname into a parameter-free route template without query or hash. */
export function routeTemplate(pathname?: string): string {
  const path =
    pathname ??
    (typeof window !== 'undefined' ? window.location.pathname : '/');
  const parsed = parseGameRoute({ pathname: path, search: '', hash: '' });
  switch (parsed.kind) {
    case 'game':
      return '/game/:game_id';
    case 'profile':
      return parsed.username ? '/users/:username' : '/profile';
    case 'settings':
      return '/settings';
    case 'display':
      return '/display';
    case 'notifications':
      return '/notifications';
    case 'stats':
      return '/stats';
    case 'privacy':
      return '/privacy';
    case 'newGame':
      return '/new';
    case 'terms':
      return '/terms';
    case 'studio':
      return parsed.mapId ? '/studio/:map_id' : '/studio';
    case 'lobby': {
      const trimmed = path.replace(/\/+$/, '') || '/';
      return trimmed === '/' ? '/' : '/_other';
    }
  }
}

/** Strip IDs, URL queries, emails, and tokens, then trim to `maxLength`. */
export function sanitizeClientErrorText(
  text: string | undefined | null,
  maxLength: number,
): string {
  if (!text) return '';
  const cleaned = text
    .replace(URL_QUERY_RE, '$1')
    .replace(STANDALONE_QUERY_RE, '')
    .replace(JWT_RE, '[token]')
    .replace(EMAIL_RE, '[email]')
    .replace(UUID_RE, '[id]')
    .replace(GAME_ID_RE, '[game_id]')
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength - 3)}...`;
}

function getAppVersion(): string {
  try {
    return typeof __COMMIT_HASH__ !== 'undefined' && __COMMIT_HASH__
      ? __COMMIT_HASH__
      : 'dev';
  } catch {
    return 'dev';
  }
}

/** Reset session deduplication counters (for tests). */
export function resetClientErrorReporter(): void {
  sentCount = 0;
  seenKeys.clear();
}

/** Send a redacted, length-capped error report to `POST /api/client-errors`. */
export function reportClientError({
  message,
  componentStack = '',
  source,
}: ClientErrorInput): void {
  if (sentCount >= MAX_REPORTS_PER_SESSION) return;
  const sanitizedMessage =
    sanitizeClientErrorText(message, MAX_MESSAGE_LENGTH) || 'Client error';
  const sanitizedStack = sanitizeClientErrorText(
    componentStack,
    MAX_STACK_LENGTH,
  );
  const route = routeTemplate();
  const dedupeKey = `${source}:${route}:${sanitizedMessage}`;
  if (seenKeys.has(dedupeKey)) return;
  seenKeys.add(dedupeKey);
  sentCount += 1;

  try {
    void fetch(`${API_BASE}/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        message: sanitizedMessage,
        component_stack: sanitizedStack,
        app_version: getAppVersion(),
        route,
        source,
      }),
    }).catch(() => {});
  } catch {
    // Never throw from error reporting.
  }
}

function reasonToMessage(reason: unknown): string {
  if (reason instanceof Error) return reason.message || reason.name;
  if (typeof reason === 'string') return reason;
  try {
    return JSON.stringify(reason) ?? 'Unhandled rejection';
  } catch {
    return 'Unhandled rejection';
  }
}

/**
 * Listen for uncaught `window.error` and `unhandledrejection` events and forward
 * sanitized summaries to `/api/client-errors`. Returns a cleanup callback.
 */
export function installGlobalErrorHandlers(): () => void {
  if (typeof window === 'undefined') return () => {};

  const onError = (event: ErrorEvent) => {
    const msg =
      event.error instanceof Error
        ? event.error.message || event.error.name
        : event.message || 'Uncaught window error';
    reportClientError({
      message: msg,
      componentStack: event.error instanceof Error ? event.error.stack : '',
      source: 'window_error',
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    reportClientError({
      message: reasonToMessage(event.reason),
      componentStack: event.reason instanceof Error ? event.reason.stack : '',
      source: 'unhandled_rejection',
    });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
