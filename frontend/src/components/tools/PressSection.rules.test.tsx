// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pressStore } from '../../lib/pressStore';
import { suggestionStore } from '../../lib/suggestionStore';
import type { ProvinceInfo } from '../../types/diplomacy';
import {
  PressSection,
  type PressSectionProps,
  pressRuleNote,
} from './PressSection';

const authedFetch = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', () => ({ authedFetch }));

const base = (extra: Partial<PressSectionProps> = {}): PressSectionProps => ({
  gameId: 'g1',
  power: 'FRANCE',
  surrendered: false,
  provinces: {} as Record<string, ProvinceInfo>,
  units: [],
  turn: 'Spring 1901 Movement',
  suggestTurn: 'Spring 1901 Movement',
  onHighlightProvinces: vi.fn(),
  ...extra,
});

const open = () =>
  act(() => {
    pressStore.open('g1', 'FRANCE');
    pressStore.setFeed('g1', { power: 'FRANCE', messages: [] });
  });
const note = () => screen.queryByTestId('press-rule-note');

beforeEach(() => {
  pressStore.reset();
  suggestionStore.reset();
  authedFetch.mockReset();
});

describe('pressRuleNote', () => {
  it('says nothing under full press', () => {
    expect(pressRuleNote('full', false)).toEqual({
      anyAllowed: true,
      privateAllowed: true,
      note: null,
    });
  });

  it('allows only the public box under public press, during and after the game', () => {
    for (const over of [false, true]) {
      expect(pressRuleNote('public', over)).toMatchObject({
        anyAllowed: true,
        privateAllowed: false,
      });
    }
  });

  it('allows nothing under no press until the game is over, then the public box', () => {
    expect(pressRuleNote('none', false)).toMatchObject({
      anyAllowed: false,
      privateAllowed: false,
    });
    expect(pressRuleNote('none', true)).toMatchObject({
      anyAllowed: true,
      privateAllowed: false,
    });
  });
});

describe('PressSection under a press rule', () => {
  it('shows no note under full press', () => {
    render(<PressSection {...base()} />);
    open();
    expect(note()).not.toBeInTheDocument();
    expect(screen.getByTestId('press-input')).toBeInTheDocument();
  });

  it('hides the composer under no press and says why', () => {
    render(<PressSection {...base({ pressRule: 'none' })} />);
    open();
    expect(note()).toHaveTextContent('No press in this match');
    expect(screen.queryByTestId('press-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('press-send')).not.toBeInTheDocument();
  });

  it('opens the public box under no press once the game is over', async () => {
    render(<PressSection {...base({ pressRule: 'none', gameOver: true })} />);
    open();
    expect(note()).toHaveTextContent('the public box is open');
    await userEvent.type(screen.getByTestId('press-input'), 'Good game');
    expect(screen.getByTestId('press-send')).toBeEnabled();
  });

  it('closes the message box in a quiet phase, says when it reopens, and keeps the draft', async () => {
    const { rerender } = render(
      <PressSection {...base({ pressRule: 'quiet' })} />,
    );
    open();
    expect(note()).toHaveTextContent('Quiet phases');
    await userEvent.type(screen.getByTestId('press-input'), 'Hold Munich');

    const quiet = base({
      pressRule: 'quiet',
      quietUntil: 'with the Fall 1901 orders',
    });
    rerender(<PressSection {...quiet} />);
    expect(screen.getByTestId('press-input')).toBeDisabled();
    expect(screen.getByTestId('press-input')).toHaveValue('Hold Munich');
    expect(screen.getByTestId('press-send')).toBeDisabled();
    expect(screen.getByTestId('press-destination')).toHaveTextContent(
      'It reopens with the Fall 1901 orders.',
    );
  });

  it('keeps public press sendable, but blocks a private recipient', async () => {
    render(<PressSection {...base({ pressRule: 'public' })} />);
    open();
    expect(note()).toHaveTextContent('Public press only');
    await userEvent.type(screen.getByTestId('press-input'), 'Hello Europe');
    expect(screen.getByTestId('press-send')).toBeEnabled();

    // A recipient left over from another game (or picked some other way) cannot be written to.
    act(() => pressStore.toggleRecipient('GERMANY'));
    expect(screen.getByTestId('press-send')).toBeDisabled();
    expect(
      screen.getByText('This match allows public press only.'),
    ).toBeInTheDocument();
  });
});
