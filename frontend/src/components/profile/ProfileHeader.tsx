import { Calendar, Edit3, UserPlus } from 'lucide-react';
import type React from 'react';
import type { UserProfileResponse } from '../../types/diplomacy';
import { Button } from '../ui/Button';
import styles from './UserProfilePage.module.css';

export interface ProfileHeaderProps {
  profile: UserProfileResponse;
  onEditProfile: () => void;
  onInviteToGame: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'E';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatJoinDate(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export const ProfileHeader: React.FC<ProfileHeaderProps> = ({
  profile,
  onEditProfile,
  onInviteToGame,
}) => {
  const joinLabel = formatJoinDate(profile.joined_at);

  return (
    <section
      className={styles.headerCard}
      data-testid="profile-header"
      aria-label="Envoy identity"
    >
      <div className={styles.identityCluster}>
        <div className={styles.avatarLarge} aria-hidden="true">
          {profile.avatar_url ? (
            <img
              src={profile.avatar_url}
              alt=""
              className={styles.avatarLargeImg}
            />
          ) : (
            <span>{getInitials(profile.display_name)}</span>
          )}
        </div>

        <div className={styles.identityText}>
          <div className={styles.nameRow}>
            <h1
              className={styles.displayName}
              data-testid="profile-display-name"
            >
              {profile.display_name}
            </h1>
            {profile.is_self && <span className={styles.selfPill}>You</span>}
          </div>
          <div className={styles.metaRow}>
            <span
              className={styles.usernameHandle}
              data-testid="profile-handle"
            >
              @{profile.username}
            </span>
            {joinLabel && (
              <>
                <span className={styles.metaDot}>·</span>
                <span
                  className={styles.joinDate}
                  data-testid="profile-join-date"
                >
                  <Calendar size={13} aria-hidden="true" />
                  <span>Joined {joinLabel}</span>
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className={styles.headerActions}>
        {profile.is_self ? (
          <Button
            variant="secondary"
            data-testid="profile-edit-btn"
            onClick={onEditProfile}
          >
            <Edit3 size={14} />
            <span>Edit Profile</span>
          </Button>
        ) : (
          <Button
            variant="primary"
            data-testid="profile-invite-btn"
            onClick={onInviteToGame}
          >
            <UserPlus size={14} />
            <span>Invite to Game</span>
          </Button>
        )}
      </div>
    </section>
  );
};
