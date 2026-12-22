// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { TurnHistoryEntry } from '../../types/diplomacy';
import { TurnChronicle, type TurnChronicleProps } from './TurnChronicle';

const ENTRIES: TurnHistoryEntry[] = [
  { index: 0, season: 'Spring', year: 1901, phase: 'Movement' },
  { index: 1, season: 'Spring', year: 1901, phase: 'Admin' },
];

function renderChronicle(overrides: Partial<TurnChronicleProps> = {}) {
  const props: TurnChronicleProps = {
    turn: { season: 'Fall', year: 1901, phase: 'Movement' },
    entries: ENTRIES,
    viewIndex: null,
    onSelect: vi.fn(),
    onStep: vi.fn(),
    ...overrides,
  };
  const view = render(<TurnChronicle {...props} />);
  return { ...view, props };
}

/** The chronicle with its turn held in state, as the app holds it, starting on a past turn. */
function LiveChronicle() {
  const [viewIndex, setViewIndex] = useState<number | null>(1);
  return (
    <TurnChronicle
      turn={{ season: 'Fall', year: 1901, phase: 'Movement' }}
      entries={ENTRIES}
      viewIndex={viewIndex}
      onSelect={setViewIndex}
      onStep={(delta) => setViewIndex((at) => (at ?? 2) + delta)}
    />
  );
}

describe('TurnChronicle', () => {
  it('keeps the full fixed-width bar with disabled history controls before any turn resolves', () => {
    renderChronicle({
      turn: { season: 'Spring', year: 1901, phase: 'Movement' },
      entries: [],
    });
    const pill = screen.getByTestId('turn-chronicle-pill');
    expect(pill).toHaveTextContent('Spring 1901 Movement');
    expect(screen.getByTestId('turn-phase-label')).toHaveTextContent(
      'Movement',
    );
    expect(screen.getByTestId('turn-history-prev')).toBeDisabled();
    expect(screen.getByTestId('turn-history-next')).toBeDisabled();
    expect(screen.getByTestId('turn-history-select')).toBeDisabled();
  });

  it('keeps focus in the control when a button disables or removes itself', async () => {
    const user = userEvent.setup();
    render(<LiveChronicle />);
    screen.getByTestId('turn-history-prev').focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('turn-history-prev')).toBeDisabled();
    expect(screen.getByTestId('turn-history-next')).toHaveFocus();

    screen.getByTestId('turn-history-live').focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByTestId('turn-history-live')).toBeNull();
    expect(screen.getByTestId('turn-history-select')).toHaveFocus();
  });

  it('steps turns, selects from IconSelectDropdown, and returns to live', async () => {
    const user = userEvent.setup();
    const { props, rerender } = renderChronicle();

    const prev = screen.getByTestId('turn-history-prev');
    const next = screen.getByTestId('turn-history-next');
    const select = screen.getByTestId('turn-history-select');

    // Prev/next buttons sit to the left of the turn dropdown inside the chronicle pill.
    expect(
      prev.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      next.compareDocumentPosition(select) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId('turn-history')).not.toHaveAttribute(
      'data-turn-dir',
    );

    await user.click(prev);
    expect(props.onStep).toHaveBeenCalledWith(-1);

    expect(next).toBeDisabled();
    expect(screen.queryByTestId('turn-history-live')).toBeNull();
    expect(screen.getByTestId('turn-chronicle-pill')).not.toHaveTextContent(
      /\bLIVE\b/i,
    );

    await user.click(select);
    await user.click(screen.getByTestId('turn-history-option-0'));
    expect(props.onSelect).toHaveBeenCalledWith(0);

    rerender(<TurnChronicle {...props} viewIndex={1} />);
    expect(screen.getByTestId('turn-history')).toHaveAttribute(
      'data-turn-dir',
      'back',
    );
    expect(screen.getByTestId('turn-chronicle-pill')).toHaveAttribute(
      'data-viewing-past',
      'true',
    );
    expect(screen.getByTestId('turn-chronicle-pill')).toHaveAttribute(
      'data-admin-phase',
      'true',
    );
    expect(screen.getByTestId('turn-history-live')).toHaveAttribute(
      'data-admin-phase',
      'true',
    );
    expect(select).toHaveTextContent('Spring 1901 — Admin Edit');
    expect(next).toBeEnabled();

    const liveBtn = screen.getByTestId('turn-history-live');
    expect(
      select.compareDocumentPosition(liveBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(liveBtn).toHaveAttribute('aria-label', 'Back to live');
    expect(liveBtn).toHaveTextContent('');
    await user.click(liveBtn);
    expect(props.onSelect).toHaveBeenCalledWith(null);

    rerender(<TurnChronicle {...props} viewIndex={null} />);
    expect(screen.getByTestId('turn-history')).toHaveAttribute(
      'data-turn-dir',
      'forward',
    );

    rerender(<TurnChronicle {...props} viewIndex={1} />);
    await user.click(next);
    expect(props.onStep).toHaveBeenCalledWith(1);

    await user.click(select);
    await user.click(screen.getByTestId('turn-history-option-live'));
    expect(props.onSelect).toHaveBeenCalledWith(null);
  });

  it('locks the dropdown and step arrows while locked is true', () => {
    renderChronicle({ viewIndex: 0, locked: true });
    expect(screen.getByTestId('turn-history-select')).toBeDisabled();
    expect(screen.getByTestId('turn-history-select')).toHaveAttribute(
      'title',
      'Locked while in admin mode',
    );
    expect(screen.getByTestId('turn-history-prev')).toBeDisabled();
    expect(screen.getByTestId('turn-history-next')).toBeDisabled();
  });

  it('marks the chronicle as hypothetical when sandboxMode is active', () => {
    const { rerender } = renderChronicle({ sandboxMode: true });
    expect(screen.getByTestId('turn-history')).toHaveAttribute(
      'data-hypothetical',
      'true',
    );
    rerender(
      <TurnChronicle
        turn={{ season: 'Spring', year: 1901, phase: 'Movement' }}
        entries={ENTRIES}
        sandboxMode={false}
      />,
    );
    expect(screen.getByTestId('turn-history')).not.toHaveAttribute(
      'data-hypothetical',
    );
  });

  it('styles hypothetical turns green in the dropdown while keeping real turns normal', async () => {
    const user = userEvent.setup();
    const mixedEntries: TurnHistoryEntry[] = [
      {
        index: 0,
        season: 'Spring',
        year: 1901,
        phase: 'Movement',
        hypothetical: false,
      },
      {
        index: 1,
        season: 'Fall',
        year: 1901,
        phase: 'Movement',
        hypothetical: true,
      },
    ];
    const { rerender } = renderChronicle({
      turn: { season: 'Winter', year: 1901, phase: 'Adjustments' },
      entries: mixedEntries,
      sandboxMode: true,
    });

    await user.click(screen.getByTestId('turn-history-select'));
    const liveOpt = screen.getByTestId('turn-history-option-live');
    const hypOpt = screen.getByTestId('turn-history-option-1');
    const realOpt = screen.getByTestId('turn-history-option-0');

    expect(screen.getByText('Hypothetical')).toBeInTheDocument();
    expect(screen.getByText('Match History')).toBeInTheDocument();
    expect(liveOpt.className).toContain('dropdownOptionHypothetical');
    expect(hypOpt.className).toContain('dropdownOptionHypothetical');
    expect(realOpt.className).not.toContain('dropdownOptionHypothetical');

    // Viewing a hypothetical past turn keeps the trigger green; viewing a real past turn uses normal past styling.
    rerender(
      <TurnChronicle
        turn={{ season: 'Winter', year: 1901, phase: 'Adjustments' }}
        entries={mixedEntries}
        viewIndex={1}
        sandboxMode={true}
      />,
    );
    expect(screen.getByTestId('turn-history')).toHaveAttribute(
      'data-hypothetical',
      'true',
    );

    rerender(
      <TurnChronicle
        turn={{ season: 'Winter', year: 1901, phase: 'Adjustments' }}
        entries={mixedEntries}
        viewIndex={0}
        sandboxMode={true}
      />,
    );
    expect(screen.getByTestId('turn-history')).not.toHaveAttribute(
      'data-hypothetical',
    );
  });
});
