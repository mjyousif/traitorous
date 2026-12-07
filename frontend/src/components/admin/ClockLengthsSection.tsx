import { CalendarDays, Clock, Save, Zap } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import type { TimerSettings } from '../../types/diplomacy';
import {
  type ClockLengthsForm,
  parseTimerSettings,
} from '../../utils/adminClockHelpers';
import { Button } from '../ui/Button';
import { SegmentedControl, type SegmentedOption } from '../ui/SegmentedControl';
import { Spinner } from '../ui/Spinner';
import { DurationPicker } from './DurationPicker';
import styles from './PhaseClockSection.module.css';
import cardStyles from './TurnControlTab.module.css';
import { WholeNumberInput } from './WholeNumberInput';

type Mode = ClockLengthsForm['mode'];

const MODE_OPTIONS: SegmentedOption<Mode>[] = [
  {
    value: 'live',
    label: 'Live',
    icon: <Zap size={13} />,
    title: 'Players vote on each turn’s length',
    testId: 'btn-admin-clock-mode-live',
  },
  {
    value: 'long',
    label: 'Long-term',
    icon: <CalendarDays size={13} />,
    title: 'Each phase runs a set length, with no vote',
    testId: 'btn-admin-clock-mode-long',
  },
];

export interface ClockLengthsSectionProps {
  settings: TimerSettings;
  busy: boolean;
  saving: boolean;
  onSave: (settings: TimerSettings) => void;
  onError: (msg: string | null) => void;
}

function formFor(settings: TimerSettings): ClockLengthsForm {
  return {
    mode: settings.mode === 'long' ? 'long' : 'live',
    voteMinutes: [0, 1, 2].map((i) => settings.vote_minutes[i] ?? null),
    movementMinutes: settings.movement_minutes,
    retreatMinutes: settings.retreat_minutes,
    adjustmentMinutes: settings.adjustment_minutes,
    voteWindowSeconds: String(settings.vote_window_seconds),
  };
}

/**
 * The host's Clock Lengths card in Turn and Clock Settings: the pace (live or long-term) and
 * each phase's length. Changes apply from the next vote or phase.
 */
export const ClockLengthsSection: React.FC<ClockLengthsSectionProps> = ({
  settings,
  busy,
  saving,
  onSave,
  onError,
}) => {
  const [form, setForm] = useState<ClockLengthsForm>(() => formFor(settings));
  const set = (change: Partial<ClockLengthsForm>) =>
    setForm((f) => ({ ...f, ...change }));

  // Refill the form whenever the saved lengths change (here or from another tab).
  const settingsKey = JSON.stringify(settings);
  useEffect(() => {
    setForm(formFor(settings));
  }, [settingsKey]);

  const live = form.mode === 'live';

  const handleSave = () => {
    const parsed = parseTimerSettings(form);
    if (typeof parsed === 'string') {
      onError(parsed);
      return;
    }
    onSave(parsed);
  };

  return (
    <section
      className={cardStyles.adminCardSection}
      data-testid="admin-clock-lengths"
      aria-label="Clock lengths"
    >
      <div className={cardStyles.adminCardTitleRow}>
        <Clock size={16} className={cardStyles.sectionIconGold} />
        <h4>Clock Lengths</h4>
      </div>
      <SegmentedControl<Mode>
        ariaLabel="Pace"
        testId="admin-clock-mode"
        fullWidth
        size="sm"
        value={form.mode}
        options={MODE_OPTIONS}
        onChange={(mode) => set({ mode })}
      />
      <p className={cardStyles.adminSectionDesc}>
        {live
          ? 'Apply from the next vote or phase. Leave vote option 2 or 3 empty to offer fewer lengths. Pause is always offered.'
          : 'Apply from the next phase. Players can ask for another day or a pause.'}
      </p>
      <div className={styles.lengthsStack}>
        {live ? (
          [0, 1, 2].map((i) => (
            <DurationPicker
              key={i}
              id={`admin-clock-vote-${i}`}
              label={`Vote option ${i + 1}`}
              testId={`picker-admin-clock-vote-${i}`}
              value={form.voteMinutes[i] ?? null}
              onChange={(minutes) =>
                set({
                  voteMinutes: form.voteMinutes.map((v, j) =>
                    j === i ? minutes : v,
                  ),
                })
              }
            />
          ))
        ) : (
          <DurationPicker
            id="admin-clock-movement"
            label="Orders"
            testId="picker-admin-clock-movement"
            value={form.movementMinutes}
            onChange={(movementMinutes) => set({ movementMinutes })}
          />
        )}
        <DurationPicker
          id="admin-clock-retreats"
          label="Retreats"
          testId="picker-admin-clock-retreats"
          value={form.retreatMinutes}
          onChange={(retreatMinutes) => set({ retreatMinutes })}
        />
        <DurationPicker
          id="admin-clock-builds"
          label="Builds"
          testId="picker-admin-clock-builds"
          value={form.adjustmentMinutes}
          onChange={(adjustmentMinutes) => set({ adjustmentMinutes })}
        />
        {live && (
          <div className={cardStyles.adminFormGroup}>
            <label htmlFor="admin-clock-window">Vote lasts (sec)</label>
            <WholeNumberInput
              id="admin-clock-window"
              testId="input-admin-clock-window"
              maxDigits={4}
              value={form.voteWindowSeconds}
              onChange={(voteWindowSeconds) => set({ voteWindowSeconds })}
            />
          </div>
        )}
      </div>
      <div className={cardStyles.adminFormActionsRow}>
        <Button
          variant="secondary"
          fullWidth
          data-testid="btn-admin-clock-save-lengths"
          disabled={busy}
          onClick={handleSave}
        >
          {saving ? <Spinner size={14} /> : <Save size={14} />}
          <span>{saving ? 'Saving…' : 'Save Lengths'}</span>
        </Button>
      </div>
    </section>
  );
};
