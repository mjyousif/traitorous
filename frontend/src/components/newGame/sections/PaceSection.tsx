import type React from 'react';
import { useId } from 'react';
import type { ClockMode } from '../../../types/diplomacy';
import {
  formatDays,
  LIVE_FIXED_CHOICES,
  LIVE_VOTE_CHOICES,
  LIVE_VOTE_COUNT,
  LONG_DAY_CHOICES,
  type PaceDraft,
  toggleVote,
} from '../../../utils/gamePace';
import { formatMinutes } from '../../../utils/timerHelpers';
import {
  type RadioChoice,
  RadioOptionList,
} from '../../settings/SettingsControls';
import { IconSelectDropdown } from '../../ui/IconSelectDropdown';
import { ToggleButton } from '../../ui/ToggleButton';
import { NewGameSection, SectionField } from './NewGameSection';
import styles from './PaceSection.module.css';

const MODE_CHOICES: readonly RadioChoice<ClockMode>[] = [
  {
    value: 'long',
    label: 'Long-term',
    description: 'Each phase runs for days, with no vote between turns.',
    testId: 'pace-long',
  },
  {
    value: 'live',
    label: 'Live',
    description: 'Players vote on the turn length each phase.',
    testId: 'pace-live',
  },
  {
    value: 'off',
    label: 'No clock',
    description: 'Turns resolve once everyone is ready.',
    testId: 'pace-off',
  },
];

export interface PaceSectionProps {
  pace: PaceDraft;
  onPaceChange: (pace: PaceDraft) => void;
  /** Warning shown beneath the vote lengths when invalid. */
  problem?: string | null;
}

interface LengthSelectProps {
  label: string;
  value: number;
  choices: number[];
  format: (n: number) => string;
  onChange: (n: number) => void;
  testId: string;
}

const LengthSelect: React.FC<LengthSelectProps> = ({
  label,
  value,
  choices,
  format,
  onChange,
  testId,
}) => {
  const id = useId();
  return (
    <div className={styles.length}>
      <label className={styles.lengthLabel} htmlFor={id}>
        {label}
      </label>
      <div className={styles.dropdownWrap}>
        <IconSelectDropdown
          id={id}
          testId={testId}
          ariaLabel={label}
          value={String(value)}
          options={choices.map((n) => ({
            value: String(n),
            label: format(n),
          }))}
          classNames={{ trigger: styles.dropdownTrigger }}
          onChange={(next) => {
            if (next) onChange(Number(next));
          }}
        />
      </div>
    </div>
  );
};

/** How fast the match plays (#436): long-term days, a live vote, or no clock. */
export const PaceSection: React.FC<PaceSectionProps> = ({
  pace,
  onPaceChange,
  problem,
}) => {
  const modeLabelId = useId();
  const votesLabelId = useId();
  const setLive = (change: Partial<PaceDraft['live']>) =>
    onPaceChange({ ...pace, live: { ...pace.live, ...change } });
  const setLong = (change: Partial<PaceDraft['long']>) =>
    onPaceChange({ ...pace, long: { ...pace.long, ...change } });
  const votesFull = pace.live.votes.length >= LIVE_VOTE_COUNT;

  return (
    <NewGameSection title="Pace" testId="new-game-pace">
      <SectionField label="Clock" labelId={modeLabelId}>
        <RadioOptionList<ClockMode>
          name="new-game-pace-mode"
          value={pace.mode}
          options={MODE_CHOICES}
          onChange={(mode) => onPaceChange({ ...pace, mode })}
          ariaLabel="Clock"
          testId="new-game-pace-mode"
        />
      </SectionField>

      {pace.mode === 'long' && (
        <div className={styles.lengths}>
          <LengthSelect
            label="Orders"
            value={pace.long.orders}
            choices={LONG_DAY_CHOICES}
            format={formatDays}
            onChange={(orders) => setLong({ orders })}
            testId="pace-long-orders"
          />
          <LengthSelect
            label="Retreats"
            value={pace.long.retreats}
            choices={LONG_DAY_CHOICES}
            format={formatDays}
            onChange={(retreats) => setLong({ retreats })}
            testId="pace-long-retreats"
          />
          <LengthSelect
            label="Builds"
            value={pace.long.builds}
            choices={LONG_DAY_CHOICES}
            format={formatDays}
            onChange={(builds) => setLong({ builds })}
            testId="pace-long-builds"
          />
        </div>
      )}

      {pace.mode === 'live' && (
        <>
          <SectionField
            label={`Vote lengths in minutes: ${pace.live.votes.length} of ${LIVE_VOTE_COUNT} picked`}
            labelId={votesLabelId}
          >
            <div
              className={styles.votes}
              role="group"
              aria-labelledby={votesLabelId}
              data-testid="pace-live-votes"
            >
              {LIVE_VOTE_CHOICES.map((m) => {
                const active = pace.live.votes.includes(m);
                return (
                  <ToggleButton
                    key={m}
                    active={active}
                    disabled={!active && votesFull}
                    className={styles.vote}
                    title={
                      !active && votesFull
                        ? `Drop one of your ${LIVE_VOTE_COUNT} lengths to pick this one`
                        : undefined
                    }
                    onClick={() =>
                      setLive({ votes: toggleVote(pace.live.votes, m) })
                    }
                    data-testid={`pace-vote-${m}`}
                  >
                    {m}
                  </ToggleButton>
                );
              })}
            </div>
            {problem && (
              <p className={styles.problem} data-testid="new-game-problem">
                {problem}
              </p>
            )}
          </SectionField>
          <div className={styles.lengths}>
            <LengthSelect
              label="Retreats"
              value={pace.live.retreats}
              choices={LIVE_FIXED_CHOICES}
              format={formatMinutes}
              onChange={(retreats) => setLive({ retreats })}
              testId="pace-live-retreats"
            />
            <LengthSelect
              label="Builds"
              value={pace.live.builds}
              choices={LIVE_FIXED_CHOICES}
              format={formatMinutes}
              onChange={(builds) => setLive({ builds })}
              testId="pace-live-builds"
            />
          </div>
        </>
      )}
    </NewGameSection>
  );
};
