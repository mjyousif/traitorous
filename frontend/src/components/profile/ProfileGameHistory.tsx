import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Lock,
  Play,
  Users,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type {
  AuthUser,
  HistoricalGamesPage,
  SharedGameEntry,
} from '../../types/diplomacy';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import { SegmentedControl } from '../ui/SegmentedControl';
import styles from './ProfileGameHistory.module.css';

export interface ProfileGameHistoryProps {
  isSelf: boolean;
  targetDisplayName: string;
  authUser: AuthUser | null;
  sharedGames: SharedGameEntry[];
  historicalGames: HistoricalGamesPage;
  onPageChange: (nextPage: number) => void;
  onOpenGame: (gameId: string, options?: { openStats?: boolean }) => void;
  onOpenAuth: () => void;
}

type HistoryTab = 'historical' | 'shared';

export const ProfileGameHistory: React.FC<ProfileGameHistoryProps> = ({
  isSelf,
  targetDisplayName,
  authUser,
  sharedGames,
  historicalGames,
  onPageChange,
  onOpenGame,
  onOpenAuth,
}) => {
  const [activeTab, setActiveTab] = useState<HistoryTab>('historical');
  const effectiveTab: HistoryTab = isSelf ? 'historical' : activeTab;

  const totalPages = Math.max(
    1,
    Math.ceil(historicalGames.total / Math.max(1, historicalGames.page_size)),
  );

  return (
    <section
      className={styles.historySection}
      data-testid="profile-game-history"
    >
      <div className={styles.historyHeader}>
        {isSelf ? (
          <h2 className={styles.sectionTitle}>
            Historical Games ({historicalGames.total})
          </h2>
        ) : (
          <SegmentedControl<HistoryTab>
            value={effectiveTab}
            onChange={setActiveTab}
            ariaLabel="Profile game history tabs"
            semantics="tabs"
            tone="gold"
            size="md"
            options={[
              {
                value: 'historical',
                label: `Historical Games (${historicalGames.total})`,
                testId: 'profile-tab-historical',
              },
              {
                value: 'shared',
                label: `Shared Games (${sharedGames.length})`,
                icon: <Users size={14} aria-hidden="true" />,
                testId: 'profile-tab-shared',
              },
            ]}
          />
        )}
      </div>

      {effectiveTab === 'historical' ? (
        <div
          role="tabpanel"
          data-testid="profile-historical-panel"
          className={styles.historyPanel}
        >
          {historicalGames.items.length === 0 ? (
            <div
              className={styles.emptyBox}
              data-testid="profile-historical-empty"
            >
              No completed public campaigns recorded yet.
            </div>
          ) : (
            <>
              <ul className={styles.gameList}>
                {historicalGames.items.map((item) => {
                  const meta = getPowerMeta(item.power);
                  return (
                    <li
                      key={item.game_id}
                      className={styles.gameRow}
                      data-testid={`historical-game-${item.game_id}`}
                    >
                      <div className={styles.gameRowLeft}>
                        <PowerFlag power={item.power} width={22} height={15} />
                        <div className={styles.gameRowText}>
                          <div className={styles.gameRowTitle}>{item.name}</div>
                          <div className={styles.gameRowMeta}>
                            <span>{item.map_name}</span>
                            <span>·</span>
                            <span>{meta.shortName}</span>
                            <span>·</span>
                            <span>
                              {item.season} {item.year}
                            </span>
                            <span>·</span>
                            <span>{item.final_sc_count} SCs</span>
                          </div>
                        </div>
                      </div>

                      <div className={styles.gameRowRight}>
                        <span
                          className={styles.resultBadge}
                          data-result={item.result.toLowerCase()}
                        >
                          {item.result}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          data-testid={`historical-replay-${item.game_id}`}
                          onClick={() =>
                            onOpenGame(item.game_id, { openStats: true })
                          }
                        >
                          <BarChart3 size={13} />
                          <span>Stats &amp; Replay</span>
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {totalPages > 1 && (
                <div
                  className={styles.pager}
                  data-testid="profile-history-pager"
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={historicalGames.page <= 1}
                    onClick={() => onPageChange(historicalGames.page - 1)}
                    data-testid="profile-history-prev"
                  >
                    <ChevronLeft size={14} />
                    <span>Previous</span>
                  </Button>
                  <span className={styles.pagerInfo}>
                    Page {historicalGames.page} of {totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={historicalGames.page >= totalPages}
                    onClick={() => onPageChange(historicalGames.page + 1)}
                    data-testid="profile-history-next"
                  >
                    <span>Next</span>
                    <ChevronRight size={14} />
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          data-testid="profile-shared-panel"
          className={styles.historyPanel}
        >
          {!authUser ? (
            <div className={styles.emptyBox}>
              <p>Sign in to see games you share with {targetDisplayName}.</p>
              <Button variant="primary" size="sm" onClick={onOpenAuth}>
                Sign In
              </Button>
            </div>
          ) : sharedGames.length === 0 ? (
            <div className={styles.emptyBox} data-testid="profile-shared-empty">
              You have no shared campaigns with {targetDisplayName} yet.
            </div>
          ) : (
            <ul className={styles.gameList}>
              {sharedGames.map((sg) => {
                const viewerMeta = getPowerMeta(sg.viewer_power);
                const targetMeta = getPowerMeta(sg.target_power);
                return (
                  <li
                    key={sg.game_id}
                    className={styles.gameRow}
                    data-testid={`shared-game-${sg.game_id}`}
                  >
                    <div className={styles.gameRowLeft}>
                      <div className={styles.gameRowText}>
                        <div className={styles.gameRowTitleLine}>
                          <span className={styles.gameRowTitle}>{sg.name}</span>
                          {sg.is_private && (
                            <span className={styles.privateChip}>
                              <Lock size={10} />
                              <span>Private</span>
                            </span>
                          )}
                        </div>
                        <div className={styles.sharedPowersRow}>
                          <span className={styles.sharedPowerBadge}>
                            <PowerFlag
                              power={sg.viewer_power}
                              width={16}
                              height={11}
                            />
                            <span>You: {viewerMeta.shortName}</span>
                          </span>
                          <span className={styles.metaDot}>vs</span>
                          <span className={styles.sharedPowerBadge}>
                            <PowerFlag
                              power={sg.target_power}
                              width={16}
                              height={11}
                            />
                            <span>
                              {targetDisplayName}: {targetMeta.shortName}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className={styles.gameRowRight}>
                      <span
                        className={styles.statusChip}
                        data-status={sg.status}
                      >
                        {sg.outcome
                          ? sg.outcome
                          : sg.status === 'waiting'
                            ? 'Lobby'
                            : `${sg.season} ${sg.year}`}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onOpenGame(sg.game_id)}
                      >
                        <Play size={12} />
                        <span>Open</span>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};
