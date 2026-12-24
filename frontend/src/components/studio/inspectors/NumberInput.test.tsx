// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createAegeanStarterDraft } from '../../../utils/studio/studioTemplates';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { ArtInspector } from './ArtInspector';
import { StyleInspector } from './StyleInspector';

function artDraft(): StudioDraft {
  const draft = createAegeanStarterDraft();
  draft.manifest.layers.art = {
    background: { asset: 'art/background.webp', offsetX: 10 },
  } as StudioDraft['manifest']['layers']['art'];
  return draft;
}

function Harness({
  inspector,
  initial,
  onDraft,
}: {
  inspector: 'art' | 'style';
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
      {inspector === 'art' ? (
        <ArtInspector
          draft={draft}
          onCommitDraft={commit}
          onUploadArtFile={async () => null}
        />
      ) : (
        <StyleInspector
          draft={draft}
          selectedProvinceId="ATH"
          onCommitDraft={commit}
        />
      )}
    </>
  );
}

/** The input under a field's label (these labels are not tied to an id). */
const field = (label: string) =>
  screen.getByText(label).parentElement?.querySelector('input') as Element;

describe('Studio number fields', () => {
  it('accepts a typed negative art offset and follows outside changes', async () => {
    const user = userEvent.setup();
    const onDraft = vi.fn();
    render(<Harness inspector="art" initial={artDraft()} onDraft={onDraft} />);
    const offset = () =>
      onDraft.mock.lastCall?.[0].manifest.layers.art.background.offsetX;

    for (const label of ['Offset X', 'Offset Y']) {
      await user.clear(field(label));
      await user.type(field(label), '-50');
      expect(field(label)).toHaveValue(-50);
    }
    expect(offset()).toBe(-50);

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(field('Offset X')).toHaveValue(10);
  });

  it('does not commit an emptied field and restores it on blur', async () => {
    const user = userEvent.setup();
    const onDraft = vi.fn();
    render(<Harness inspector="art" initial={artDraft()} onDraft={onDraft} />);

    await user.clear(field('Offset X'));
    expect(onDraft).not.toHaveBeenCalled();
    await user.tab();
    expect(field('Offset X')).toHaveValue(10);
  });

  it('accepts a negative angle, decimals, and a two-digit size over the minimum', async () => {
    const user = userEvent.setup();
    const onDraft = vi.fn();
    render(
      <Harness
        inspector="style"
        initial={createAegeanStarterDraft()}
        onDraft={onDraft}
      />,
    );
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
});
