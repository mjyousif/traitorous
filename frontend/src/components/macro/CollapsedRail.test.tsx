// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { A_PAR, issue, progressFor } from '../../test/macroFixtures';
import { CollapsedRail } from './CollapsedRail';

const rail = (progress = progressFor(), onToggleCollapse?: () => void) =>
  render(
    <CollapsedRail
      activePower="FRANCE"
      progress={progress}
      onToggleCollapse={onToggleCollapse}
    />,
  ).container;

describe('CollapsedRail', () => {
  it('shows the crest with the power, its units and its centers', () => {
    const c = rail();
    const crest = c.querySelector(
      '[data-testid="rail-power-crest"]',
    ) as HTMLElement;
    expect(crest).toHaveAttribute(
      'title',
      'Commanding French Republic (3 Units, 3 SC)',
    );
  });

  it('draws the crest flag at 18 by 12', () => {
    const flag = rail().querySelector('svg.power-flag') as SVGElement;
    expect([flag.getAttribute('width'), flag.getAttribute('height')]).toEqual([
      '18',
      '12',
    ]);
  });

  it('shows the unconfirmed count, or a check when everything is confirmed', () => {
    expect(
      rail().querySelector('[data-testid="rail-badge-unconfirmed"]'),
    ).toHaveTextContent('3');
    const confirmed = Object.fromEntries(
      Object.values(progressFor().unitsByProv).map((u) => [
        u.id,
        { unit_id: u.id, is_explicit: true },
      ]),
    );
    const c = rail(progressFor({ orders: confirmed as never }));
    expect(
      c.querySelectorAll('[data-testid="rail-badge-clean"]')[0],
    ).toHaveTextContent('✓');
  });

  it('warns about every issue, informational ones included', () => {
    expect(rail().querySelector('[data-testid="rail-warn-badge"]')).toBeNull();
    const c = rail(progressFor({ issues: [issue(A_PAR, 'info')] }));
    expect(c.querySelector('[data-testid="rail-warn-badge"]')).toHaveAttribute(
      'title',
      '1 tactical issues',
    );
  });

  it('has no duplicate expand buttons inside the rail', () => {
    const c = rail();
    expect(c.querySelectorAll('button')).toHaveLength(0);
  });

  it('shows admin edit-board icons and staged change count instead of country/unit icons', () => {
    const onToggleCollapse = vi.fn();
    const { container, rerender } = render(
      <CollapsedRail
        activePower="FRANCE"
        progress={progressFor({ issues: [issue(A_PAR, 'info')] })}
        onToggleCollapse={onToggleCollapse}
        adminMode="direct-edit"
        stagedChangesCount={0}
      />,
    );
    expect(
      container.querySelector('[data-testid="rail-power-crest"]'),
    ).toBeNull();
    expect(container.querySelector('svg.power-flag')).toBeNull();
    expect(
      container.querySelector('[data-testid="rail-warn-badge"]'),
    ).toBeNull();
    const editCrest = screen.getByTestId('rail-admin-crest');
    expect(editCrest).toHaveAttribute('title', 'Edit Board');
    expect(editCrest.querySelector('svg.lucide-pencil')).not.toBeNull();

    rerender(
      <CollapsedRail
        activePower="FRANCE"
        progress={progressFor({ issues: [issue(A_PAR, 'info')] })}
        onToggleCollapse={onToggleCollapse}
        adminMode="direct-edit"
        stagedChangesCount={2}
      />,
    );
    expect(screen.getByTestId('rail-badge-staged')).toHaveTextContent('2');
  });

  it('shows admin turn-clock clock icon instead of country/unit icons or shield', () => {
    const { container } = render(
      <CollapsedRail
        activePower="FRANCE"
        progress={progressFor({ issues: [issue(A_PAR, 'info')] })}
        onToggleCollapse={vi.fn()}
        adminMode="turn-clock"
      />,
    );
    expect(
      container.querySelector('[data-testid="rail-power-crest"]'),
    ).toBeNull();
    expect(container.querySelector('svg.power-flag')).toBeNull();
    expect(
      container.querySelector('[data-testid="rail-warn-badge"]'),
    ).toBeNull();
    const clockCrest = screen.getByTestId('rail-admin-crest');
    expect(clockCrest).toHaveAttribute('title', 'Turn and Clock Settings');
    expect(clockCrest.querySelector('svg.lucide-clock')).not.toBeNull();
  });
});
