// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { StudioMapListResponse } from '../../utils/studio/studioTypes';
import { StudioHub } from './StudioHub';

const EMPTY_LIB: StudioMapListResponse = { myMaps: [], templates: [] };
const POPULATED_LIB: StudioMapListResponse = {
  myMaps: [
    {
      id: 'aegean_1',
      name: 'Aegean Sea',
      version: '1.0',
      authorId: 'u1',
      isPublic: false,
      isBundled: false,
      powerCount: 3,
      scCount: 9,
      provinceCount: 24,
      victoryCenters: 5,
      startSeason: 'Spring',
      startYear: 1901,
      updatedAt: null,
    },
    {
      id: 'japan_1',
      name: 'Japan',
      version: '1.0',
      authorId: 'u1',
      isPublic: true,
      isBundled: false,
      powerCount: 4,
      scCount: 12,
      provinceCount: 30,
      victoryCenters: 7,
      startSeason: 'Spring',
      startYear: 1901,
      updatedAt: null,
    },
  ],
  templates: [],
};

describe('StudioHub', () => {
  it('shows sign-in prompt with Start Designing when signed out', async () => {
    const user = userEvent.setup();
    const onOpenAuth = vi.fn();
    const onCreateNewMap = vi.fn();
    render(
      <StudioHub
        isSignedIn={false}
        library={EMPTY_LIB}
        loadingLibrary={false}
        onCreateNewMap={onCreateNewMap}
        onOpenAuth={onOpenAuth}
        onOpenMap={vi.fn()}
        onPlaytestMap={vi.fn()}
        onHostWithMap={vi.fn()}
      />,
    );
    expect(screen.getByText('Sign In to Save Custom Maps')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(onOpenAuth).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Start Designing' }));
    expect(onCreateNewMap).toHaveBeenCalledTimes(1);
  });

  it('shows empty state CTA when signed in with no saved maps', async () => {
    const user = userEvent.setup();
    const onCreateNewMap = vi.fn();
    render(
      <StudioHub
        isSignedIn
        library={EMPTY_LIB}
        loadingLibrary={false}
        onCreateNewMap={onCreateNewMap}
        onOpenAuth={vi.fn()}
        onOpenMap={vi.fn()}
        onPlaytestMap={vi.fn()}
        onHostWithMap={vi.fn()}
      />,
    );
    expect(screen.getByTestId('studio-hub-empty')).toBeInTheDocument();
    await user.click(screen.getByTestId('studio-hub-create-first-btn'));
    expect(onCreateNewMap).toHaveBeenCalledTimes(1);
  });

  it('renders map cards with Open, Playtest, and Host Match (only for published)', async () => {
    const user = userEvent.setup();
    const onOpenMap = vi.fn();
    const onPlaytestMap = vi.fn();
    const onHostWithMap = vi.fn();
    render(
      <StudioHub
        isSignedIn
        library={POPULATED_LIB}
        loadingLibrary={false}
        onCreateNewMap={vi.fn()}
        onOpenAuth={vi.fn()}
        onOpenMap={onOpenMap}
        onPlaytestMap={onPlaytestMap}
        onHostWithMap={onHostWithMap}
      />,
    );
    expect(screen.getByTestId('studio-hub-card-aegean_1')).toHaveTextContent(
      'Draft',
    );
    expect(screen.getByTestId('studio-hub-card-japan_1')).toHaveTextContent(
      'Published',
    );
    expect(
      screen.queryByTestId('studio-hub-host-aegean_1'),
    ).not.toBeInTheDocument();
    await user.click(screen.getByTestId('studio-hub-open-aegean_1'));
    expect(onOpenMap).toHaveBeenCalledWith('aegean_1', expect.anything());
    await user.click(screen.getByTestId('studio-hub-playtest-japan_1'));
    expect(onPlaytestMap).toHaveBeenCalledWith('japan_1');
    await user.click(screen.getByTestId('studio-hub-host-japan_1'));
    expect(onHostWithMap).toHaveBeenCalledWith('japan_1');
  });
});
