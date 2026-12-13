import { AlertTriangle, Wrench } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, readErrorDetail } from '../../lib/api';
import type {
  AdminStatusResponse,
  AuthUser,
  GameState,
  MultiplayerGameSummary,
  Power,
  TurnHistoryEntry,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { CameraPosition } from '../../utils/displayPrefs';
import type { OrderProgress } from '../../utils/orderProgress';
import type { SheetSnap } from '../../utils/sheetHelpers';
import { turnLabel } from '../../utils/turnFormat';
import { ParticipantsAdminSection } from '../admin/ParticipantsAdminSection';
import { PhaseClockSection } from '../admin/PhaseClockSection';
import { TurnControlTab } from '../admin/TurnControlTab';
import macroStyles from '../MacroSidebar.module.css';
import { useConfirm } from '../modal/ConfirmModal';
import { BottomSheet } from '../ui/BottomSheet';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import chromeStyles from '../ui/SidebarChrome.module.css';
import { SidebarCornerToggle } from '../ui/SidebarCornerToggle';
import adminSidebarStyles from './AdminSidebar.module.css';
import styles from './AdminTurnClockSidebar.module.css';
import { CollapsedRail } from './CollapsedRail';

export interface AdminTurnClockSettings {
  isOpen: boolean;
  onClose?: () => void;
  gameId: string;
  gameState: GameState;
  summary?: MultiplayerGameSummary | null;
  user: AuthUser | null;
  onStateUpdated: (newState: GameState) => void;
  onSummaryUpdated?: (summary: MultiplayerGameSummary) => void;
  onToast: (msg: string) => void;
  /** A multiplayer match, which has a turn clock the host can override. */
  hasTurnClock?: boolean;
}

export interface AdminTurnClockSidebarProps {
  variant: 'panel' | 'sheet';
  sheetSnap: SheetSnap;
  onSheetSnapChange?: (snap: SheetSnap) => void;
  collapsed: boolean;
  onToggleCollapse?: () => void;
  cameraPosition?: CameraPosition;
  activePower: Power;
  progress: OrderProgress;
  settings: AdminTurnClockSettings;
}

/**
 * Repurposes the right sidebar (or phone bottom sheet) into the Turn and Clock Settings
 * administrator panel when opened from the top bar Wrench menu.
 */
export function AdminTurnClockSidebar({
  variant,
  sheetSnap,
  onSheetSnapChange,
  collapsed,
  onToggleCollapse,
  cameraPosition = 'top-left',
  activePower,
  progress,
  settings,
}: AdminTurnClockSidebarProps) {
  const {
    isOpen,
    gameId,
    gameState,
    summary,
    onStateUpdated,
    onSummaryUpdated,
    onToast,
    hasTurnClock,
  } = settings;

  const [historyEntries, setHistoryEntries] = useState<TurnHistoryEntry[]>([]);
  const [selectedSnapshotIndex, setSelectedSnapshotIndex] = useState<
    number | null
  >(null);
  const [canRollback, setCanRollback] = useState<boolean>(false);
  const [loadingAction, setLoadingAction] = useState<
    'rollback' | 'set-turn' | null
  >(null);
  const loading = loadingAction !== null;
  const [actionError, setActionError] = useState<string | null>(null);
  const { confirm, confirmModal } = useConfirm();

  const [selectedSeason, setSelectedSeason] = useState<string>(
    gameState.season,
  );
  const [selectedYear, setSelectedYear] = useState<number>(gameState.year);
  const [selectedPhase, setSelectedPhase] = useState<string>(gameState.phase);

  const fetchAdminStatus = useCallback(async () => {
    try {
      const res = await apiFetch('/admin/status', {
        query: { game_id: gameId },
      });
      if (res.ok) {
        const data: AdminStatusResponse = await res.json();
        const entries = data.history_entries ?? [];
        setHistoryEntries(entries);
        setSelectedSnapshotIndex(
          entries.length > 0 ? entries[entries.length - 1].index : null,
        );
        setCanRollback(data.can_rollback);
      }
    } catch (e) {
      console.error('Failed to fetch admin status:', e);
    }
  }, [gameId]);

  useEffect(() => {
    if (isOpen) {
      fetchAdminStatus();
      setSelectedSeason(gameState.season);
      setSelectedYear(gameState.year);
      setSelectedPhase(gameState.phase);
      setActionError(null);
    }
  }, [
    isOpen,
    gameState.phase,
    gameState.year,
    gameState.season,
    fetchAdminStatus,
  ]);

  const handleRollback = async (event: React.MouseEvent) => {
    if (!canRollback) return;
    const selectedEntry = historyEntries.find(
      (entry) => entry.index === selectedSnapshotIndex,
    );
    const targetLabel = selectedEntry ? turnLabel(selectedEntry) : null;
    const ok = await confirm(
      {
        title: targetLabel
          ? `Roll back to ${targetLabel}?`
          : 'Roll back to the previous turn?',
        message: targetLabel
          ? `The game returns to the ${targetLabel} snapshot. Any moves or turns after it will be reverted.`
          : 'The game returns to the previous turn state. Any moves or changes in the current turn will be reverted.',
        confirmLabel: 'Roll back',
      },
      event,
    );
    if (!ok) return;
    setLoadingAction('rollback');
    setActionError(null);
    try {
      const res = await apiFetch('/admin/rollback', {
        method: 'POST',
        query: { game_id: gameId },
        json:
          selectedSnapshotIndex !== null
            ? { snapshot_index: selectedSnapshotIndex }
            : {},
      });
      if (!res.ok) {
        setActionError(await readErrorDetail(res, 'Rollback failed.'));
        return;
      }
      const st: GameState = await res.json();
      onStateUpdated(st);
      onToast(`Turn rolled back to ${turnLabel(st)}!`);
      fetchAdminStatus();
    } catch (e: unknown) {
      setActionError(
        e instanceof Error ? e.message : 'Network error executing rollback.',
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleSetTurn = async () => {
    setLoadingAction('set-turn');
    setActionError(null);
    try {
      const res = await apiFetch('/admin/set-turn', {
        method: 'POST',
        query: { game_id: gameId },
        json: {
          season: selectedSeason,
          year: selectedYear,
          phase: selectedPhase,
        },
      });
      if (!res.ok) {
        setActionError(
          await readErrorDetail(res, 'Failed to adjust turn clock.'),
        );
        return;
      }
      const st: GameState = await res.json();
      onStateUpdated(st);
      onToast(`Clock adjusted to ${st.season} ${st.year} (${st.phase} Phase).`);
    } catch (e: unknown) {
      setActionError(
        e instanceof Error ? e.message : 'Network error setting turn.',
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const bodyContent = (
    <div
      className={styles.adminTurnClockSidebarBody}
      data-testid="admin-tools-modal"
    >
      {actionError && (
        <div className={styles.adminErrorBanner}>
          <AlertTriangle size={15} />
          <span>{actionError}</span>
        </div>
      )}
      <TurnControlTab
        canRollback={canRollback}
        historyEntries={historyEntries}
        selectedSnapshotIndex={selectedSnapshotIndex}
        onSelectSnapshotIndex={setSelectedSnapshotIndex}
        loading={loading}
        loadingAction={loadingAction}
        handleRollback={handleRollback}
        selectedSeason={selectedSeason}
        setSelectedSeason={setSelectedSeason}
        selectedYear={selectedYear}
        setSelectedYear={setSelectedYear}
        selectedPhase={selectedPhase}
        setSelectedPhase={setSelectedPhase}
        handleSetTurn={handleSetTurn}
        useNativeSelect={variant === 'sheet'}
      />
      {hasTurnClock && (
        <PhaseClockSection
          gameId={gameId}
          gameState={gameState}
          onStateUpdated={onStateUpdated}
          onToast={onToast}
          onError={setActionError}
        />
      )}
      {hasTurnClock && summary && !summary.is_sandbox && (
        <ParticipantsAdminSection
          gameId={gameId}
          summary={summary}
          onStateUpdated={onStateUpdated}
          onSummaryUpdated={onSummaryUpdated}
          onToast={onToast}
          onError={setActionError}
          confirm={confirm}
        />
      )}
      {confirmModal}
    </div>
  );

  if (variant === 'sheet') {
    return (
      <BottomSheet
        snap={sheetSnap}
        onSnapChange={(snap) => onSheetSnapChange?.(snap)}
        label="Turn and Clock Settings"
        testId="macro-sidebar"
        peek={
          <div
            className={cx(macroStyles.macroSheetPeek, 'admin-sheet-peek')}
            style={{ borderLeftColor: 'var(--admin-panel-stripe)' }}
          >
            <div className={adminSidebarStyles.adminSidebarHeaderRow}>
              <div className={adminSidebarStyles.adminSidebarTitle}>
                <Wrench
                  size={15}
                  className={adminSidebarStyles.adminSidebarIcon}
                />
                <strong>Turn and Clock Settings</strong>
              </div>
            </div>
          </div>
        }
      >
        <div className={macroStyles.macroSheetBody}>
          <div
            className={cx(
              macroStyles.macroUnitsScrollArea,
              scrollbarStyles.thin,
            )}
          >
            {bodyContent}
          </div>
        </div>
      </BottomSheet>
    );
  }

  if (collapsed) {
    return (
      <aside
        className={cx(chromeStyles.sidebarShell, macroStyles.macroSidebar)}
        data-side="right"
        data-collapsed="true"
        aria-label="Turn and Clock Settings Collapsed"
      >
        {onToggleCollapse &&
          cameraPosition !== 'top-right' &&
          cameraPosition !== 'bottom-right' && (
            <SidebarCornerToggle
              side="right"
              collapsed={true}
              onToggle={onToggleCollapse}
              title="Expand Turn and Clock Settings"
            />
          )}
        <CollapsedRail
          activePower={activePower}
          progress={progress}
          onToggleCollapse={onToggleCollapse}
          cameraPosition={cameraPosition}
          adminMode="turn-clock"
        />
      </aside>
    );
  }

  return (
    <aside
      className={cx(
        chromeStyles.sidebarShell,
        macroStyles.macroSidebar,
        'admin-direct-edit-sidebar',
        'admin-turn-clock-sidebar',
      )}
      data-side="right"
      data-expanded="true"
      data-testid="macro-sidebar"
      aria-label="Turn and Clock Settings"
    >
      {onToggleCollapse &&
        cameraPosition !== 'top-right' &&
        cameraPosition !== 'bottom-right' && (
          <SidebarCornerToggle
            side="right"
            collapsed={false}
            onToggle={onToggleCollapse}
            title="Collapse Right Sidebar"
            ariaLabel="Collapse Right Sidebar"
          />
        )}
      <SidebarBody>
        <div
          className={cx(
            macroStyles.activePowerBanner,
            adminSidebarStyles.adminSidebarBanner,
          )}
          style={{ borderLeft: '4px solid var(--admin-panel-stripe)' }}
        >
          <div className={adminSidebarStyles.adminSidebarHeaderRow}>
            <div className={adminSidebarStyles.adminSidebarTitle}>
              <Wrench
                size={16}
                className={adminSidebarStyles.adminSidebarIcon}
              />
              <h2 className={adminSidebarStyles.adminSidebarHeading}>
                Turn and Clock Settings
              </h2>
            </div>
          </div>
        </div>

        <div
          className={cx(macroStyles.macroUnitsScrollArea, scrollbarStyles.thin)}
        >
          {bodyContent}
        </div>
      </SidebarBody>
    </aside>
  );
}
