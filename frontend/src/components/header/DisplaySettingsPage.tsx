import { ArrowLeft } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { cx } from '../../utils/cx';
import type { DisplayPrefs } from '../../utils/displayPrefs';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import { SettingsCategorySidebar } from '../settings/SettingsCategorySidebar';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import {
  DISPLAY_SETTINGS_CATEGORIES,
  type DisplaySettingsCategory,
  DisplaySettingsOptions,
} from './DisplaySettingsMenu';
import styles from './DisplaySettingsPage.module.css';
import { InterfacePreview } from './InterfacePreview';

const CATEGORY_TITLES: Record<DisplaySettingsCategory, string> = {
  interface: 'Interface',
  board: 'Board Appearance',
  theme: 'Theme',
};

export interface DisplaySettingsPageProps {
  prefs: DisplayPrefs;
  aeroThemeEnabled?: boolean;
  onChange: (change: Partial<DisplayPrefs>) => void;
  /** Shown in the upper-right header when opened from a game or sandbox. */
  returnLabel?: string;
  onReturn?: () => void;
}

/**
 * Three-pane Display Settings page (`/display`), matching Account Settings'
 * `LobbyPageShell` and shared `SettingsCategorySidebar` with a unified live preview pane on the right.
 */
export const DisplaySettingsPage: React.FC<DisplaySettingsPageProps> = ({
  prefs,
  aeroThemeEnabled = false,
  onChange,
  returnLabel,
  onReturn,
}) => {
  const [category, setCategory] =
    useState<DisplaySettingsCategory>('interface');

  return (
    <main
      className={cx(styles.displayPage, scrollbarStyles.thin)}
      data-testid="display-settings-page"
    >
      <LobbyPageShell
        title="Display Settings"
        headerActions={
          returnLabel && onReturn ? (
            <Button
              variant="secondary"
              onClick={onReturn}
              data-testid="display-settings-return"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              {returnLabel}
            </Button>
          ) : undefined
        }
      >
        <div className={styles.threePane}>
          <SettingsCategorySidebar
            categories={DISPLAY_SETTINGS_CATEGORIES}
            activeCategory={category}
            onSelect={setCategory}
            ariaLabel="Display settings categories"
            tabIdPrefix="display-page-tab"
            panelId="display-settings-page-tabpanel"
            testIdPrefix="display-category"
          />

          <div
            id="display-settings-page-tabpanel"
            role="tabpanel"
            aria-labelledby={`display-page-tab-${category}`}
            className={styles.optionsPane}
          >
            <h2 className={styles.paneTitle}>{CATEGORY_TITLES[category]}</h2>
            <DisplaySettingsOptions
              prefs={prefs}
              aeroThemeEnabled={aeroThemeEnabled}
              onChange={onChange}
              category={category}
              hidePreview
              variant="page"
            />
          </div>

          <aside
            className={styles.previewPane}
            aria-label="Display settings preview"
            data-testid="display-settings-preview"
          >
            <h2 className={styles.paneTitle}>Preview</h2>
            <InterfacePreview prefs={prefs} />
          </aside>
        </div>
      </LobbyPageShell>
    </main>
  );
};
