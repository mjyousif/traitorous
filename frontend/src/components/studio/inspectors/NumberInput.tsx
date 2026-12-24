import { type InputHTMLAttributes, useState } from 'react';

export interface NumberInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'min' | 'onChange' | 'onBlur'
  > {
  value: number;
  /** Lower values are not committed while typing, and are raised to this on blur. */
  min?: number;
  onCommit: (next: number) => void;
}

const parse = (text: string): number =>
  text.trim() === '' ? Number.NaN : Number(text);

/**
 * A number box that keeps the typed text, so a value can pass through states that are not a
 * number yet (a lone "-", an emptied box). Numbers commit as they are typed; blur puts the last
 * value back. A `value` changed from outside (undo, a canvas drag) replaces the text.
 */
export function NumberInput({
  value,
  min = Number.NEGATIVE_INFINITY,
  onCommit,
  ...inputProps
}: NumberInputProps) {
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);

  if (value !== seen) {
    setSeen(value);
    // Our own commit coming back must not rewrite what is being typed ("5.0").
    if (parse(text) !== value) setText(String(value));
  }

  return (
    <input
      {...inputProps}
      type="number"
      min={Number.isFinite(min) ? min : undefined}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const typed = parse(e.target.value);
        if (Number.isFinite(typed) && typed >= min) onCommit(typed);
      }}
      onBlur={() => {
        const typed = parse(text);
        const next = Number.isFinite(typed) ? Math.max(min, typed) : value;
        setText(String(next));
        if (next !== value) onCommit(next);
      }}
    />
  );
}
