import {
  FolderOpen,
  Lock,
  Map as MapIcon,
  Play,
  Plus,
  Rocket,
} from 'lucide-react';
import type React from 'react';
import type { StudioMapListResponse } from '../../utils/studio/studioTypes';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import sectionStyles from '../lobby/LobbySection.module.css';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import { StatusBadge } from '../ui/StatusBadge';
import styles from './StudioHub.module.css';

export interface StudioHubProps {
  isSignedIn: boolean;
  library: StudioMapListResponse;
  loadingLibrary: boolean;
  onCreateNewMap: () => void;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  onOpenMap: (mapId: string, event: React.MouseEvent) => void;
  onPlaytestMap: (mapId: string) => void;
  onHostWithMap: (mapId: string) => void;
}

/**
 * The Map Studio landing page: browse saved drafts and published custom maps,
 * or start designing a new map on a real coastline.
 */
export function StudioHub({
  isSignedIn,
  library,
  loadingLibrary,
  onCreateNewMap,
  onOpenAuth,
  onOpenMap,
  onPlaytestMap,
  onHostWithMap,
}: StudioHubProps) {
  return (
    <div className={`${styles.scrollWrap} ${scrollbarStyles.thin}`}>
      <LobbyPageShell
        title="Map Studio"
        subtitle="Design custom maps on real coastlines with automatic map styles, validate them against the adjudicator, and host matches or playtests."
        testId="studio-hub-panel"
        headerActions={
          <Button
            variant="primary"
            data-testid="studio-hub-new-map-btn"
            onClick={onCreateNewMap}
          >
            <Plus size={16} />
            <span>New Map</span>
          </Button>
        }
      >
        {!isSignedIn ? (
          <section className={sectionStyles.lobbySection}>
            <div className={sectionStyles.lobbyEmptyBox} data-variant="locked">
              <Lock size={22} />
              <div>
                <strong>Sign In to Save Custom Maps</strong>
                <p>
                  You can start designing right away, or sign in to save drafts,
                  run playtests, and publish maps for multiplayer matches.
                </p>
              </div>
              <div className={styles.lockedActions}>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenAuth(undefined, 'signin')}
                >
                  Sign In
                </Button>
                <Button variant="primary" size="sm" onClick={onCreateNewMap}>
                  Start Designing
                </Button>
              </div>
            </div>
          </section>
        ) : loadingLibrary && library.myMaps.length === 0 ? (
          <div className={styles.loadingState} data-testid="studio-hub-loading">
            <Spinner size={20} />
            <span>Loading your maps…</span>
          </div>
        ) : library.myMaps.length === 0 ? (
          <div className={styles.emptyState} data-testid="studio-hub-empty">
            <MapIcon size={32} className={styles.emptyIcon} />
            <h2 className={styles.emptyTitle}>No Custom Maps Yet</h2>
            <p className={styles.emptyDesc}>
              Crop a region from the world map, start from a ready-to-play
              preset, and customize borders, nations, and styles.
            </p>
            <Button
              variant="primary"
              data-testid="studio-hub-create-first-btn"
              onClick={onCreateNewMap}
            >
              <Plus size={16} />
              <span>Create Your First Map</span>
            </Button>
          </div>
        ) : (
          <div className={styles.grid} data-testid="studio-hub-grid">
            {library.myMaps.map((m) => (
              <Card
                key={m.id}
                className={styles.mapCard}
                data-testid={`studio-hub-card-${m.id}`}
              >
                <div className={styles.cardHead}>
                  <h2 className={styles.cardTitle}>{m.name}</h2>
                  <StatusBadge
                    status={m.isPublic ? 'finished' : 'waiting'}
                    size="sm"
                  >
                    {m.isPublic ? 'Published' : 'Draft'}
                  </StatusBadge>
                </div>
                <p className={styles.cardMeta}>
                  {m.powerCount} powers · {m.provinceCount} provinces ·{' '}
                  {m.scCount} SCs
                </p>
                <div className={styles.cardActions}>
                  <Button
                    size="sm"
                    variant="secondary"
                    data-testid={`studio-hub-open-${m.id}`}
                    onClick={(e) => onOpenMap(m.id, e)}
                  >
                    <FolderOpen size={13} />
                    <span>Open</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    data-testid={`studio-hub-playtest-${m.id}`}
                    onClick={() => onPlaytestMap(m.id)}
                  >
                    <Play size={13} />
                    <span>Playtest</span>
                  </Button>
                  {m.isPublic && (
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid={`studio-hub-host-${m.id}`}
                      onClick={() => onHostWithMap(m.id)}
                    >
                      <Rocket size={13} />
                      <span>Host Match</span>
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </LobbyPageShell>
    </div>
  );
}
