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
const franceLeader = LEADER_PORTRAITS.find((p) => p.country === 'France')!;

describe('PortraitPicker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadOwnAvatarUrl).mockResolvedValue(null);
  });

  it('shows visible leader captions and saves the clicked portrait', async () => {
    vi.mocked(saveAccountPortrait).mockResolvedValue({
      avatarUrl: `/portraits/${first.id}.jpg`,
      error: null,
    });
    const onChanged = vi.fn();
    render(<PortraitPicker onChanged={onChanged} />);

    expect(screen.getByText(first.name)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId(`portrait-option-${first.id}`));

    expect(saveAccountPortrait).toHaveBeenCalledWith(first.id);
    await waitFor(() =>
      expect(onChanged).toHaveBeenCalledWith(
        `Portrait set to ${first.name}.`,
        `/portraits/${first.id}.jpg`,
      ),
    );
    expect(screen.getByTestId(`portrait-option-${first.id}`)).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByTestId('portrait-credit')).toHaveTextContent(first.name);
  });

  it('filters portraits by country', async () => {
    render(<PortraitPicker onChanged={vi.fn()} />);

    await userEvent.click(screen.getByTestId('portrait-filter-France'));
    expect(
      screen.getByTestId(`portrait-option-${franceLeader.id}`),
    ).toBeInTheDocument();
    expect(screen.queryByTestId(`portrait-option-${first.id}`)).toBeNull();

    await userEvent.click(screen.getByTestId('portrait-filter-ALL'));
    expect(
      screen.getByTestId(`portrait-option-${first.id}`),
    ).toBeInTheDocument();
  });

  it('marks the current portrait and can clear it', async () => {
    vi.mocked(loadOwnAvatarUrl).mockResolvedValue(`/portraits/${first.id}.jpg`);
    vi.mocked(saveAccountPortrait).mockResolvedValue({
      avatarUrl: null,
      error: null,
    });
    const onChanged = vi.fn();
    render(<PortraitPicker onChanged={onChanged} />);

    const clear = await screen.findByTestId('portrait-clear');
    await userEvent.click(clear);

    expect(saveAccountPortrait).toHaveBeenCalledWith(null);
    await waitFor(() =>
      expect(onChanged).toHaveBeenCalledWith('Portrait removed.', null),
    );
    expect(screen.queryByTestId('portrait-clear')).toBeNull();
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

  it('hides the gallery until toggled when collapsible', async () => {
    render(<PortraitPicker collapsible onChanged={vi.fn()} />);
    expect(screen.queryByTestId(`portrait-option-${first.id}`)).toBeNull();
    await userEvent.click(screen.getByTestId('portrait-toggle'));
    expect(
      screen.getByTestId(`portrait-option-${first.id}`),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('portrait-toggle'));
    expect(screen.queryByTestId(`portrait-option-${first.id}`)).toBeNull();
  });
});
