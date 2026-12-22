// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Modal } from './Modal';

function Page({ autoFocus = false }: { autoFocus?: boolean }) {
  const [open, setOpen] = useState<'first' | 'second' | null>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen('first')}>
        Opener
      </button>
      <button type="button">Behind</button>
      {open === 'first' && (
        <Modal onEscape={() => setOpen(null)}>
          <button type="button">One</button>
          <input type="radio" name="g" aria-label="a" defaultChecked />
          <input type="radio" name="g" aria-label="b" />
          {autoFocus && <input aria-label="Name" autoFocus />}
          <button type="button" onClick={() => setOpen('second')}>
            Swap
          </button>
        </Modal>
      )}
      {open === 'second' && (
        <Modal onEscape={() => setOpen(null)}>
          <button type="button">Two</button>
        </Modal>
      )}
    </>
  );
}

const button = (name: string) => screen.getByRole('button', { name });

describe('useModalFocus', () => {
  it('focuses the dialog on open and keeps Tab and Shift+Tab inside it', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(button('Opener'));
    expect(screen.getByRole('dialog')).toHaveFocus();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');

    await user.tab();
    expect(button('One')).toHaveFocus();
    await user.tab({ shift: true });
    expect(button('Swap')).toHaveFocus();
    await user.tab();
    expect(button('One')).toHaveFocus();
  });

  it('brings focus back in when it was lost to the page', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(button('Opener'));
    (document.activeElement as HTMLElement).blur();
    await user.tab();
    expect(button('One')).toHaveFocus();
  });

  it('returns focus to the opener on close', async () => {
    const user = userEvent.setup();
    render(
      <StrictMode>
        <Page />
      </StrictMode>,
    );
    await user.click(button('Opener'));
    await user.keyboard('{Escape}');
    expect(button('Opener')).toHaveFocus();
  });

  it('leaves an autofocused field alone and still returns to the opener', async () => {
    const user = userEvent.setup();
    render(<Page autoFocus />);
    await user.click(button('Opener'));
    expect(screen.getByLabelText('Name')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(button('Opener')).toHaveFocus();
  });

  it('returns to the first dialog’s opener when one dialog replaces another', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(button('Opener'));
    await user.click(button('Swap'));
    expect(screen.getByRole('dialog')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(button('Opener')).toHaveFocus();
  });
});
