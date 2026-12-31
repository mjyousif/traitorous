import { FolderOpen, Globe, Map as MapIcon, Play, Save } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import {
  returnFocusToTrigger,
  useDismissableLayer,
} from '../../hooks/useDismissableLayer';
import { cx } from '../../utils/cx';
import type { StudioHeaderState } from '../studio/studioHeaderTypes';
import { MenuItem } from '../ui/MenuItem';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import gameStyles from './GameSettingsMenu.module.css';
import popoverStyles from './HeaderPopover.module.css';

export interface StudioSettingsMenuProps {
  studio: StudioHeaderState;
}

/**
 * Top-bar Map Studio menu reusing `GameSettingsMenu` / `HeaderPopover` / `MenuItem`
 * chrome. Shows the draft name & status at the top, followed by Save, Playtest,
 * and library actions.
 */
export function StudioSettingsMenu({ studio }: StudioSettingsMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();

  const onDraft = studio.hasActiveDraft;
  const displayName = onDraft ? studio.draftName : 'New World Map';
  const statusLabel = studio.loadingMap
    ? 'Loading...'
    : !onDraft
      ? 'Map Studio'
      : studio.isPublic
        ? studio.dirty
          ? 'Published (Unsaved)'
          : 'Published'
        : studio.dirty
          ? 'Unsaved Draft'
          : 'Draft';

  const closeMenu = () => {
    returnFocusToTrigger(rootRef, toggleRef);
    setOpen(false);
  };

  useDismissableLayer({
    open,
    rootRef,
    onDismiss: closeMenu,
    restoreFocusRef: toggleRef,
  });

  return (
    <div className={popoverStyles.root} ref={rootRef}>
      <button
        ref={toggleRef}
        type="button"
        data-testid="studio-settings-trigger"
        className={cx(popoverStyles.trigger, gameStyles.gameSettingsTrigger)}
        data-open={open}
        aria-label="Map Studio Menu"
        title="Map Studio Menu"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? closeMenu() : setOpen(true))}
      >
        <MapIcon size={15} />
      </button>

      {open && (
        <div
          id={panelId}
          className={cx(
            popoverStyles.panel,
            gameStyles.gameSettingsPanel,
            scrollbarStyles.thin,
          )}
          data-surface="card"
          data-testid="studio-settings-panel"
          role="dialog"
          aria-label="Map Studio Menu"
        >
          <div className={popoverStyles.view}>
            <div className={gameStyles.gameHeaderSwitcher}>
              <div className={gameStyles.gameHeaderText}>
                <div
                  className={gameStyles.gameSettingsSubtitle}
                  data-testid="studio-settings-name"
                >
                  <span className={gameStyles.gameHeaderIcon} aria-hidden="true">
                    <MapIcon
                      size={14}
                      className={gameStyles.gameSettingsTypeCrown}
                    />
                  </span>
                  <span className={gameStyles.gameSettingsSubtitleText}>
                    {displayName}
                  </span>
                </div>
                <div
                  className={gameStyles.gameSettingsType}
                  data-testid="studio-settings-status"
                >
                  <span>{statusLabel}</span>
                </div>
              </div>
            </div>

            <div
              className={cx(
                popoverStyles.divider,
                gameStyles.gameHeaderDivider,
              )}
            />

            <div
              className={cx(popoverStyles.menuList, gameStyles.gameMenuList)}
            >
              <MenuItem
                data-testid="studio-save-btn"
                disabled={
                  !onDraft ||
                  studio.saving ||
                  studio.loadingMap ||
                  studio.rulesChanged
                }
                onClick={() => {
                  closeMenu();
                  studio.onSave();
                }}
              >
                <Save size={15} />
                <span>{studio.saving ? 'Saving...' : 'Save Draft'}</span>
              </MenuItem>

              <MenuItem
                data-testid="studio-toolbar-playtest-btn"
                disabled={!onDraft || studio.loadingMap || studio.rulesChanged}
                title={!studio.clientValid ? studio.firstClientError : undefined}
                onClick={() => {
                  closeMenu();
                  studio.onPlaytest();
                }}
              >
                <Play size={15} />
                <span>Playtest</span>
              </MenuItem>

              <div
                className={cx(
                  popoverStyles.divider,
                  gameStyles.gameMenuDivider,
                )}
              />

              <MenuItem
                data-testid="studio-library-btn"
                onClick={() => {
                  closeMenu();
                  studio.onOpenLibrary();
                }}
              >
                <FolderOpen size={15} />
                <span>Maps Library</span>
              </MenuItem>

              <MenuItem
                data-testid="studio-new-crop-btn"
                onClick={() => {
                  closeMenu();
                  studio.onSelectStep('world-crop');
                }}
              >
                <Globe size={15} />
                <span>Crop World Map</span>
              </MenuItem>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
