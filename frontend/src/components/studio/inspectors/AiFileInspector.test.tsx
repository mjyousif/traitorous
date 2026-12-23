// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { copyText } from '../../../utils/clipboard';
import { createBlankStarterDraft } from '../../../utils/studio/studioTemplates';
import type { MapValidationReport } from '../../../utils/studio/studioTypes';
import type { TerrainBrushController } from '../hooks/useTerrainBrush';
import { AiFileInspector } from './AiFileInspector';

vi.mock('../../../utils/clipboard', () => ({
  copyText: vi.fn(async () => true),
}));

const emptyReport: MapValidationReport = {
  valid: true,
  errors: [],
  warnings: [],
  stats: {} as MapValidationReport['stats'],
};

const renderInspector = () => {
  const draft = createBlankStarterDraft('brief_test');
  render(
    <AiFileInspector
      draft={draft}
      clientReport={emptyReport}
      serverReport={null}
      validating={false}
      terrainBrush={{ terrainMask: null } as unknown as TerrainBrushController}
      onValidateServer={vi.fn()}
      onSelectProvince={vi.fn()}
      onCommitDraft={vi.fn()}
    />,
  );
};

const field = (id: string) => document.getElementById(id) as HTMLInputElement;

const copyPrompt = async () => {
  await userEvent.click(screen.getByTestId('studio-ai-copy-brief-btn'));
  await vi.waitFor(() => expect(copyText).toHaveBeenCalled());
  const calls = vi.mocked(copyText).mock.calls;
  return calls[calls.length - 1][0];
};

describe('AiFileInspector brief numbers', () => {
  beforeEach(() => {
    vi.mocked(copyText).mockClear();
  });

  it('lets 24 be typed char by char into an emptied Provinces field', async () => {
    const user = userEvent.setup();
    renderInspector();
    const provinces = field('ai-brief-provs');

    await user.clear(provinces);
    await user.type(provinces, '24');
    expect(provinces.value).toBe('24');

    fireEvent.blur(provinces);
    expect(provinces.value).toBe('24');
  });

  it('lets 10 be typed into Powers', async () => {
    const user = userEvent.setup();
    renderInspector();
    const powers = field('ai-brief-powers');

    await user.clear(powers);
    await user.type(powers, '10');
    fireEvent.blur(powers);

    expect(powers.value).toBe('10');
  });

  it('corrects an over-max value to max on blur', async () => {
    const user = userEvent.setup();
    renderInspector();
    const provinces = field('ai-brief-provs');

    await user.clear(provinces);
    await user.type(provinces, '999');
    fireEvent.blur(provinces);

    expect(provinces.value).toBe('120');
  });

  it('restores the last good value when the field is emptied and blurred', async () => {
    const user = userEvent.setup();
    renderInspector();
    const winScs = field('ai-brief-vcs');
    const before = winScs.value;

    await user.clear(winScs);
    expect(winScs.value).toBe('');
    fireEvent.blur(winScs);

    expect(winScs.value).toBe(before);
  });

  it('restores the number from before the edit when it is backspaced away', async () => {
    const user = userEvent.setup();
    renderInspector();
    const provinces = field('ai-brief-provs');

    await user.clear(provinces);
    await user.type(provinces, '24');
    // "2" is below the minimum on the way to empty, and must not be stored as 6.
    await user.type(provinces, '{Backspace}{Backspace}');
    expect(provinces.value).toBe('');
    fireEvent.blur(provinces);

    expect(provinces.value).toBe('24');
  });

  it('builds the prompt from the typed values', async () => {
    const user = userEvent.setup();
    renderInspector();
    const provinces = field('ai-brief-provs');
    const powers = field('ai-brief-powers');

    await user.clear(provinces);
    await user.type(provinces, '24');
    await user.clear(powers);
    await user.type(powers, '10');

    const prompt = await copyPrompt();
    expect(prompt).toContain('10 playable powers, ~24 total provinces');
  });

  it('builds the prompt from the clamped value when a too-small value is left in the field', async () => {
    const user = userEvent.setup();
    renderInspector();
    const provinces = field('ai-brief-provs');

    await user.clear(provinces);
    await user.type(provinces, '2');

    const prompt = await copyPrompt();
    expect(prompt).toContain('~6 total provinces');
    expect(prompt).not.toContain('~2 total provinces');
  });
});
