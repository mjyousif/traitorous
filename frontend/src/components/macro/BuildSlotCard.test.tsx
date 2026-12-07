// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Order, ProvinceInfo } from '../../types/diplomacy';
import { BuildSlotCard } from './BuildSlotCard';
import { OrderButtonsContext } from './orderButtonsContext';

const MAR: ProvinceInfo = {
  id: 'MAR',
  name: 'Marseilles',
  type: 'COAST',
  is_supply_center: true,
  home_power: 'FRANCE',
  adjacent: [],
} as unknown as ProvinceInfo;
const STP: ProvinceInfo = {
  id: 'STP',
  name: 'St. Petersburg',
  type: 'COAST',
  coasts: ['NC', 'SC'],
  is_supply_center: true,
  home_power: 'RUSSIA',
  adjacent: [],
} as unknown as ProvinceInfo;
const PROVINCES = { MAR, STP };

const order = (
  home: string,
  power: 'FRANCE' | 'RUSSIA',
  extra: Partial<Order>,
): Order => ({
  unit_id: `BUILD_${power}_${home}`,
  power,
  unit_type: 'A',
  origin: home,
  origin_coast: null,
  order_type: 'BUILD',
  via_convoy: false,
  is_explicit: true,
  ...extra,
});

function card(
  buildOrder: Order | undefined,
  {
    home = 'MAR',
    power = 'FRANCE' as const,
    compact = false,
    letters = false,
  }: {
    home?: string;
    power?: 'FRANCE' | 'RUSSIA';
    compact?: boolean;
    letters?: boolean;
  } = {},
) {
  const onUpdateOrder = vi.fn();
  const utils = render(
    <OrderButtonsContext.Provider value={letters ? 'letters' : 'symbols'}>
      <BuildSlotCard
        homeProv={home}
        buildOrder={buildOrder}
        pInfo={PROVINCES[home as 'MAR' | 'STP']}
        activePower={power}
        isSelected={false}
        provinces={PROVINCES}
        compact={compact}
        onSelectUnit={vi.fn()}
        onHoverUnit={vi.fn()}
        onHighlightProvinces={vi.fn()}
        onUpdateOrder={onUpdateOrder}
      />
    </OrderButtonsContext.Provider>,
  );
  return { ...utils, onUpdateOrder };
}

const active = () =>
  Array.from(document.querySelectorAll('[data-active="true"]')).map(
    (el) => (el as HTMLElement).dataset.testid,
  );

describe('BuildSlotCard', () => {
  it('marks the chosen build with data-active and a pill, and shows its piece', () => {
    card(order('MAR', 'FRANCE', { unit_type: 'F' }));
    expect(active()).toEqual(['btn-build-fleet']);
    expect(screen.getByTestId('unit-mini-pill')).toHaveTextContent(
      'Build Fleet',
    );
    expect(screen.getByTestId('unit-type-badge')).toHaveAttribute(
      'data-unit-type',
      'fleet',
    );
    expect(
      document.querySelector('[data-placeholder="true"]'),
    ).not.toBeInTheDocument();
  });

  it('marks the coast of a split-coast fleet build', () => {
    card(order('STP', 'RUSSIA', { unit_type: 'F', origin_coast: 'NC' }), {
      home: 'STP',
      power: 'RUSSIA',
    });
    expect(active()).toEqual(['btn-build-fleet-NC']);
    expect(screen.getByTestId('unit-mini-pill')).toHaveTextContent(
      'Build Fleet (NC)',
    );
  });

  it("shows the server's default waive as unordered", () => {
    card(order('MAR', 'FRANCE', { order_type: 'WAIVE', is_explicit: false }));
    expect(active()).toEqual([]);
    expect(screen.queryByTestId('unit-mini-pill')).toBeNull();
    expect(
      document.querySelector('[data-placeholder="true"]'),
    ).toBeInTheDocument();
  });

  it('shows a waive the player chose', () => {
    card(order('MAR', 'FRANCE', { order_type: 'WAIVE' }));
    expect(active()).toEqual(['btn-build-waive']);
    expect(screen.getByTestId('unit-mini-pill')).toHaveTextContent('Waived');
  });

  it('sends an explicit build when a choice is picked', () => {
    const { onUpdateOrder } = card(undefined);
    fireEvent.click(screen.getByTestId('btn-build-army'));
    expect(onUpdateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        unit_id: 'BUILD_FRANCE_MAR',
        order_type: 'BUILD',
        unit_type: 'A',
        is_explicit: true,
      }),
    );
  });

  it('draws a compact row with icons, or letters when the player picked them', () => {
    card(undefined, { compact: true });
    expect(screen.getByTestId('build-compact-row')).toBeInTheDocument();
    expect(screen.getByTestId('btn-build-army')).toHaveTextContent('');
    expect(
      screen.getByTestId('btn-build-army').querySelector('svg'),
    ).not.toBeNull();

    card(undefined, { compact: true, letters: true, home: 'STP' });
    expect(screen.getAllByTestId('btn-build-army').at(-1)).toHaveTextContent(
      'A',
    );
    expect(screen.getByTestId('btn-build-fleet-NC')).toHaveTextContent('F NC');
  });

  it('sets no inline colours on the card or its buttons', () => {
    const { container } = card(order('MAR', 'FRANCE', {}));
    const styled = Array.from(container.querySelectorAll('[style]')).filter(
      (el) => /background|border|color/.test(el.getAttribute('style') ?? ''),
    );
    expect(styled).toEqual([]);
  });
});
