// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEADER_PORTRAITS } from '../../data/leaderPortraits';
import { loadOwnAvatarUrl, saveAccountPortrait } from '../../lib/portraits';
import { PortraitPicker } from './PortraitPicker';

vi.mock('../../lib/portraits', () => ({
  loadOwnAvatarUrl: vi.fn(),
  saveAccountPortrait: vi.fn(),
}));

const first = LEADER_PORTRAITS[0];

describe('PortraitPicker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadOwnAvatarUrl).mockResolvedValue(null);
  });

  it('saves the clicked portrait and reports it', async () => {
    vi.mocked(saveAccountPortrait).mockResolvedValue({
      avatarUrl: `/portraits/${first.id}.jpg`,
      error: null,
    });
    const onChanged = vi.fn();
    render(<PortraitPicker onChanged={onChanged} />);

    await userEvent.click(screen.getByTestId(`portrait-option-${first.id}`));

    expect(saveAccountPortrait).toHaveBeenCalledWith(first.id);
    await waitFor(() =>
      expect(onChanged).toHaveBeenCalledWith(`Portrait set to ${first.name}.`),
    );
    expect(screen.getByTestId(`portrait-option-${first.id}`)).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('marks the current portrait and can clear it', async () => {
    vi.mocked(loadOwnAvatarUrl).mockResolvedValue(`/portraits/${first.id}.jpg`);
    vi.mocked(saveAccountPortrait).mockResolvedValue({
      avatarUrl: null,
      error: null,
    });
    render(<PortraitPicker onChanged={vi.fn()} />);

    const clear = await screen.findByTestId('portrait-clear');
    await userEvent.click(clear);

    expect(saveAccountPortrait).toHaveBeenCalledWith(null);
    await waitFor(() =>
      expect(screen.queryByTestId('portrait-clear')).toBeNull(),
    );
  });

  it('shows the error and keeps the selection when saving fails', async () => {
    vi.mocked(saveAccountPortrait).mockResolvedValue({
      avatarUrl: null,
      error: 'Nope.',
    });
    const onChanged = vi.fn();
    render(<PortraitPicker onChanged={onChanged} />);

    await userEvent.click(screen.getByTestId(`portrait-option-${first.id}`));

    expect(await screen.findByRole('alert')).toHaveTextContent('Nope.');
    expect(onChanged).not.toHaveBeenCalled();
  });
});
