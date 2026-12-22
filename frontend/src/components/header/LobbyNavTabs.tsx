import {
  BarChart2,
  FlaskConical,
  KeyRound,
  Map as MapIcon,
  PlusCircle,
  Settings,
  SlidersHorizontal,
  Swords,
  User,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button';
import styles from './LobbyNavTabs.module.css';

export type LobbyHomeTab = 'games' | 'sandboxes' | 'join';
export type TopNavTab = LobbyHomeTab | 'host' | 'profile' | 'stats' | 'studio';
export type JoinMode = 'public' | 'private';

export interface LobbyNavTabsProps {
  activeTab: TopNavTab | null;
  profileLabel?: string | null;
  sandboxCount?: number;
  showStudio?: boolean;
  onSelectTab: (tab: TopNavTab) => void;
  onOpenAccount?: () => void;
  onOpenDisplaySettings?: () => void;
}

/**
 * Top-bar navigation tabs for switching between Games, Sandboxes,
 * Stats, Studio (/studio), and Profile (username) on the right.
 */
export const LobbyNavTabs: React.FC<LobbyNavTabsProps> = ({
  activeTab,
  profileLabel = null,
  showStudio = false,
  onSelectTab,
  onOpenAccount,
  onOpenDisplaySettings,
}) => {
  const navRef = useRef<HTMLDivElement>(null);
  const hadIndicatorRef = useRef(false);
  const [gamesMenuOpen, setGamesMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [indicator, setIndicator] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    animate: boolean;
  } | null>(null);

  const measureActiveTab = useCallback(() => {
    const navEl = navRef.current;
    if (!navEl) return;
    const activeEl = navEl.querySelector<HTMLElement>('[data-active="true"]');
    if (!activeEl || activeEl.offsetWidth === 0) {
      hadIndicatorRef.current = false;
      setIndicator(null);
      return;
    }
    const animate = hadIndicatorRef.current;
    hadIndicatorRef.current = true;
    let left = 0;
    let top = 0;
    let el: HTMLElement | null = activeEl;
    while (el && el !== navEl) {
      left += el.offsetLeft;
      top += el.offsetTop;
      el = el.offsetParent as HTMLElement | null;
    }
    setIndicator({
      left,
      top,
      width: activeEl.offsetWidth,
      height: activeEl.offsetHeight,
      animate,
    });
  }, []);

  useLayoutEffect(() => {
    measureActiveTab();
    const navEl = navRef.current;
    if (!navEl || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      measureActiveTab();
    });
    observer.observe(navEl);
    return () => observer.disconnect();
  }, [measureActiveTab, activeTab, profileLabel, showStudio]);

  const gamesSelected =
    activeTab === 'games' || activeTab === 'join' || activeTab === 'host';
  const resolvedActiveTab = gamesSelected ? 'games' : activeTab;
  const gamesTabLabel =
    activeTab === 'games'
      ? 'My Games'
      : activeTab === 'join'
        ? 'Join Game'
        : activeTab === 'host'
          ? 'Host Game'
          : 'Games';

  const gamesTabIcon =
    activeTab === 'join' ? (
      <KeyRound size={16} aria-hidden="true" />
    ) : activeTab === 'host' ? (
      <PlusCircle size={16} aria-hidden="true" />
    ) : (
      <Swords size={16} aria-hidden="true" />
    );

  return (
    <nav aria-label="Primary navigation">
      <div
        ref={navRef}
        className={styles.navTabs}
        role="tablist"
        aria-label="Homepage navigation"
        data-active-tab={resolvedActiveTab ?? undefined}
        data-testid="lobby-nav-tabs"
      >
        {indicator && (
          <span
            className={styles.activeIndicator}
            data-animate={indicator.animate ? 'true' : undefined}
            aria-hidden="true"
            style={{
              transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
              width: `${indicator.width}px`,
              height: `${indicator.height}px`,
            }}
          />
        )}
        <div
          className={styles.gamesMenuWrap}
          onMouseEnter={() => setGamesMenuOpen(true)}
          onMouseLeave={() => setGamesMenuOpen(false)}
        >
          <Button
            variant="ghost"
            role="tab"
            aria-selected={gamesSelected}
            aria-haspopup="menu"
            aria-expanded={gamesMenuOpen}
            data-tab="games"
            data-active={gamesSelected ? 'true' : undefined}
            data-testid="lobby-tab-games"
            className={styles.navTabOption}
            onMouseEnter={() => setGamesMenuOpen(true)}
            onClick={() => {
              setGamesMenuOpen(false);
              onSelectTab('games');
            }}
          >
            {gamesTabIcon}
            <span>{gamesTabLabel}</span>
          </Button>

          {gamesMenuOpen && (
            <div className={styles.gamesDropdownBridge}>
              <div
                className={styles.gamesDropdown}
                role="menu"
                aria-label="Games menu"
                data-testid="lobby-games-dropdown"
              >
                <button
                  type="button"
                  role="menuitem"
                  className={styles.gamesDropdownItem}
                  data-testid="lobby-games-menu-my-games"
                  onClick={() => {
                    setGamesMenuOpen(false);
                    onSelectTab('games');
                  }}
                >
                  <Swords size={15} aria-hidden="true" />
                  <span>My Games</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.gamesDropdownItem}
                  data-testid="lobby-games-menu-join"
                  onClick={() => {
                    setGamesMenuOpen(false);
                    onSelectTab('join');
                  }}
                >
                  <KeyRound size={15} aria-hidden="true" />
                  <span>Join Game</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.gamesDropdownItem}
                  data-testid="lobby-games-menu-host"
                  onClick={() => {
                    setGamesMenuOpen(false);
                    onSelectTab('host');
                  }}
                >
                  <PlusCircle size={15} aria-hidden="true" />
                  <span>Host Game</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <Button
          variant="ghost"
          role="tab"
          aria-selected={activeTab === 'sandboxes'}
          data-tab="sandboxes"
          data-active={activeTab === 'sandboxes' ? 'true' : undefined}
          data-testid="lobby-tab-sandboxes"
          className={styles.navTabOption}
          onClick={() => onSelectTab('sandboxes')}
        >
          <FlaskConical size={16} aria-hidden="true" />
          <span>Sandboxes</span>
        </Button>

        {showStudio && (
          <Button
            variant="ghost"
            role="tab"
            aria-selected={activeTab === 'studio'}
            data-tab="studio"
            data-active={activeTab === 'studio' ? 'true' : undefined}
            data-testid="lobby-tab-studio"
            className={styles.navTabOption}
            onClick={() => onSelectTab('studio')}
          >
            <MapIcon size={16} aria-hidden="true" />
            <span>Studio</span>
          </Button>
        )}

        {profileLabel && (
          <div
            className={styles.gamesMenuWrap}
            onMouseEnter={() => setProfileMenuOpen(true)}
            onMouseLeave={() => setProfileMenuOpen(false)}
          >
            <Button
              variant="ghost"
              role="tab"
              aria-selected={activeTab === 'profile' || activeTab === 'stats'}
              aria-haspopup="menu"
              aria-expanded={profileMenuOpen}
              data-tab="profile"
              data-active={
                activeTab === 'profile' || activeTab === 'stats'
                  ? 'true'
                  : undefined
              }
              data-testid="lobby-tab-profile"
              className={styles.navTabOption}
              onMouseEnter={() => setProfileMenuOpen(true)}
              onClick={() => {
                setProfileMenuOpen(false);
                onSelectTab('profile');
              }}
            >
              <User size={16} aria-hidden="true" />
              <span className={styles.profileLabel}>{profileLabel}</span>
            </Button>

            {profileMenuOpen && (
              <div className={styles.gamesDropdownBridge}>
                <div
                  className={styles.gamesDropdown}
                  role="menu"
                  aria-label="User menu"
                  data-testid="lobby-profile-dropdown"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.gamesDropdownItem}
                    data-testid="lobby-profile-menu-profile"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onSelectTab('profile');
                    }}
                  >
                    <User size={15} aria-hidden="true" />
                    <span>Profile</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.gamesDropdownItem}
                    data-testid="lobby-profile-menu-stats"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onSelectTab('stats');
                    }}
                  >
                    <BarChart2 size={15} aria-hidden="true" />
                    <span>Stats</span>
                  </button>
                  {onOpenAccount && (
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.gamesDropdownItem}
                      data-testid="lobby-profile-menu-account"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onOpenAccount();
                      }}
                    >
                      <Settings size={15} aria-hidden="true" />
                      <span>Account Settings</span>
                    </button>
                  )}
                  {onOpenDisplaySettings && (
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.gamesDropdownItem}
                      data-testid="lobby-profile-menu-display"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onOpenDisplaySettings();
                      }}
                    >
                      <SlidersHorizontal size={15} aria-hidden="true" />
                      <span>Display Settings</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </nav>
  );
};
