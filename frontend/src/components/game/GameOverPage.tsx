import {
  Award,
  BarChart3,
  Compass,
  Eye,
  Flame,
  Handshake,
  Home,
  Table,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useOptionalMapPack } from '../../map/mapPackStore';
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
import { Modal, ModalFooter } from '../modal/Modal';
import { ModalBody, ModalHeader } from '../modal/ModalPrimitives';
import {
  type SettingsCategoryItem,
  SettingsCategorySidebar,
} from '../settings/SettingsCategorySidebar';
import { CampaignAwardsRow } from '../stats/CampaignAwardsRow';
import { DiplomaticSupportMatrix } from '../stats/DiplomaticSupportMatrix';
import { OpeningsHotSpots } from '../stats/OpeningsHotSpots';
import { StatsOverviewTable } from '../stats/StatsOverviewTable';
import { SupplyCenterTimelineChart } from '../stats/SupplyCenterTimelineChart';
import { useCampaignStats } from '../stats/useCampaignStats';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './GameOverPage.module.css';
import { gameOverCopy } from './gameOverCopy';

export interface GameOverPageProps {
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

type WarLedgerTab =
  'overview' | 'awards' | 'timeline' | 'diplomacy' | 'openings' | 'battlefield';

const LEDGER_CATEGORIES: readonly SettingsCategoryItem<WarLedgerTab>[] = [
  { id: 'overview', label: 'Standings', icon: Table },
  { id: 'awards', label: 'Awards', icon: Award },
  { id: 'timeline', label: 'Timeline', icon: BarChart3 },
  { id: 'diplomacy', label: 'Diplomacy', icon: Handshake },
  { id: 'openings', label: 'Openings', icon: Compass },
  { id: 'battlefield', label: 'Hot Spots', icon: Flame },
];

const CATEGORY_TITLES: Record<WarLedgerTab, string> = {
  overview: 'Standings',
  awards: 'Campaign Awards',
  timeline: 'Supply Center Timeline',
  diplomacy: 'Diplomatic Matrix',
  openings: 'First-Turn Openings',
  battlefield: 'Most Fought-Over Provinces',
};

/**
 * Full-page campaign conclusion view using the shared `LobbyPageShell` and
 * `SettingsCategorySidebar` two-pane layout (matching Account & Display Settings).
 */
export const GameOverPage: React.FC<GameOverPageProps> = ({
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
  const victors = winner ? [winner] : drawPowers;
  const victorCenters =
    standings.find((s) => s.power === victors[0])?.count ?? 0;
  const copy = gameOverCopy({
    winner,
    drawPowers,
    viewerPower,
    multiplayer: viewMode === 'multiplayer',
    displayName:
      myParticipant?.display_name || authUser?.displayName || 'Envoy',
    seasonYear,
    endYear: gameState.end_year_reached
      ? (gameState.rules?.end_year ?? null)
      : null,
    passedOver: standings.some(
      (s) => !victors.includes(s.power) && s.count >= victorCenters,
    ),
    winnerCenters:
      standings.find((s) => s.power === winner)?.count ??
      pack?.manifest.victoryCenters ??
      18,
  });
  const { isVictory, title, inspectLabel } = copy;

  return (
    <Modal
      scrim="raised"
      phone="fit"
      onBackdropClick={onInspectBoard}
      onEscape={onInspectBoard}
      cardClassName={styles.modalCard}
      backdropProps={{ 'data-testid': 'game-over-modal-backdrop' }}
      cardProps={{
        'data-testid': 'game-over-modal',
        'data-victory': String(isVictory),
        'data-result': winner ? 'solo' : 'draw',
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'game-over-page-title',
      }}
    >
      <ModalHeader
        title={title}
        titleId="game-over-page-title"
        className={styles.header}
        subtitle={
          <span className={styles.hero}>
            <span className={styles.crest}>
              {victors.map((p) => (
                <PowerFlag
                  key={p}
                  power={p}
                  width={victors.length > 1 ? 22 : 24}
                  height={victors.length > 1 ? 15 : 16}
                />
              ))}
            </span>
            <span className={styles.summary}>{copy.body}</span>
          </span>
        }
        onClose={onInspectBoard}
        closeLabel="Close Game Over modal"
        bordered
      />

      <ModalBody flush className={styles.modalBody}>
        <div className={styles.twoPane}>
          <div className={styles.sidebarPane}>
            <SettingsCategorySidebar
              categories={LEDGER_CATEGORIES}
              activeCategory={activeTab}
              onSelect={setActiveTab}
              ariaLabel="Campaign War Ledger views"
              tabIdPrefix="game-over-tab-btn"
              panelId="game-over-tabpanel"
              testIdPrefix="game-over-tab"
            />
          </div>

          <div
            id="game-over-tabpanel"
            role="tabpanel"
            aria-labelledby={`game-over-tab-btn-${activeTab}`}
            aria-busy={loading}
            className={cx(styles.panePanel, scrollbarStyles.thin)}
          >
            <div className={styles.paneHeader}>
              <h2 className={styles.paneTitle}>{CATEGORY_TITLES[activeTab]}</h2>
              <span className={styles.paneMeta}>
                {loading ? (
                  <>
                    <Spinner size={12} />
                    <span>Loading…</span>
                  </>
                ) : (
                  `${stats.turns_resolved} resolved ${stats.turns_resolved === 1 ? 'phase' : 'phases'}`
                )}
              </span>
            </div>

            {activeTab === 'overview' && (
              <StatsOverviewTable powers={stats.powers} winner={winner} />
            )}
            {activeTab === 'awards' &&
              (stats.awards.length > 0 ? (
                <CampaignAwardsRow awards={stats.awards} />
              ) : (
                <p className={styles.emptyNote}>No awards for this match.</p>
              ))}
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
            {activeTab === 'openings' && (
              <OpeningsHotSpots openings={stats.openings} section="openings" />
            )}
            {activeTab === 'battlefield' && (
              <OpeningsHotSpots
                hotProvinces={stats.hot_provinces}
                ownership={gameState.ownership}
                section="hot"
              />
            )}
          </div>
        </div>
      </ModalBody>

      <ModalFooter>
        <Button
          variant="secondary"
          data-testid="game-over-inspect-btn"
          onClick={onInspectBoard}
        >
          <Eye size={15} aria-hidden="true" />
          <span>{inspectLabel}</span>
        </Button>
        <Button
          variant="ghost"
          data-testid="game-over-lobby-btn"
          onClick={onReturnToLobby}
        >
          <Home size={15} aria-hidden="true" />
          <span>Lobby</span>
        </Button>
      </ModalFooter>
    </Modal>
  );
};
