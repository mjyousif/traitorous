// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { useFocusHandoff } from './useFocusHandoff';

let finish: () => void;

function Swap() {
  const [stage, setStage] = useState<'start' | 'busy' | 'done'>('start');
  const nextRef = useRef<HTMLButtonElement>(null);
  const handOff = useFocusHandoff();
  finish = () => setStage('done');
  return (
    <>
      {stage === 'done' ? (
        <button key="next" ref={nextRef} type="button">
          Next
        </button>
      ) : (
        <button
          key="first"
          type="button"
          disabled={stage === 'busy'}
          onClick={() => {
            handOff(() => nextRef.current);
            setStage('busy');
          }}
        >
          First
        </button>
      )}
      <button type="button">Other</button>
    </>
  );
}

describe('useFocusHandoff', () => {
  it('focuses the successor once it appears, after a wait', async () => {
    const user = userEvent.setup();
    render(<Swap />);
    await user.click(screen.getByText('First'));
    act(() => finish());
    expect(screen.getByText('Next')).toHaveFocus();
  });

  it('leaves focus alone when the player has moved on', async () => {
    const user = userEvent.setup();
    render(<Swap />);
    await user.click(screen.getByText('First'));
    act(() => screen.getByText('Other').focus());
    act(() => finish());
    expect(screen.getByText('Other')).toHaveFocus();
  });
});
