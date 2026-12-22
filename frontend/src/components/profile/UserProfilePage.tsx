import { Edit3, LogIn, UserPlus, UserX } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type { AuthUser, MultiplayerGameSummary } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import { CareerStatsGrid } from './CareerStatsGrid';
import { useUserProfile } from './hooks/useUserProfile';
import { InviteToGameModal } from './InviteToGameModal';
import { ProfileGameHistory } from './ProfileGameHistory';
import styles from './UserProfilePage.module.css';

function formatJoinDate(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export interface UserProfilePageProps {
  username: string | null;
  authUser: AuthUser | null;
  myGames: MultiplayerGameSummary[];
  refreshKey?: number;
  onBackToLobby: () => void;
  onOpenAccount: () => void;
  onOpenAuth: (reason?: string) => void;
  onOpenGame: (gameId: string, options?: { openStats?: boolean }) => void;
  onHostNewGame: () => void;
}

export const UserProfilePage: React.FC<UserProfilePageProps> = ({
  username,
  authUser,
  myGames,
  refreshKey = 0,
  onBackToLobby,
  onOpenAccount,
  onOpenAuth,
  onOpenGame,
  onHostNewGame,
}) => {
  const [inviteOpen, setInviteOpen] = useState(false);

  const {
    profile,
    loading,
    errorStatus,
    errorMessage,
    stats,
    statsLoading,
    statsError,
    games,
    gamesLoading,
    gamesError,
    setPage,
    retry,
    retryStats,
    retryGames,
  } = useUserProfile({
    enabled: true,
    username,
    authUserId: authUser?.id ?? null,
    refreshKey,
  });

  const joinLabel = profile ? formatJoinDate(profile.joined_at) : null;
  const subtitle = profile
    ? `@${profile.username}${joinLabel ? ` · Joined ${joinLabel}` : ''}`
    : 'Envoy dossier, career record, and campaign history.';

  const headerActions = profile ? (
    profile.is_self ? (
      <Button
        variant="secondary"
        onClick={onOpenAccount}
        data-testid="profile-edit-btn"
      >
        <Edit3 size={15} />
        <span>Edit Profile</span>
      </Button>
    ) : (
      <Button
        variant="primary"
        onClick={() => {
          if (!authUser) {
            onOpenAuth(
              `Sign in to invite ${profile.display_name} to a campaign.`,
            );
            return;
          }
          setInviteOpen(true);
        }}
        data-testid="profile-invite-btn"
      >
        <UserPlus size={15} />
        <span>Invite to Game</span>
      </Button>
    )
  ) : undefined;

  return (
    <main
      className={cx(styles.profilePage, scrollbarStyles.thin)}
      data-testid="user-profile-page"
    >
      <LobbyPageShell
        title={profile ? profile.display_name : 'Profile'}
        titleTestId={profile ? 'profile-display-name' : undefined}
        subtitle={subtitle}
        headerActions={headerActions}
      >
        {loading && !profile ? (
          <div className={styles.stateCard} data-testid="profile-loading">
            <Spinner size={22} className={styles.spinner} />
            <span>Loading Envoy dossier...</span>
          </div>
        ) : errorStatus === 401 ? (
          <div className={styles.stateCard} data-testid="profile-auth-required">
            <LogIn size={24} className={styles.goldAccent} />
            <h2>Sign In to View Your Profile</h2>
            <p>
              Sign in to track your career win rate, diplomatic metrics, and
              campaign history.
            </p>
            <Button
              variant="primary"
              onClick={() =>
                onOpenAuth('Sign in to view your personal Envoy profile.')
              }
            >
              <LogIn size={15} />
              <span>Sign In / Register</span>
            </Button>
          </div>
        ) : errorStatus === 404 ? (
          <div className={styles.stateCard} data-testid="profile-not-found">
            <UserX size={24} className={styles.mutedAccent} />
            <h2>Envoy Not Found</h2>
            <p>
              {errorMessage ||
                'No player profile matched that username or identifier.'}
            </p>
            <Button variant="secondary" onClick={onBackToLobby}>
              Return to Lobby
            </Button>
          </div>
        ) : errorMessage || !profile ? (
          <div className={styles.stateCard} data-testid="profile-error">
            <p>{errorMessage || 'Unable to load profile.'}</p>
            <Button variant="secondary" onClick={retry}>
              Retry
            </Button>
          </div>
        ) : (
          <>
            <CareerStatsGrid
              stats={stats}
              loading={statsLoading}
              error={statsError}
              onRetry={retryStats}
            />

            {gamesError && (
              <div
                className={styles.stateCard}
                role="alert"
                data-testid="profile-games-error"
              >
                <p>{gamesError}</p>
                <Button variant="secondary" size="sm" onClick={retryGames}>
                  Retry
                </Button>
              </div>
            )}

            {games ? (
              <ProfileGameHistory
                isSelf={profile.is_self}
                targetDisplayName={profile.display_name}
                authUser={authUser}
                sharedGames={games.shared_games}
                historicalGames={games.historical_games}
                onPageChange={setPage}
                onOpenGame={onOpenGame}
                onOpenAuth={() =>
                  onOpenAuth('Sign in to view your shared games.')
                }
              />
            ) : gamesLoading && !gamesError ? (
              <div
                className={styles.stateCard}
                data-testid="profile-games-loading"
              >
                <Spinner size={20} className={styles.spinner} />
                <span>Loading campaign history...</span>
              </div>
            ) : null}

            <InviteToGameModal
              isOpen={inviteOpen}
              targetDisplayName={profile.display_name}
              myGames={myGames}
              onClose={() => setInviteOpen(false)}
              onHostNewGame={onHostNewGame}
            />
          </>
        )}
      </LobbyPageShell>
    </main>
  );
};
