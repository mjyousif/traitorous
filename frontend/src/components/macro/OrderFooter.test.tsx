// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getPowerMeta } from '../../map/mapPackStore';

import type { ConsensusStatusInfo } from '../../utils/orderHelpers';
import { ClearAllButton, OrderFooter } from './OrderFooter';

const CONSENSUS: ConsensusStatusInfo = {
  isWaitingForPlayers: false,
  title: 'Resolution Progress: 1/2 Finalized',
  description: 'Waiting on: England',
};

const footer = (over: Partial<Parameters<typeof OrderFooter>[0]> = {}) => {
  const fns = {
    onFinalizeClick: vi.fn(),
    onUnfinalizeClick: vi.fn(),
    onAdjudicateTurn: vi.fn(),
  };
  const view = render(
    <OrderFooter
      powerMeta={getPowerMeta('FRANCE')}
      isFinalized={false}
      blockingIssueCount={0}
      unconfirmedCount={0}
      isMultiplayer={false}
      gameOver={false}
      isAdjustmentPhase={false}
      isRetreatPhase={false}
      consensusInfo={CONSENSUS}
      {...fns}
      {...over}
    />,
  );
  return { ...view, ...fns };
};

describe('ClearAllButton', () => {
  it('asks first with Clear All / Cancel, then clears all orders', () => {
    const onClearAllOrders = vi.fn();
    const onConfirmingChange = vi.fn();
    render(
      <ClearAllButton
        onClearAllOrders={onClearAllOrders}
        onConfirmingChange={onConfirmingChange}
      />,
    );
    const btn = screen.getByTestId('btn-clear-all');
    expect(btn).toHaveAccessibleName('Clear all orders');
    expect(btn.textContent).toBe('');
    fireEvent.click(btn);
    expect(onConfirmingChange).toHaveBeenCalledWith(true);
    expect(onClearAllOrders).not.toHaveBeenCalled();
    expect(screen.getByTestId('btn-clear-all-confirm')).toHaveTextContent(
      'Clear All',
    );
    expect(screen.getByTestId('btn-clear-all-cancel')).toHaveTextContent(
      'Cancel',
    );
    fireEvent.click(screen.getByTestId('btn-clear-all-confirm'));
    expect(onClearAllOrders).toHaveBeenCalledTimes(1);
    expect(onConfirmingChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByTestId('btn-clear-all')).toBeInTheDocument();
  });

  it('sets data-compact in compact mode', () => {
    render(<ClearAllButton onClearAllOrders={vi.fn()} compact={true} />);
    const btn = screen.getByTestId('btn-clear-all');
    expect(btn).toHaveAttribute('data-compact', 'true');
    expect(btn).toHaveAccessibleName('Clear all orders');
  });

  it('shows a spinner and disables the button while clearing', () => {
    render(<ClearAllButton onClearAllOrders={vi.fn()} clearing={true} />);
    const btn = screen.getByTestId('btn-clear-all');
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleName('Clearing orders');
    expect(btn.querySelector('[data-spinner="true"]')).toBeInTheDocument();
  });
});

describe('OrderFooter', () => {
  it('tells a surrendered seat why it cannot finalize, in place of Finalize', () => {
    const { onFinalizeClick } = footer({
      isSurrendered: true,
      isMultiplayer: true,
    });
    const btn = screen.getByTestId('btn-finalize-orders');
    expect(btn).toBeDisabled();
    expect(btn).toHaveTextContent('Units in Civil Disorder');
    expect(btn).not.toHaveTextContent('Finalize');
    // Drawn neutral, so it reads as off in every theme (a disabled confirm button stays bright).
    expect(btn).toHaveAttribute('data-variant', 'neutral');
    fireEvent.click(btn);
    expect(onFinalizeClick).not.toHaveBeenCalled();
  });

  it('shortens the surrendered label on the phone sheet', () => {
    footer({ isSurrendered: true, isMultiplayer: true, compactLabels: true });
    expect(screen.getByTestId('btn-finalize-orders')).toHaveTextContent(
      'Civil Disorder',
    );
  });

  it('is a fragment, so the sheet can style its buttons as direct children', () => {
    const { container } = footer();
    for (const child of Array.from(container.children)) {
      expect(child.tagName).toBe('BUTTON');
    }
  });

  it('finalizes without showing unconfirmed count', () => {
    const { onFinalizeClick } = footer({ unconfirmedCount: 2 });
    const btn = screen.getByTestId('btn-finalize-orders');
    expect(btn).toHaveTextContent(/^Finalize France Orders$/);
    expect(btn).not.toHaveAttribute('data-warning');
    fireEvent.click(btn);
    expect(onFinalizeClick).toHaveBeenCalledTimes(1);
  });

  it('shows the same Finalize label when everything is confirmed', () => {
    footer({ unconfirmedCount: 0 });
    expect(screen.getByTestId('btn-finalize-orders')).toHaveTextContent(
      /^Finalize France Orders$/,
    );
  });

  it('names the warnings instead when the orders have blocking issues', () => {
    footer({ blockingIssueCount: 1, unconfirmedCount: 3 });
    const btn = screen.getByTestId('btn-finalize-orders');
    expect(btn).toHaveTextContent('Finalize France (1 Warning)');
    expect(btn).toHaveAttribute('data-warning', 'true');
    footer({ blockingIssueCount: 2 });
    expect(screen.getAllByTestId('btn-finalize-orders')[1]).toHaveTextContent(
      'Finalize France (2 Warnings)',
    );
  });

  it('offers to unlock once finalized', () => {
    const { onUnfinalizeClick } = footer({ isFinalized: true });
    expect(screen.queryByTestId('btn-finalize-orders')).toBeNull();
    const btn = screen.getByTestId('btn-unfinalize-orders');
    expect(btn).toHaveTextContent('Orders Finalized');
    fireEvent.click(btn);
    expect(onUnfinalizeClick).toHaveBeenCalledTimes(1);
  });

  describe('solo', () => {
    it.each([
      [false, false, 'Resolve Phase'],
      [true, false, 'Resolve Adjustments & Advance'],
      [false, true, 'Resolve Retreats & Advance'],
    ])('adjudicate label: adjustments %s, retreats %s', (adj, ret, label) => {
      const { onAdjudicateTurn } = footer({
        isAdjustmentPhase: adj,
        isRetreatPhase: ret,
      });
      const btn = screen.getByTestId('btn-adjudicate-phase');
      expect(btn).toHaveTextContent(label);
      fireEvent.click(btn);
      expect(onAdjudicateTurn).toHaveBeenCalledTimes(1);
    });

    it('says Game Over and disables Resolve when the game is won', () => {
      footer({ gameOver: true });
      const btn = screen.getByTestId('btn-adjudicate-phase');
      expect(btn).toHaveTextContent('Game Over');
      expect(btn).toBeDisabled();
    });
  });

  describe('multiplayer', () => {
    it('omits both the solo Resolve button and the consensus card (moved to turn clock)', () => {
      footer({ isMultiplayer: true });
      expect(screen.queryByTestId('btn-adjudicate-phase')).toBeNull();
      expect(screen.queryByTestId('mp-resolution-controls')).toBeNull();
      expect(screen.queryByTestId('mp-consensus-status-card')).toBeNull();
    });

    it('does not render a host override button in the multiplayer footer', () => {
      const { container } = footer({ isMultiplayer: true });
      expect(
        container.querySelector('[data-testid="btn-creator-override"]'),
      ).toBeNull();
    });
  });

  describe('pending loading indicators', () => {
    it('shows a spinner and disables Finalize while finalizing', () => {
      footer({ orderPending: { finalizing: true } });
      const btn = screen.getByTestId('btn-finalize-orders');
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent('Finalizing…');
      expect(btn.querySelector('[data-spinner="true"]')).toBeInTheDocument();
    });

    it('shows a spinner and disables Unlock while unfinalizing', () => {
      footer({ isFinalized: true, orderPending: { finalizing: true } });
      const btn = screen.getByTestId('btn-unfinalize-orders');
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent('Unlocking…');
      expect(btn.querySelector('[data-spinner="true"]')).toBeInTheDocument();
    });

    it('shows a spinner and disables Resolve while adjudicating', () => {
      footer({ orderPending: { adjudicating: true } });
      const btn = screen.getByTestId('btn-adjudicate-phase');
      expect(btn).toBeDisabled();
      expect(btn).toHaveTextContent('Resolving Phase…');
      expect(btn.querySelector('[data-spinner="true"]')).toBeInTheDocument();
    });
  });
});
