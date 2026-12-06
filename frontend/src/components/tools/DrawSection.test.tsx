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
  majority: 18,
  eligiblePowers: ['FRANCE', 'ENGLAND', 'TURKEY'],
  canPropose: true,
  onPropose: vi.fn(),
  onAccept: vi.fn(),
  onDecline: vi.fn(),
  ...extra,
});

const proposal = (extra: Partial<DrawProposal> = {}): DrawProposal => ({
  proposer: 'FRANCE',
  powers: ['FRANCE', 'ENGLAND'],
  accepted: ['FRANCE'],
  season: 'Spring',
  year: 1905,
  phase: 'Movement',
  ...extra,
});

describe('DrawSection: proposing', () => {
  it('enables the proposal only once the partners hold a majority', async () => {
    const onPropose = vi.fn();
    render(<DrawSection {...props({ onPropose })} />);
    await userEvent.click(screen.getByTestId('draw-propose-btn'));
    const submit = screen.getByTestId('draw-submit-btn');
    expect(submit).toBeDisabled();

    await userEvent.click(screen.getByTestId('draw-partner-TURKEY'));
    expect(screen.getByTestId('draw-total')).toHaveTextContent('13 of 18');
    expect(submit).toBeDisabled();

    await userEvent.click(screen.getByTestId('draw-partner-TURKEY'));
    await userEvent.click(screen.getByTestId('draw-partner-ENGLAND'));
    expect(screen.getByTestId('draw-total')).toHaveAttribute(
      'data-enough',
      'true',
    );
    await userEvent.click(submit);
    expect(onPropose).toHaveBeenCalledWith(['ENGLAND']);
  });

  it('offers nothing to propose for a spectator', () => {
    render(<DrawSection {...props({ seatPower: null, canPropose: false })} />);
    expect(screen.queryByTestId('draw-propose-btn')).toBeNull();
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
    expect(screen.getByTestId('draw-pending-pill')).toBeInTheDocument();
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

  it('shows a non-member the proposal without buttons', () => {
    render(
      <DrawSection
        {...props({
          seatPower: 'TURKEY',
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
