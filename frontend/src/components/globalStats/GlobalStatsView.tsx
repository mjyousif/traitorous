import { ArrowLeft, BarChart3, RefreshCw } from 'lucide-react';
import type React from 'react';
import { DEFAULT_MAP_ID } from '../../map/mapPackLoader';
import type { GlobalStatsResponse } from '../../types/globalStats';
import { cx } from '../../utils/cx';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import { AlliancesMatrix } from './AlliancesMatrix';
import { CommonMovesPanel } from './CommonMovesPanel';
import { CountryResultsTable } from './CountryResultsTable';
import { formatAverage } from './format';
import styles from './GlobalStatsView.module.css';
import { HotSpotsPanel } from './HotSpotsPanel';
import { OpeningsPanel } from './OpeningsPanel';
import { useGlobalStats } from './useGlobalStats';

export interface GlobalStatsViewProps {
  onBackToLobby: () => void;
  mapId?: string;
}

/** The public Statistics page (`/stats`): numbers across every finished multiplayer match. */
export const GlobalStatsView: React.FC<GlobalStatsViewProps> = ({
  onBackToLobby,
  mapId = DEFAULT_MAP_ID,
}) => {
  const { state, retry } = useGlobalStats(mapId);

  return (
    <main
      className={cx(styles.page, scrollbarStyles.thin)}
      data-testid="global-stats-page"
    >
      <div className={styles.inner}>
        <div className={styles.topNavRow}>
          <Button
            variant="ghost"
            size="sm"
            onClick={onBackToLobby}
            data-testid="stats-back-lobby-btn"
          >
            <ArrowLeft size={14} />
            <span>Back to Lobby</span>
          </Button>
        </div>

        <header className={styles.headerCard}>
          <BarChart3 size={26} className={styles.goldAccent} aria-hidden />
          <div className={styles.headerText}>
            <h1 className={styles.title}>Statistics</h1>
            <p className={styles.subtitle}>
              Every finished multiplayer match: which countries win, the moves
              they make, where the fighting is, and who sides with whom.
            </p>
          </div>
        </header>

        {state.status === 'loading' && (
          <div className={styles.stateCard} data-testid="global-stats-loading">
            <Spinner size={22} label="Loading statistics" />
            <p>Adding up the finished games…</p>
          </div>
        )}

        {state.status === 'error' && (
          <div className={styles.stateCard} data-testid="global-stats-error">
            <p>{state.message}</p>
            <Button variant="secondary" size="sm" onClick={retry}>
              <RefreshCw size={14} />
              <span>Try Again</span>
            </Button>
          </div>
        )}

        {state.status === 'ready' && <StatsBody data={state.data} />}
      </div>
    </main>
  );
};

const StatsBody: React.FC<{ data: GlobalStatsResponse }> = ({ data }) => {
  if (data.games === 0) {
    return (
      <div className={styles.stateCard} data-testid="global-stats-empty">
        <h2>No Finished Games Yet</h2>
        <p>
          Statistics appear here once multiplayer matches are played to the end.
        </p>
      </div>
    );
  }
  if (data.totals === null) {
    return (
      <div className={styles.stateCard} data-testid="global-stats-too-few">
        <h2>Almost There</h2>
        <p>
          Statistics appear once {data.min_games} games have finished (
          {data.games} so far), so no single match can be picked out.
        </p>
      </div>
    );
  }

  const t = data.totals;
  const tiles = [
    { label: 'Finished Games', value: String(t.games) },
    { label: 'Avg Length', value: `${formatAverage(t.avg_years)} yrs` },
    { label: 'Avg Turns', value: formatAverage(t.avg_movement_turns) },
    { label: 'Orders Given', value: t.orders.toLocaleString() },
  ];
  return (
    <>
      <div className={styles.tiles} data-testid="global-stats-totals">
        {tiles.map((tile) => (
          <div key={tile.label} className={styles.tile}>
            <span className={styles.tileValue}>{tile.value}</span>
            <span className={styles.tileLabel}>{tile.label}</span>
          </div>
        ))}
      </div>
      <CountryResultsTable rows={data.countries} />
      <CommonMovesPanel groups={data.common_moves} />
      <HotSpotsPanel
        hotSpots={data.hot_spots}
        heatmap={data.heatmap}
        games={data.games}
        minGames={data.min_games}
        mapId={data.map_id}
      />
      <AlliancesMatrix alliances={data.alliances} />
      <OpeningsPanel
        openings={data.openings}
        progress={data.openings_progress}
      />
    </>
  );
};
