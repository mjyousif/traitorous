// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pressStore } from '../../lib/pressStore';
import { suggestionStore } from '../../lib/suggestionStore';
import type { Power } from '../../types/diplomacy';
import { PressSection, type PressSectionProps } from './PressSection';

const authedFetch = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', () => ({ authedFetch }));

const props: PressSectionProps = {
  gameId: 'g1',
  power: 'FRANCE',
  surrendered: false,
  provinces: {},
  units: [],
  turn: 'Spring 1901 Movement',
  suggestTurn: null,
  onHighlightProvinces: vi.fn(),
};

const openMatch = (gameId = 'g1') =>
  act(() => {
    pressStore.open(gameId, 'FRANCE');
    pressStore.setFeed(gameId, { power: 'FRANCE', messages: [] });
  });
const input = () => screen.getByTestId('press-input');
const mask = () => screen.getByTestId('press-anonymous');
/** Picks a country the way its letter button on the standings does. */
const tick = (power: Power) => act(() => pressStore.toggleRecipient(power));
const openPublic = () =>
  userEvent.click(screen.getByTestId('press-channel-public'));

/** Holds the next post open until the test refuses it. */
function holdPost(): (detail: string) => void {
  let answer!: (res: unknown) => void;
  authedFetch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  return (detail) =>
    answer({ ok: false, status: 422, json: async () => ({ detail }) });
}

beforeEach(() => {
  localStorage.clear();
  pressStore.reset();
  suggestionStore.reset();
  authedFetch.mockReset();
});

describe('PressSection drafts (#951, #955)', () => {
  it('keeps a private draft out of the public box', async () => {
    render(<PressSection {...props} />);
    openMatch();
    tick('ENGLAND');
    await userEvent.type(input(), 'I will stab Germany');

    await openPublic();
    expect(input()).toHaveValue('');
    await userEvent.type(input(), '{Enter}');
    expect(authedFetch).not.toHaveBeenCalled();
    await userEvent.type(input(), 'Peace');

    tick('ENGLAND');
    expect(input()).toHaveValue('I will stab Germany');
    await openPublic();
    expect(input()).toHaveValue('Peace');
  });

  it('clears an error on edit, and never shows it in another conversation', async () => {
    render(<PressSection {...props} />);
    openMatch();
    await userEvent.type(input(), 'see https://example.com{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Links and URLs');

    tick('ENGLAND');
    expect(screen.queryByRole('alert')).toBeNull();
    await openPublic();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await userEvent.type(input(), ' ');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the draft and its mask when the section unmounts', async () => {
    const { unmount } = render(<PressSection {...props} />);
    openMatch();
    await userEvent.click(mask());
    await userEvent.type(input(), 'A rumour');
    unmount();

    render(<PressSection {...props} variant="sheet" />);
    expect(input()).toHaveValue('A rumour');
    expect(mask()).toHaveAttribute('aria-pressed', 'true');
  });

  it('comes back to an anonymous draft still masked', async () => {
    render(<PressSection {...props} />);
    openMatch();
    tick('ENGLAND');
    await userEvent.click(mask());
    await userEvent.type(input(), 'Trust nobody');
    await openPublic();
    await userEvent.click(mask());
    expect(mask()).toHaveAttribute('aria-pressed', 'false');

    tick('ENGLAND');
    expect(input()).toHaveValue('Trust nobody');
    expect(mask()).toHaveAttribute('aria-pressed', 'true');
  });

  it('gives a refused message back to its own conversation', async () => {
    const refuse = holdPost();
    render(<PressSection {...props} />);
    openMatch();
    tick('ENGLAND');
    await userEvent.type(input(), 'Secret{Enter}');
    await openPublic();
    await act(async () => refuse('Too quick.'));

    expect(input()).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
    tick('ENGLAND');
    expect(input()).toHaveValue('Secret');
    expect(screen.getByRole('alert')).toHaveTextContent('Too quick.');
  });

  it('keeps what was typed since when a message is refused', async () => {
    const refuse = holdPost();
    render(<PressSection {...props} />);
    openMatch();
    await userEvent.type(input(), 'One{Enter}Two');
    await act(async () => refuse('Too quick.'));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Too quick.'),
    );
    expect(input()).toHaveValue('Two');
  });

  it('drops drafts with the match, and a refusal that arrives after it', async () => {
    const refuse = holdPost();
    const { rerender } = render(<PressSection {...props} />);
    openMatch();
    await userEvent.type(input(), 'Secret{Enter}More');
    openMatch('g2');
    rerender(<PressSection {...props} gameId="g2" />);
    await act(async () => refuse('Too quick.'));
    expect(input()).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(pressStore.getState().drafts).toEqual({});
  });
});
