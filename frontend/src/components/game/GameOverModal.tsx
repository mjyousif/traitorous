import {
  BarChart3,
  Crown,
  Eye,
  Flame,
  Handshake,
  Home,
  Table,
  X,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { getPowerMeta, useOptionalMapPack } from '../../map/mapPackStore';
import type {
  AuthUser,
  CampaignStatsResponse,
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { drawPowersOf, isGameOver } from '../../utils/gameOver';
import {
  getMyParticipant,
  getSupplyCenterCounts,
} from '../../utils/gameOverHelpers';
import type { ViewMode } from '../../utils/viewMode';
import { Modal, ModalCloseButton } from '../modal/Modal';
import { CampaignAwardsRow } from '../stats/CampaignAwardsRow';
import { DiplomaticSupportMatrix } from '../stats/DiplomaticSupportMatrix';
import { OpeningsHotSpots } from '../stats/OpeningsHotSpots';
import { StatsOverviewTable } from '../stats/StatsOverviewTable';
import { SupplyCenterTimelineChart } from '../stats/SupplyCenterTimelineChart';
import { useCampaignStats } from '../stats/useCampaignStats';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Spinner } from '../ui/Spinner';
import styles from './GameOverModal.module.css';
import { gameOverCopy } from './gameOverCopy';

export interface GameOverModalProps {
  isOpen: boolean;
  gameState: GameState;
  provinces: Record<string, ProvinceInfo>;
  summary: MultiplayerGameSummary | null;
  authUser: AuthUser | null;
  viewMode: ViewMode;
  onInspectBoard: () => void;
  onReturnToLobby: () => void;
  initialStats?: CampaignStatsResponse | null;
  passcode?: string | null;
}

type WarLedgerTab = 'overview' | 'timeline' | 'diplomacy' | 'battlefield';

export const GameOverModal: React.FC<GameOverModalProps> = ({
  isOpen,
  gameState,
  provinces,
  summary,
  authUser,
  viewMode,
  onInspectBoard,
  onReturnToLobby,
  initialStats = null,
  passcode = null,
}) => {
  const pack = useOptionalMapPack();
  const [activeTab, setActiveTab] = useState<WarLedgerTab>('overview');
  const winner = gameState.winner ?? null;
  const drawPowers = drawPowersOf(gameState);
  const over = isGameOver(gameState);
  const { stats, loading } = useCampaignStats(
    gameState,
    provinces,
    summary,
    isOpen && over,
    initialStats,
    passcode,
  );

  if (!isOpen || !over) return null;

  const standings = getSupplyCenterCounts(gameState, provinces);
  const myParticipant =
    viewMode === 'multiplayer' ? getMyParticipant(summary, authUser) : null;
  const viewerPower: Power | null = myParticipant?.power ?? null;
  const seasonYear = `${gameState.season} ${gameState.year}`;
  const copy = gameOverCopy({
    winner,
    drawPowers,
    viewerPower,
    multiplayer: viewMode === 'multiplayer',
    displayName:
      myParticipant?.display_name || authUser?.displayName || 'Envoy',
    seasonYear,
    winnerCenters:
      standings.find((s) => s.power === winner)?.count ??
      pack?.manifest.victoryCenters ??
      18,
  });
  const { isVictory, badgeText, title, inspectLabel } = copy;
  const crestPowers = winner ? [winner] : drawPowers;
  const crestMeta = getPowerMeta(crestPowers[0]);

  return (
    <Modal
      scrim="raised"
      phone="scroll"
      onBackdropClick={onInspectBoard}
      onEscape={onInspectBoard}
      cardClassName={cx(styles.gameOverModalCard, scrollbarStyles.thin)}
      backdropProps={{ 'data-testid': 'game-over-modal-backdrop' }}
      cardProps={{
        'data-testid': 'game-over-modal',
        'data-victory': String(isVictory),
        'data-result': winner ? 'solo' : 'draw',
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'game-over-modal-title',
      }}
    >
      <div className={styles.gameOverModalHeader}>
        <span className={styles.gameOverBadge}>
          {winner ? <Crown size={14} /> : <Handshake size={14} />}
          <span>{badgeText}</span>
        </span>
        <ModalCloseButton
          aria-label="Close Game Over modal"
          onClick={onInspectBoard}
        >
          <X size={18} />
        </ModalCloseButton>
      </div>

      <div className={styles.gameOverHero}>
        <div
          className={styles.gameOverCrest}
          data-count={crestPowers.length > 1 ? 'many' : undefined}
          style={{
            borderColor: crestMeta.color,
            backgroundColor: crestMeta.lightBg,
          }}
        >
          {crestPowers.map((p) => (
            <PowerFlag
              key={p}
              power={p}
              width={crestPowers.length > 1 ? 24 : 38}
              height={crestPowers.length > 1 ? 16 : 26}
            />
          ))}
        </div>
        <h2 id="game-over-modal-title" className={styles.gameOverTitle}>
          {title}
        </h2>
      </div>

      <p className={styles.gameOverBody}>{copy.body}</p>

      <CampaignAwardsRow awards={stats.awards} />

      <div className={styles.gameOverLedger}>
        <div className={styles.gameOverLedgerHeader}>
          <SegmentedControl<WarLedgerTab>
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel="Campaign War Ledger views"
            semantics="tabs"
            tone="gold"
            size="md"
            className={styles.gameOverTabs}
            options={[
              {
                value: 'overview',
                label: 'War Ledger & Standings',
                icon: <Table size={14} aria-hidden="true" />,
                testId: 'game-over-tab-overview',
              },
              {
                value: 'timeline',
                label: 'SC Timeline',
                icon: <BarChart3 size={14} aria-hidden="true" />,
                testId: 'game-over-tab-timeline',
              },
              {
                value: 'diplomacy',
                label: 'Diplomatic Matrix',
                icon: <Handshake size={14} aria-hidden="true" />,
                testId: 'game-over-tab-diplomacy',
              },
              {
                value: 'battlefield',
                label: 'Openings & Hot Spots',
                icon: <Flame size={14} aria-hidden="true" />,
                testId: 'game-over-tab-battlefield',
              },
            ]}
          />
          <span className={styles.gameOverLedgerMeta}>
            {loading ? (
              <>
                <Spinner size={13} />
                <span>Compiling war ledger…</span>
              </>
            ) : (
              `${stats.turns_resolved} resolved ${stats.turns_resolved === 1 ? 'phase' : 'phases'}`
            )}
          </span>
        </div>

        <div role="tabpanel" aria-busy={loading}>
          {activeTab === 'overview' && (
            <StatsOverviewTable powers={stats.powers} winner={winner} />
          )}
          {activeTab === 'timeline' && (
            <SupplyCenterTimelineChart
              timeline={stats.sc_timeline}
              winner={winner}
            />
          )}
          {activeTab === 'diplomacy' && (
            <DiplomaticSupportMatrix
              powers={stats.powers}
              supportMatrix={stats.support_matrix}
              attackMatrix={stats.attack_matrix}
            />
          )}
          {activeTab === 'battlefield' && (
            <OpeningsHotSpots
              openings={stats.openings}
              hotProvinces={stats.hot_provinces}
            />
          )}
        </div>
      </div>

      <div className={styles.gameOverActions}>
        <button
          type="button"
          className={styles.gameOverPrimaryBtn}
          data-testid="game-over-inspect-btn"
          onClick={onInspectBoard}
        >
          <Eye size={15} />
          <span>{inspectLabel}</span>
        </button>
        <Button
          variant="secondary"
          data-testid="game-over-lobby-btn"
          onClick={onReturnToLobby}
        >
          <Home size={15} />
          <span>Return to Chancellery</span>
        </Button>
      </div>
    </Modal>
  );
};
