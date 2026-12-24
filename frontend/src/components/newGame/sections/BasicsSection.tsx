import { Dices } from 'lucide-react';
import type React from 'react';
import { useId } from 'react';
import type { MapManifest } from '../../../types/mapPack';
import {
  MAX_GAME_NAME_LENGTH,
  MAX_PASSCODE_LENGTH,
} from '../../../utils/newGameDraft';
import {
  type RadioChoice,
  RadioOptionList,
} from '../../settings/SettingsControls';
import { Button } from '../../ui/Button';
import { IconSelectDropdown } from '../../ui/IconSelectDropdown';
import { TextInput } from '../../ui/TextInput';
import styles from './BasicsSection.module.css';
import { NewGameSection, SectionField } from './NewGameSection';

type Access = 'public' | 'private';

const ACCESS_CHOICES: readonly RadioChoice<Access>[] = [
  {
    value: 'public',
    label: 'Public',
    description: 'Listed in the lobby. Anyone can join or watch.',
    testId: 'access-public',
  },
  {
    value: 'private',
    label: 'Private',
    description:
      'Hidden from the lobby. Requires the link or code and passcode.',
    testId: 'access-private',
  },
];

export interface BasicsSectionProps {
  name: string;
  onNameChange: (name: string) => void;
  /** Suggests another name; absent for a guest, whose name is not known yet. */
  onRerollName?: () => void;
  mapId: string;
  /** The maps a host may pick from. The picker shows only when there is more than one. */
  maps: MapManifest[];
  onMapChange: (mapId: string) => void;
  isPrivate: boolean;
  onPrivateChange: (isPrivate: boolean) => void;
  passcode: string;
  onPasscodeChange: (passcode: string) => void;
  /** Warning shown beneath the Passcode input when invalid. */
  problem?: string | null;
}

/** The game's name, its map, and its visibility. */
export const BasicsSection: React.FC<BasicsSectionProps> = ({
  name,
  onNameChange,
  onRerollName,
  mapId,
  maps,
  onMapChange,
  isPrivate,
  onPrivateChange,
  passcode,
  onPasscodeChange,
  problem,
}) => {
  const nameId = useId();
  const mapSelectId = useId();
  const passcodeId = useId();
  const accessLabelId = useId();
  return (
    <NewGameSection title="Basics" testId="new-game-basics">
      <SectionField label="Game name" htmlFor={nameId}>
        <div className={styles.nameRow}>
          <TextInput
            id={nameId}
            className={styles.input}
            value={name}
            maxLength={MAX_GAME_NAME_LENGTH}
            placeholder="e.g. Congress of Vienna"
            onChange={(e) => onNameChange(e.target.value)}
          />
          {onRerollName && (
            <Button
              variant="ghost"
              className={styles.rerollBtn}
              onClick={onRerollName}
              aria-label="Suggest another name"
              title="Suggest another name"
              data-testid="new-game-reroll-name"
            >
              <Dices size={16} />
            </Button>
          )}
        </div>
      </SectionField>

      {maps.length > 1 && (
        <SectionField label="Map" htmlFor={mapSelectId}>
          <div className={styles.dropdownWrap}>
            <IconSelectDropdown
              id={mapSelectId}
              testId="new-game-map-select"
              ariaLabel="Map"
              value={mapId}
              options={maps.map((m) => ({
                value: m.id,
                label: `${m.name} (${m.startSeason} ${m.startYear})`,
              }))}
              classNames={{ trigger: styles.dropdownTrigger }}
              onChange={(next) => {
                if (next) onMapChange(next);
              }}
            />
          </div>
        </SectionField>
      )}

      <SectionField label="Visibility" labelId={accessLabelId}>
        <RadioOptionList<Access>
          name="new-game-access"
          value={isPrivate ? 'private' : 'public'}
          options={ACCESS_CHOICES}
          onChange={(access) => onPrivateChange(access === 'private')}
          ariaLabel="Visibility"
          testId="new-game-access"
          renderAfter={(opt) =>
            opt === 'private' ? (
              <div className={styles.passcodeIndent}>
                <label htmlFor={passcodeId} className={styles.passcodeLabel}>
                  Passcode
                </label>
                <TextInput
                  id={passcodeId}
                  className={styles.passcodeInput}
                  value={passcode}
                  maxLength={MAX_PASSCODE_LENGTH}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => onPasscodeChange(e.target.value)}
                />
                {problem && (
                  <p className={styles.problem} data-testid="new-game-problem">
                    {problem}
                  </p>
                )}
              </div>
            ) : null
          }
        />
      </SectionField>
    </NewGameSection>
  );
};
