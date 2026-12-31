import { ChevronLeft, ChevronRight } from 'lucide-react';
import type React from 'react';
import { useId, useMemo, useRef, useState } from 'react';
import { useFocusHandoff } from '../../hooks/useFocusHandoff';
import {
  STUDIO_STEP_OPTIONS,
  type StudioHeaderState,
  type StudioToolbarStep,
} from '../studio/studioHeaderTypes';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../ui/IconSelectDropdown';
import styles from './TurnChronicle.module.css';

export interface StudioStepDropdownProps {
  studio: StudioHeaderState;
}

/**
 * Top-bar step selector for Map Studio, reusing `TurnChronicle`'s pill,
 * step arrows, and `IconSelectDropdown` look.
 */
export const StudioStepDropdown: React.FC<StudioStepDropdownProps> = ({
  studio,
}) => {
  const selectId = useId();
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const handOff = useFocusHandoff();

  const availableSteps = useMemo(
    () =>
      studio.hasActiveDraft
        ? STUDIO_STEP_OPTIONS
        : STUDIO_STEP_OPTIONS.filter((opt) => opt.value === 'world-crop'),
    [studio.hasActiveDraft],
  );
  const currentIndex = Math.max(
    0,
    availableSteps.findIndex((opt) => opt.value === studio.activeStep),
  );
  const activeStepNumber = availableSteps[currentIndex]?.stepNumber ?? 1;
  const canStepPrev = currentIndex > 0;
  const canStepNext = currentIndex < availableSteps.length - 1;

  const [stepTransition, setStepTransition] = useState<{
    key: StudioToolbarStep;
    pos: number;
    dir: 'back' | 'forward' | null;
  }>({ key: studio.activeStep, pos: currentIndex, dir: null });

  if (studio.activeStep !== stepTransition.key) {
    setStepTransition({
      key: studio.activeStep,
      pos: currentIndex,
      dir: currentIndex < stepTransition.pos ? 'back' : 'forward',
    });
  }

  const options = useMemo<IconSelectOption<StudioToolbarStep>[]>(
    () =>
      STUDIO_STEP_OPTIONS.map((opt) => {
        const disabled = opt.value !== 'world-crop' && !studio.hasActiveDraft;
        return {
          value: opt.value,
          label: opt.label,
          disabled,
          testId: `studio-step-${opt.value}`,
        };
      }),
    [studio.hasActiveDraft],
  );

  const stepBy = (delta: -1 | 1) => {
    const target = availableSteps[currentIndex + delta];
    if (!target) return;
    handOff(() =>
      delta === -1
        ? prevRef.current?.disabled
          ? nextRef.current
          : prevRef.current
        : nextRef.current?.disabled
          ? prevRef.current
          : nextRef.current,
    );
    studio.onSelectStep(target.value);
  };

  return (
    <div
      className={styles.turnChronicleHistory}
      data-testid="studio-step-history"
      data-turn-dir={stepTransition.dir ?? undefined}
    >
      <div className={styles.turnChroniclePill}>
        <button
          type="button"
          className={styles.chronicleStep}
          data-testid="studio-step-prev"
          ref={prevRef}
          onClick={() => stepBy(-1)}
          disabled={!canStepPrev}
          aria-label="Previous step"
          title="Previous step"
        >
          <ChevronLeft size={16} />
        </button>

        <button
          type="button"
          className={styles.chronicleStep}
          data-testid="studio-step-next"
          ref={nextRef}
          onClick={() => stepBy(1)}
          disabled={!canStepNext}
          aria-label="Next step"
          title="Next step"
        >
          <ChevronRight size={16} />
        </button>

        <div className={styles.turnChronicleSelectWrap}>
          <IconSelectDropdown<StudioToolbarStep>
            id={selectId}
            testId="studio-step-select"
            value={studio.activeStep}
            options={options}
            disabled={!studio.hasActiveDraft}
            leadingIcon={
              <span
                className={styles.turnCalIcon}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '18px',
                  height: '18px',
                  borderRadius: '999px',
                  border: '1.5px solid currentColor',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  lineHeight: 1,
                }}
              >
                {activeStepNumber}
              </span>
            }
            hideChevron
            animateValueChange
            classNames={{
              root: styles.dropdownRoot,
              trigger: styles.dropdownTrigger,
              leading: styles.dropdownLeading,
              value: styles.dropdownValue,
              valueText: styles.dropdownValueText,
              menu: styles.dropdownMenu,
              option: styles.dropdownOption,
            }}
            onChange={(val) => {
              if (val !== null) {
                studio.onSelectStep(val);
              }
            }}
          />
        </div>
      </div>
    </div>
  );
};
