// @vitest-environment jsdom
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAegeanStarterDraft,
  createEmptyScratchDraft,
} from '../../utils/studio/studioTemplates';
import { MapStudioPage } from './MapStudioPage';

describe('MapStudioPage', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/studio-geo/')) {
          return new Response(
            JSON.stringify({ type: 'FeatureCollection', features: [] }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ myMaps: [], templates: [] }), {
          status: 200,
        });
      }),
    );
  });

  it('opens directly into World Crop when no initialMapId is given and removes synthetic starters from Maps modal', async () => {
    const user = userEvent.setup();
    render(
      <MapStudioPage
        authUser={{
          id: 'u_alice',
          user_id: 'u_alice',
          displayName: 'Alice',
          email: null,
        }}
        onOpenAuth={vi.fn()}
        onPlaytestMap={vi.fn(async () => {})}
        onHostWithMap={vi.fn()}
        triggerToast={vi.fn()}
      />,
    );

    const tablist = await screen.findByRole('tablist', {
      name: 'Map Studio stages',
    });
    expect(screen.getByTestId('studio-step-world-crop')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('studio-step-silhouette')).toBeDisabled();
    expect(within(tablist).getByRole('tab', { name: 'Nodes' })).toBeDisabled();
    expect(
      within(tablist).getByRole('tab', { name: 'Borders' }),
    ).toBeDisabled();
    expect(
      within(tablist).getByRole('tab', { name: 'Publish' }),
    ).toBeDisabled();
    expect(screen.queryByTestId('studio-canvas-svg')).not.toBeInTheDocument();
    expect(screen.queryByTestId('studio-save-btn')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('studio-library-btn'));
    expect(
      screen.getByTestId('studio-template-world-crop'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('studio-template-aegean'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('studio-template-empty'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('studio-template-blank'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Clone Public Map Pack/i),
    ).not.toBeInTheDocument();
  });

  it('renders the 6-stage Studio shell, selects nodes, generates borders, and navigates stages', async () => {
    const user = userEvent.setup();
    const triggerToast = vi.fn();
    const base = createAegeanStarterDraft('aegean_test');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/studio-geo/')) {
          return new Response(
            JSON.stringify({ type: 'FeatureCollection', features: [] }),
            { status: 200 },
          );
        }
        if (url.endsWith('/studio/maps/aegean_test')) {
          return new Response(
            JSON.stringify({
              manifest: base.manifest,
              nodes: base.nodes,
              geometry: base.geometry,
              style: base.style,
              openings: base.openings,
              meta: base.meta,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ myMaps: [], templates: [] }), {
          status: 200,
        });
      }),
    );
    render(
      <MapStudioPage
        initialMapId="aegean_test"
        authUser={{
          id: 'u_alice',
          user_id: 'u_alice',
          displayName: 'Alice',
          email: null,
        }}
        onOpenAuth={vi.fn()}
        onPlaytestMap={vi.fn(async () => {})}
        onHostWithMap={vi.fn()}
        triggerToast={triggerToast}
      />,
    );

    const studioRoot = screen.getByTestId('map-studio-page');
    await waitFor(() =>
      expect(studioRoot).toHaveAttribute('data-loading', 'false'),
    );
    expect(studioRoot).toBeInTheDocument();
    const svg = screen.getByTestId('studio-canvas-svg');
    expect(svg).toBeInTheDocument();
    expect(
      svg
        .querySelector('[data-studio-prov="MAC"]')
        ?.getAttribute('fill-opacity'),
    ).toBe('1');
    expect(
      svg.querySelector('[data-studio-underlay="ATH"]')?.getAttribute('fill'),
    ).toBe('#ffffff');
    expect(screen.getByTestId('studio-nodes-inspector')).toBeInTheDocument();

    // Generate Edges & Clear Edges in Manual -> Nodes are undoable
    await user.click(screen.getByTestId('studio-clear-edges-btn'));
    expect(
      screen.queryByTestId('studio-clear-edges-btn'),
    ).not.toBeInTheDocument();
    await user.click(screen.getByTestId('studio-generate-edges-btn'));
    expect(screen.getByTestId('studio-clear-edges-btn')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(
      screen.queryByTestId('studio-clear-edges-btn'),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByTestId('studio-clear-edges-btn')).toBeInTheDocument();

    // Switch through Borders, Art, Style, Nations, and Publish stages
    const tablist = screen.getByRole('tablist', { name: 'Map Studio stages' });
    await user.click(within(tablist).getByRole('tab', { name: 'Borders' }));
    expect(screen.getByTestId('studio-borders-inspector')).toBeInTheDocument();
    expect(screen.getByTestId('studio-border-fidelity')).toBeInTheDocument();
    expect(
      screen.queryByTestId('studio-border-style-select'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('studio-generate-borders-btn'),
    ).not.toBeInTheDocument();

    expect(
      within(tablist).queryByRole('tab', { name: 'Art' }),
    ).not.toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'Style' }));
    expect(screen.getByTestId('studio-style-inspector')).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'Nations' }));
    expect(screen.getByTestId('studio-nations-inspector')).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'Publish' }));
    expect(screen.getByTestId('studio-publish-inspector')).toBeInTheDocument();
    expect(screen.getByTestId('studio-validation-ok')).toBeInTheDocument();

    // Borders inspector keeps only fidelity and geometry summary on non-locked maps
    await user.click(within(tablist).getByRole('tab', { name: 'Borders' }));
    expect(
      screen.queryByTestId('studio-border-mode-select'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('studio-terrain-brush-card'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('studio-border-style-select'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('studio-border-fidelity')).toBeInTheDocument();

    // World Map step lives right in the unified workflow tab bar
    await user.click(screen.getByTestId('studio-step-world-crop'));
    expect(screen.getByTestId('studio-step-world-crop')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByTestId('studio-save-btn')).not.toBeInTheDocument();
    await user.click(within(tablist).getByRole('tab', { name: 'Nodes' }));
    expect(screen.getByTestId('studio-save-btn')).toBeInTheDocument();

    // Also reachable from Maps modal ("New from World Map")
    await user.click(screen.getByTestId('studio-library-btn'));
    expect(
      screen.getByTestId('studio-template-world-crop'),
    ).toBeInTheDocument();
    await user.click(screen.getByLabelText('Close map library'));

    // Navigate to Nations stage
    const manualTabs = screen.getByRole('tablist', {
      name: 'Map Studio stages',
    });
    await user.click(within(manualTabs).getByRole('tab', { name: 'Nations' }));

    // Adding a 3-letter nation like USA generates a DATC-safe power ID automatically
    await user.type(screen.getByLabelText('New nation name'), 'USA');
    await user.click(screen.getByRole('button', { name: /Add Nation/i }));
    expect(screen.getByText(/Nation Details: USA_POWER/i)).toBeInTheDocument();

    // Assign a Home SC directly inside Nations stage
    const homeScCard = screen.getByTestId('studio-home-sc-card');
    await user.selectOptions(
      screen.getByTestId('studio-home-sc-select'),
      'ATH',
    );
    await user.click(screen.getByTestId('studio-add-home-sc-btn'));
    expect(within(homeScCard).getByText(/ATH — Attica/i)).toBeInTheDocument();

    // Selecting a province shows live inline errors for reserved DATC IDs & names
    await user.click(within(manualTabs).getByRole('tab', { name: 'Nodes' }));
    fireEvent.pointerDown(screen.getByTestId('studio-node-ATH'), {
      pointerId: 1,
    });
    await user.type(screen.getByLabelText('3-Char ID'), 'THE');
    expect(screen.getByRole('button', { name: 'Rename' })).toBeDisabled();
    expect(screen.getByTestId('studio-prov-inline-errors')).toHaveTextContent(
      /reserved order keyword/i,
    );

    await user.clear(screen.getByLabelText('3-Char ID'));
    await user.clear(screen.getByLabelText('Display Name'));
    await user.type(screen.getByLabelText('Display Name'), 'HOLD');
    expect(screen.getByTestId('studio-prov-inline-errors')).toHaveTextContent(
      /reserved order keyword/i,
    );
  });

  it('keeps Save, Playtest and Publish disabled while the map being returned to loads', async () => {
    const user = userEvent.setup();
    const base = createAegeanStarterDraft();
    let releaseLoad: () => void = () => {};
    const loaded = new Promise<void>((resolve) => {
      releaseLoad = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/studio/maps/my_real_map')) {
          await loaded;
          const detail = {
            manifest: { ...base.manifest, id: 'my_real_map' },
            nodes: base.nodes,
            geometry: base.geometry,
            style: base.style,
            openings: base.openings,
            meta: base.meta,
          };
          return new Response(JSON.stringify(detail), { status: 200 });
        }
        return new Response(JSON.stringify({ myMaps: [], templates: [] }), {
          status: 200,
        });
      }),
    );
    render(
      <MapStudioPage
        authUser={{
          id: 'u_alice',
          user_id: 'u_alice',
          displayName: 'Alice',
          email: null,
        }}
        initialMapId="my_real_map"
        onOpenAuth={vi.fn()}
        onPlaytestMap={vi.fn(async () => {})}
        onHostWithMap={vi.fn()}
        triggerToast={vi.fn()}
      />,
    );
    const studioRoot = screen.getByTestId('map-studio-page');
    expect(studioRoot).toHaveAttribute('data-loading', 'true');
    const tablist = screen.getByRole('tablist', { name: 'Map Studio stages' });
    await user.click(within(tablist).getByRole('tab', { name: 'Publish' }));
    expect(screen.getByTestId('studio-save-btn')).toBeDisabled();
    expect(screen.getByTestId('studio-toolbar-playtest-btn')).toBeDisabled();
    expect(screen.getByTestId('studio-publish-btn')).toBeDisabled();

    releaseLoad();
    await waitFor(() =>
      expect(studioRoot).toHaveAttribute('data-map-id', 'my_real_map'),
    );
    expect(studioRoot).toHaveAttribute('data-loading', 'false');
    expect(screen.getByTestId('studio-publish-btn')).toBeEnabled();
    expect(screen.getByTestId('studio-save-btn')).toBeEnabled();
  });

  it('redirects invalid Playtest clicks on an empty map to Publish with a toast', async () => {
    const user = userEvent.setup();
    const triggerToast = vi.fn();
    const empty = createEmptyScratchDraft('empty_test');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/studio/maps/empty_test')) {
          return new Response(
            JSON.stringify({
              manifest: empty.manifest,
              nodes: empty.nodes,
              geometry: empty.geometry,
              style: empty.style,
              openings: empty.openings,
              meta: empty.meta,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ myMaps: [], templates: [] }), {
          status: 200,
        });
      }),
    );
    render(
      <MapStudioPage
        initialMapId="empty_test"
        authUser={{
          id: 'u_alice',
          user_id: 'u_alice',
          displayName: 'Alice',
          email: null,
        }}
        onOpenAuth={vi.fn()}
        onPlaytestMap={vi.fn(async () => {})}
        onHostWithMap={vi.fn()}
        triggerToast={triggerToast}
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('map-studio-page')).toHaveAttribute(
        'data-loading',
        'false',
      ),
    );
    expect(
      screen.getByTestId('studio-nodes-global-errors'),
    ).toBeInTheDocument();

    // Toolbar Playtest stays clickable and explains why the empty draft cannot playtest
    await user.click(screen.getByTestId('studio-toolbar-playtest-btn'));
    expect(screen.getByTestId('studio-publish-inspector')).toBeInTheDocument();
    expect(triggerToast).toHaveBeenCalled();
  });
});
