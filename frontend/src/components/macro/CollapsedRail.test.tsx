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
  it('omits the power flag and unconfirmed order count', () => {
    const c = rail();
    expect(c.querySelector('[data-testid="rail-power-crest"]')).toBeNull();
    expect(c.querySelector('svg.power-flag')).toBeNull();
    expect(
      c.querySelector('[data-testid="rail-badge-unconfirmed"]'),
    ).toBeNull();
    expect(c.querySelector('[data-testid="rail-badge-clean"]')).toBeNull();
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

  it('shows the Player Management users icon for the participants mode', () => {
    const { container } = render(
      <CollapsedRail
        activePower="FRANCE"
        progress={progressFor()}
        onToggleCollapse={vi.fn()}
        adminMode="participants"
      />,
    );
    const crest = screen.getByTestId('rail-admin-crest');
    expect(crest).toHaveAttribute('title', 'Player Management');
    expect(crest.querySelector('svg.lucide-users')).not.toBeNull();
    expect(
      container.querySelector('[data-testid="rail-warn-badge"]'),
    ).toBeNull();
  });
});
