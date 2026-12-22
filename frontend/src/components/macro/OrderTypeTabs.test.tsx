// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { A_BRE, F_ENG, MACRO_PROVINCES } from '../../test/macroFixtures';
import { orderFor, unitAt } from '../../test/mapFixtures';
import type { Order } from '../../types/diplomacy';
import { OrderTypeTabs } from './OrderTypeTabs';
import { OrderButtonsContext } from './orderButtonsContext';

const tabs = (over: Partial<Parameters<typeof OrderTypeTabs>[0]> = {}) => {
  const handleOrderTypeChange = vi.fn();
  const { container, unmount } = render(
    <OrderTypeTabs
      unit={A_BRE}
      order={undefined}
      provinces={MACRO_PROVINCES}
      validRetreats={[]}
      isDisbanding={false}
      isRetreatPhase={false}
      isAdjustmentPhase={false}
      buildCount={0}
      disbandsSettled
      handleOrderTypeChange={handleOrderTypeChange}
      {...over}
    />,
  );
  return { container, handleOrderTypeChange, unmount };
};

const names = (c: HTMLElement) =>
  Array.from(c.querySelectorAll('button')).map((b) => b.textContent?.trim());

describe('OrderTypeTabs in a movement phase', () => {
  it('offers Hold, Move and Support to an army, with Hold active by default', () => {
    const { container } = tabs();
    expect(names(container)).toEqual(['Hold', 'Move', 'Support']);
    expect(container.querySelector('[data-active="true"]')).toHaveTextContent(
      'Hold',
    );
  });

  it('offers a convoy only to a fleet at sea', () => {
    expect(names(tabs({ unit: F_ENG }).container)).toEqual([
      'Hold',
      'Move',
      'Support',
      'Convoy',
    ]);
    const coastal = unitAt('FRANCE', 'F', 'BRE');
    expect(names(tabs({ unit: coastal }).container)).not.toContain('Convoy');
  });

  it("marks the unit's current order type active", () => {
    const { container } = tabs({ order: orderFor(A_BRE, 'SUPPORT') });
    expect(container.querySelectorAll('[data-active="true"]')).toHaveLength(1);
    expect(container.querySelector('[data-active="true"]')).toHaveTextContent(
      'Support',
    );
  });

  it('asks for the type that was pressed', () => {
    const { handleOrderTypeChange } = tabs({ unit: F_ENG });
    fireEvent.click(screen.getByTestId('btn-order-type-CONVOY'));
    expect(handleOrderTypeChange).toHaveBeenCalledWith(F_ENG, 'CONVOY');
    fireEvent.click(screen.getByTestId('btn-order-type-MOVE'));
    expect(handleOrderTypeChange).toHaveBeenLastCalledWith(F_ENG, 'MOVE');
  });
});

describe('OrderTypeTabs compact buttons', () => {
  const lettered = (over: Partial<Parameters<typeof OrderTypeTabs>[0]>) =>
    render(
      <OrderButtonsContext.Provider value="letters">
        <OrderTypeTabs
          unit={A_BRE}
          order={undefined}
          provinces={MACRO_PROVINCES}
          validRetreats={[]}
          isDisbanding={false}
          isRetreatPhase={false}
          isAdjustmentPhase={false}
          buildCount={0}
          disbandsSettled
          compact
          handleOrderTypeChange={vi.fn()}
          {...over}
        />
      </OrderButtonsContext.Provider>,
    ).container;

  it('show symbols by default, named for screen readers', () => {
    const { container } = tabs({ unit: F_ENG, compact: true });
    expect(names(container)).toEqual(['', '', '', '']);
    expect(container.querySelectorAll('button svg')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Support' })).toBeEnabled();
  });

  it('show H, M, S and C when the player picks letters (#514)', () => {
    const container = lettered({ unit: F_ENG });
    expect(names(container)).toEqual(['H', 'M', 'S', 'C']);
    expect(container.querySelectorAll('button svg')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Convoy' })).toHaveTextContent(
      'C',
    );
  });

  it('keep the disabled C for an army, as the symbol row does', () => {
    const c = screen.getByTestId.bind(screen);
    lettered({});
    expect(c('btn-order-type-CONVOY')).toBeDisabled();
    expect(c('btn-order-type-CONVOY')).toHaveTextContent('C');
  });

  it('show R and D for a dislodged unit', () => {
    const dislodged = unitAt('FRANCE', 'A', 'PAR', { is_dislodged: true });
    const container = lettered({
      unit: dislodged,
      isRetreatPhase: true,
      validRetreats: [{ province: 'BUR', coasts: [] }],
    });
    expect(names(container)).toEqual(['R', 'D']);
  });

  it('leave the full cards with their icon and word', () => {
    const container = lettered({ compact: false });
    expect(names(container)).toEqual(['Hold', 'Move', 'Support']);
  });
});

describe('OrderTypeTabs in a retreat phase', () => {
  const dislodged = unitAt('FRANCE', 'A', 'PAR', { is_dislodged: true });
  const retreat = (over: Partial<Parameters<typeof OrderTypeTabs>[0]> = {}) =>
    tabs({ unit: dislodged, isRetreatPhase: true, ...over });

  it('shows nothing for a unit that was not dislodged', () => {
    expect(tabs({ isRetreatPhase: true }).container.innerHTML).toBe('');
  });

  it('offers Retreat and Disband when there is somewhere to go', () => {
    const { container, handleOrderTypeChange } = retreat({
      validRetreats: [{ province: 'BUR', coasts: [] }],
    });
    expect(names(container)).toEqual(['Retreat', 'Disband']);
    fireEvent.click(screen.getByTestId('btn-order-retreat'));
    expect(handleOrderTypeChange).toHaveBeenCalledWith(dislodged, 'RETREAT');
  });

  it('offers only Disband when there is nowhere to retreat', () => {
    const { container, handleOrderTypeChange } = retreat();
    expect(names(container)).toEqual(['Disband']);
    fireEvent.click(screen.getByTestId('btn-order-disband'));
    expect(handleOrderTypeChange).toHaveBeenCalledWith(dislodged, 'DISBAND');
  });

  it('marks Retreat as a warning choice and Disband as a danger one', () => {
    // The theme colours a chosen tone (orange and red in Default); no colour is set inline.
    const r = retreat({
      validRetreats: [{ province: 'BUR', coasts: [] }],
      order: orderFor(dislodged, 'RETREAT', { target: 'BUR' }),
    });
    const retreatBtn = screen.getByTestId('btn-order-retreat');
    expect(retreatBtn).toHaveAttribute('data-tone', 'warning');
    expect(retreatBtn).toHaveAttribute('data-active', 'true');
    expect(retreatBtn.getAttribute('style')).toBeNull();
    expect(screen.getByTestId('btn-order-disband')).toHaveAttribute(
      'data-tone',
      'danger',
    );
    expect(screen.getByTestId('btn-order-disband')).not.toHaveAttribute(
      'data-active',
    );
    r.container.remove();
    const d = retreat({ order: orderFor(dislodged, 'DISBAND') });
    const chosen = d.container.querySelector('[data-active="true"]');
    expect(chosen).toHaveAttribute('data-testid', 'btn-order-disband');
    expect(chosen).toHaveAttribute('data-tone', 'danger');
  });

  it("leaves Disband unpressed for the server's default disband (#257)", () => {
    retreat({
      validRetreats: [{ province: 'BUR', coasts: [] }],
      order: orderFor(dislodged, 'DISBAND', { is_explicit: false }),
    });
    expect(screen.getByTestId('btn-order-disband')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });
});

describe('OrderTypeTabs in winter', () => {
  const winter = (over: Partial<Parameters<typeof OrderTypeTabs>[0]> = {}) =>
    tabs({ isAdjustmentPhase: true, ...over });

  it('shows nothing when no disbands are owed', () => {
    expect(winter({ buildCount: 0 }).container.innerHTML).toBe('');
    expect(winter({ buildCount: 2 }).container.innerHTML).toBe('');
    // A build table entry without a count owes nothing, as before.
    expect(winter({ buildCount: Number.NaN }).container.innerHTML).toBe('');
  });

  it('lights Keep only for a choice, or once every disband owed is picked (#983)', () => {
    const keep = () => screen.getByTestId('btn-adjustment-keep');
    const drawn = (
      order: Partial<Order>,
      disbandsSettled: boolean,
    ): string | null => {
      const { unmount } = winter({
        buildCount: -1,
        order: orderFor(A_BRE, 'HOLD', order),
        disbandsSettled,
      });
      const pressed = keep().getAttribute('aria-pressed');
      unmount();
      return pressed;
    };
    expect(drawn({ is_explicit: false }, false)).toBe('false');
    expect(drawn({ is_explicit: true }, false)).toBe('true');
    expect(drawn({ is_explicit: false }, true)).toBe('true');
  });

  it('offers Keep or Disband when units must go', () => {
    const { container, handleOrderTypeChange } = winter({
      buildCount: -1,
      disbandsSettled: true,
    });
    expect(names(container)).toEqual(['Keep Unit', 'Disband Unit']);
    expect(container.querySelector('[data-active="true"]')).toHaveTextContent(
      'Keep Unit',
    );
    fireEvent.click(screen.getByTestId('btn-adjustment-keep'));
    expect(handleOrderTypeChange).toHaveBeenCalledWith(A_BRE, 'HOLD');
    fireEvent.click(screen.getByTestId('btn-adjustment-disband'));
    expect(handleOrderTypeChange).toHaveBeenLastCalledWith(A_BRE, 'DISBAND');
  });

  it('moves the active mark to Disband, a danger choice, for a unit being disbanded', () => {
    const { container } = winter({ buildCount: -1, isDisbanding: true });
    expect(container.querySelector('[data-active="true"]')).toHaveTextContent(
      'Disband Unit',
    );
    expect(container.querySelector('[data-active="true"]')).toHaveAttribute(
      'data-tone',
      'danger',
    );
  });
});
