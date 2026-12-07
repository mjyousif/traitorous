// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DrawProposal } from '../../types/diplomacy';
import { DrawSection, type DrawSectionProps } from './DrawSection';

const props = (extra: Partial<DrawSectionProps> = {}): DrawSectionProps => ({
  seatPower: 'FRANCE',
  proposal: null,
  centers: { FRANCE: 9, ENGLAND: 9, TURKEY: 4 },
  remainingPowers: ['FRANCE', 'ENGLAND', 'TURKEY'],
  canPropose: true,
  onPropose: vi.fn(),
  onAccept: vi.fn(),
  onDecline: vi.fn(),
  ...extra,
});

const proposal = (extra: Partial<DrawProposal> = {}): DrawProposal => ({
  proposer: 'FRANCE',
  powers: ['FRANCE', 'ENGLAND', 'TURKEY'],
  accepted: ['FRANCE'],
  season: 'Spring',
  year: 1905,
  phase: 'Movement',
  ...extra,
});

describe('DrawSection: proposing', () => {
  it('lists every power still in the game and proposes a draw among all of them', async () => {
    const onPropose = vi.fn();
    render(<DrawSection {...props({ onPropose })} />);
    expect(screen.getByTestId('draw-description')).toHaveTextContent(
      'only once all of them accept',
    );
    const list = screen.getByLabelText('Powers that must agree');
    for (const power of ['FRANCE', 'ENGLAND', 'TURKEY']) {
      expect(list).toContainElement(screen.getByTestId(`draw-member-${power}`));
    }
    const submit = screen.getByTestId('draw-submit-btn');
    expect(submit).toHaveAttribute('data-variant', 'confirm');
    await userEvent.click(submit);
    expect(onPropose).toHaveBeenCalledTimes(1);
  });

  it('cannot propose once only one power is left in the game', () => {
    render(<DrawSection {...props({ remainingPowers: ['FRANCE'] })} />);
    const submit = screen.getByTestId('draw-submit-btn');
    expect(submit).toBeDisabled();
    expect(submit).toHaveAttribute('data-variant', 'neutral');
  });
});

describe('DrawSection: a proposal on the table', () => {
  it('lets a member who has not answered accept or decline', async () => {
    const onAccept = vi.fn();
    const onDecline = vi.fn();
    render(
      <DrawSection
        {...props({
          seatPower: 'ENGLAND',
          proposal: proposal(),
          canPropose: false,
          onAccept,
          onDecline,
        })}
      />,
    );
    expect(screen.getByTestId('draw-waiting')).toHaveTextContent(
      'Waiting on England and Turkey',
    );
    await userEvent.click(screen.getByTestId('draw-accept-btn'));
    expect(onAccept).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByTestId('draw-decline-btn'));
    expect(onDecline).toHaveBeenCalledTimes(1);
  });

  it('lets the proposer withdraw but not accept twice', () => {
    render(
      <DrawSection {...props({ proposal: proposal(), canPropose: false })} />,
    );
    expect(screen.queryByTestId('draw-accept-btn')).toBeNull();
    expect(screen.getByTestId('draw-decline-btn')).toHaveTextContent(
      'Withdraw',
    );
  });

  it('shows a spectator the proposal without accept/decline buttons', () => {
    render(
      <DrawSection
        {...props({
          seatPower: null,
          proposal: proposal(),
          canPropose: false,
        })}
      />,
    );
    expect(screen.getByLabelText('Powers in the draw')).toBeInTheDocument();
    expect(screen.queryByTestId('draw-accept-btn')).toBeNull();
    expect(screen.queryByTestId('draw-decline-btn')).toBeNull();
  });
});
