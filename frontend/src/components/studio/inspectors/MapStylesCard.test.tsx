// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyScratchDraft } from '../../../utils/studio/emptyTemplate';
import { MapStylesCard } from './MapStylesCard';

describe('MapStylesCard', () => {
  it('renders tiles for all 5 standard skins and updates preview on click', () => {
    const draft = createEmptyScratchDraft('test_styles');
    const onSelectPreviewSkin = vi.fn();
    const onCommitDraft = vi.fn();

    render(
      <MapStylesCard
        draft={draft}
        previewSkinId="table"
        onSelectPreviewSkin={onSelectPreviewSkin}
        onCommitDraft={onCommitDraft}
      />,
    );

    expect(screen.getByTestId('studio-style-tile-table')).toBeTruthy();
    expect(screen.getByTestId('studio-style-tile-table-light')).toBeTruthy();
    expect(screen.getByTestId('studio-style-tile-classic')).toBeTruthy();
    expect(screen.getByTestId('studio-style-tile-lamplit')).toBeTruthy();
    expect(screen.getByTestId('studio-style-tile-pearl')).toBeTruthy();

    fireEvent.click(screen.getByTestId('studio-style-tile-lamplit'));
    expect(onSelectPreviewSkin).toHaveBeenCalledWith('lamplit');
  });

  it('commits manifest.defaultSkin and switches preview when default changes', () => {
    const draft = createEmptyScratchDraft('test_styles_default');
    const onSelectPreviewSkin = vi.fn();
    const onCommitDraft = vi.fn();

    render(
      <MapStylesCard
        draft={draft}
        previewSkinId="table"
        onSelectPreviewSkin={onSelectPreviewSkin}
        onCommitDraft={onCommitDraft}
      />,
    );

    fireEvent.change(screen.getByTestId('studio-default-style-select'), {
      target: { value: 'pearl' },
    });

    expect(onSelectPreviewSkin).toHaveBeenCalledWith('pearl');
    expect(onCommitDraft).toHaveBeenCalledTimes(1);
    const updater = onCommitDraft.mock.calls[0][0];
    expect(updater(draft).manifest.defaultSkin).toBe('pearl');
  });
});
