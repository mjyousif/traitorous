import { Dices, Globe, Lock } from 'lucide-react';
import type React from 'react';
import { useId } from 'react';
import optionStyles from '../../../gameOptions/options/OptionControl.module.css';
import type { MapManifest } from '../../../types/mapPack';
import {
  MAX_GAME_NAME_LENGTH,
  MAX_PASSCODE_LENGTH,
} from '../../../utils/newGameDraft';
import { Button } from '../../ui/Button';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { TextInput } from '../../ui/TextInput';
import styles from './BasicsSection.module.css';
import { NewGameSection, SectionField } from './NewGameSection';

type Access = 'public' | 'private';

const ACCESS_CHOICES = [
  {
    value: 'public' as const,
    label: 'Public',
    icon: <Globe size={14} />,
    title:
      'Listed in the lobby: anyone may join or watch. As host you run the turn clock only.',
    testId: 'access-public',
  },
  {
    value: 'private' as const,
    label: 'Private',
    icon: <Lock size={14} />,
    title:
      'Not listed: players join with its link or code and the passcode. As host you can also resolve or roll back turns and edit the board.',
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
}

/** The game's name, its map, and who can join it. */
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
              size="sm"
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
          <select
            id={mapSelectId}
            className={styles.select}
            data-testid="new-game-map-select"
            value={mapId}
            onChange={(e) => onMapChange(e.target.value)}
          >
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.startSeason} {m.startYear})
              </option>
            ))}
          </select>
        </SectionField>
      )}

      <SectionField label="Who can join" labelId={accessLabelId}>
        <div className={optionStyles.control}>
          <SegmentedControl<Access>
            value={isPrivate ? 'private' : 'public'}
            options={ACCESS_CHOICES}
            onChange={(access) => onPrivateChange(access === 'private')}
            ariaLabel="Who can join"
            testId="new-game-access"
          />
        </div>
      </SectionField>

      {isPrivate && (
        <SectionField label="Passcode" htmlFor={passcodeId}>
          <TextInput
            id={passcodeId}
            className={styles.input}
            value={passcode}
            maxLength={MAX_PASSCODE_LENGTH}
            autoComplete="off"
            spellCheck={false}
            placeholder="e.g. Vienna1901"
            onChange={(e) => onPasscodeChange(e.target.value)}
          />
        </SectionField>
      )}
    </NewGameSection>
  );
};
