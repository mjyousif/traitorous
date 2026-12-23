// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { LoadedMapPack } from '../../../types/mapPack';
import { createAegeanStarterDraft } from '../../../utils/studio/studioTemplates';
import { NationsInspector } from './NationsInspector';

const renderInspector = () => {
  const draft = createAegeanStarterDraft();
  const liveMapPack = { flags: {} } as unknown as LoadedMapPack;
  return render(
    <NationsInspector
      draft={draft}
      liveMapPack={liveMapPack}
      onCommitDraft={vi.fn()}
      onUploadArtFile={vi.fn()}
      uploadsEnabled
    />,
  );
};

describe('NationsInspector flag designer', () => {
  it("shows the selected nation's colour as colour 1 after switching nations", async () => {
    const user = userEvent.setup();
    renderInspector();

    const firstColour = screen.getByLabelText('1') as HTMLInputElement;
    expect(firstColour.value).toBe('#2563eb');

    await user.click(screen.getByText('Sparta', { selector: 'span' }));

    expect((screen.getByLabelText('1') as HTMLInputElement).value).toBe(
      '#b91c1c',
    );
  });
});
