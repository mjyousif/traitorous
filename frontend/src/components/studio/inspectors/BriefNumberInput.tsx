import { useState } from 'react';

/** Rounds `n` to a whole number and keeps it inside `[min, max]`. */
export function clampBriefNumber(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(n)));
}

export interface BriefNumberInputProps {
  id: string;
  value: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
}

/**
 * A whole-number box for the AI brief. The typed text lives here, so a value can pass through
 * out-of-range states while it is being typed ("2" on the way to "24"). In-range numbers commit as
 * they are typed. Blur corrects anything else: out of range is clamped, and an empty field goes
 * back to the last committed value.
 */
export function BriefNumberInput({
  id,
  value,
  min,
  max,
  onCommit,
}: BriefNumberInputProps) {
  const [text, setText] = useState(String(value));

  const settle = () => {
    const typed = text.trim() === '' ? Number.NaN : Number(text);
    const next = Number.isFinite(typed)
      ? clampBriefNumber(typed, min, max)
      : value;
    setText(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <input
      id={id}
      type="number"
      min={min}
      max={max}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const typed = Number(e.target.value);
        if (Number.isInteger(typed) && typed >= min && typed <= max) {
          onCommit(typed);
        }
      }}
      onBlur={settle}
    />
  );
}
