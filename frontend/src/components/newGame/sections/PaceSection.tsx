import { CalendarDays, Hourglass, TimerOff, Zap } from 'lucide-react';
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
import { SegmentedControl } from '../../ui/SegmentedControl';
import { ToggleButton } from '../../ui/ToggleButton';
import { NewGameSection, SectionField } from './NewGameSection';
import styles from './PaceSection.module.css';

const MODE_CHOICES = [
  {
    value: 'long' as const,
    label: 'Long-term',
    icon: <CalendarDays size={14} />,
    title:
      'Each phase runs for days, with no vote between turns. Players can ask for another day or a pause.',
    testId: 'pace-long',
  },
  {
    value: 'live' as const,
    label: 'Live',
    icon: <Zap size={14} />,
    title:
      'Everyone plays at once: each turn, players vote on how long it runs, or pause.',
    testId: 'pace-live',
  },
  {
    value: 'off' as const,
    label: 'No clock',
    icon: <TimerOff size={14} />,
    title:
      'Turns resolve once everyone is ready. You can start a clock later from Turn and Clock Settings.',
    testId: 'pace-off',
  },
];

export interface PaceSectionProps {
  pace: PaceDraft;
  onPaceChange: (pace: PaceDraft) => void;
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
      <select
        id={id}
        className={styles.select}
        value={value}
        data-testid={testId}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {choices.map((n) => (
          <option key={n} value={n}>
            {format(n)}
          </option>
        ))}
      </select>
    </div>
  );
};

/** How fast the match plays (#436): long-term days, a live vote, or no clock. */
export const PaceSection: React.FC<PaceSectionProps> = ({
  pace,
  onPaceChange,
}) => {
  const modeLabelId = useId();
  const votesLabelId = useId();
  const setLive = (change: Partial<PaceDraft['live']>) =>
    onPaceChange({ ...pace, live: { ...pace.live, ...change } });
  const setLong = (change: Partial<PaceDraft['long']>) =>
    onPaceChange({ ...pace, long: { ...pace.long, ...change } });
  const votesFull = pace.live.votes.length >= LIVE_VOTE_COUNT;

  return (
    <NewGameSection
      title="Pace"
      icon={<Hourglass size={18} />}
      testId="new-game-pace"
    >
      <SectionField label="Clock" labelId={modeLabelId}>
        <SegmentedControl<ClockMode>
          value={pace.mode}
          options={MODE_CHOICES}
          onChange={(mode) => onPaceChange({ ...pace, mode })}
          ariaLabel="Clock"
          tone="neutral"
          size="sm"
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
