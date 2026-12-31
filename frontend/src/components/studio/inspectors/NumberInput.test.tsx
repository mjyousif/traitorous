// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { makeAegeanDraft } from '../../../test/studioDraftFixtures';
import {
  autoLabelFootprints,
  overlapsAny,
} from '../../../utils/studio/labelCollision';
import type { AutoLabelFootprint } from '../../../utils/studio/labelCollision';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { StyleInspector } from './StyleInspector';

function Harness({
  initial,
  onDraft,
}: {
  initial: StudioDraft;
  onDraft: (draft: StudioDraft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const commit = (updater: (prev: StudioDraft) => StudioDraft) => {
    const next = updater(draft);
    onDraft(next);
    setDraft(next);
  };
  return (
    <>
      <button type="button" onClick={() => setDraft(initial)}>
        Undo
      </button>
      <StyleInspector
        draft={draft}
        selectedProvinceId="ATH"
        onCommitDraft={commit}
      />
    </>
  );
}

/** The input under a field's label (these labels are not tied to an id). */
const field = (label: string) =>
  screen.getByText(label).parentElement?.querySelector('input') as Element;

describe('Studio number fields', () => {
  it('follows outside changes', async () => {
    const user = userEvent.setup();
    render(<Harness initial={makeAegeanDraft()} onDraft={vi.fn()} />);
    await user.clear(field('Angle°'));
    await user.type(field('Angle°'), '-50');
    expect(field('Angle°')).toHaveValue(-50);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(field('Angle°')).toHaveValue(0);
  });

  it('does not commit an emptied field and restores it on blur', async () => {
    const user = userEvent.setup();
    const onDraft = vi.fn();
    render(<Harness initial={makeAegeanDraft()} onDraft={onDraft} />);

    await user.clear(field('Angle°'));
    expect(onDraft).not.toHaveBeenCalled();
    await user.tab();
    expect(field('Angle°')).toHaveValue(0);
  });

  it('accepts a negative angle, decimals, and a two-digit size over the minimum', async () => {
    const user = userEvent.setup();
    const onDraft = vi.fn();
    render(<Harness initial={makeAegeanDraft()} onDraft={onDraft} />);
    const name = () => onDraft.mock.lastCall?.[0].style.provinces.ATH.name;

    await user.clear(field('Angle°'));
    await user.type(field('Angle°'), '-35');
    expect(name().angle).toBe(-35);

    await user.clear(field('Spacing'));
    await user.type(field('Spacing'), '-1.5');
    expect(name().spacing).toBe(-1.5);

    await user.clear(field('Size'));
    await user.type(field('Size'), '14');
    expect(name().size).toBe(14);

    await user.clear(field('Size'));
    await user.type(field('Size'), '3');
    await user.tab();
    expect(name().size).toBe(6);
    expect(field('Size')).toHaveValue(6);
  });

  it('auto-fits labels without overlapping them', async () => {
    const user = userEvent.setup();
    const initial = makeAegeanDraft();
    const onDraft = vi.fn();
    render(<Harness initial={initial} onDraft={onDraft} />);

    await user.click(
      screen.getByRole('button', { name: 'Auto-fit labels' }),
    );

    const next = onDraft.mock.lastCall?.[0] as typeof initial;
    expect(next).toBeDefined();
    let changed = 0;
    const occupied: AutoLabelFootprint[] = [];
    for (const [id, provinceStyle] of Object.entries(initial.style.provinces)) {
      if (!provinceStyle.name) continue;
      const typography = initial.style.typography[
        initial.nodes.provinces[id].type
      ];
      const supplyCenter = initial.nodes.provinces[id].isSupplyCenter
        ? typography.supplyCenter
        : undefined;
      const sizeScale = initial.nodes.provinces[id].isSupplyCenter
        ? supplyCenter?.sizeScale ?? typography.sizeScale ?? 1
        : typography.sizeScale ?? 1;
      const uppercase = supplyCenter?.uppercase ?? typography.uppercase;
      const text = uppercase
        ? initial.nodes.provinces[id].name.toUpperCase()
        : initial.nodes.provinces[id].name;
      const actual = next.style.provinces[id].name!;
      const footprints = autoLabelFootprints(
        text,
        actual,
        {
          ...actual,
          spacing:
            actual.spacing ??
            supplyCenter?.letterSpacing ??
            typography.letterSpacing,
        },
        sizeScale,
      );
      expect(overlapsAny(footprints, occupied), id).toBe(false);
      occupied.push(...footprints);
      expect(actual.size, id).toBeGreaterThanOrEqual(13);
      expect(actual.size, id).toBeLessThanOrEqual(16);
      if (
        actual.angle !== provinceStyle.name.angle ||
        actual.x !== provinceStyle.name.x ||
        actual.y !== provinceStyle.name.y ||
        actual.size !== provinceStyle.name.size ||
        JSON.stringify(actual.wrap) !== JSON.stringify(provinceStyle.name.wrap)
      ) {
        changed++;
      }
    }
    expect(changed).toBeGreaterThan(0);
  });
});
