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
import { makeAegeanDraft } from '../../test/studioDraftFixtures';
import { createEmptyScratchDraft } from '../../utils/studio/emptyTemplate';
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

  it('opens on the Studio Hub when no initialMapId is given, then enters World Crop on New Map', async () => {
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

    expect(screen.getByTestId('studio-hub-panel')).toBeInTheDocument();
    await user.click(screen.getByTestId('studio-hub-new-map-btn'));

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
    const base = makeAegeanDraft('aegean_test');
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

    // The new nation's ID is made from its name
    await user.type(screen.getByLabelText('New nation name'), 'USA');
    await user.click(screen.getByRole('button', { name: /Add Nation/i }));
    expect(screen.getByText('Nation Details: USA')).toBeInTheDocument();

    // Assign a Home SC directly inside Nations stage
    const homeScCard = screen.getByTestId('studio-home-sc-card');
    await user.selectOptions(
      screen.getByTestId('studio-home-sc-select'),
      'ATH',
    );
    await user.click(screen.getByTestId('studio-add-home-sc-btn'));
    expect(within(homeScCard).getByText(/ATH — Attica/i)).toBeInTheDocument();

    // Selecting a province shows live inline errors, such as a name another one has
    await user.click(within(manualTabs).getByRole('tab', { name: 'Nodes' }));
    fireEvent.pointerDown(screen.getByTestId('studio-node-ATH'), {
      pointerId: 1,
    });
    await user.type(screen.getByLabelText('3-Char ID'), 'THE');
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    expect(screen.getByText('Province: THE')).toBeInTheDocument();
    expect(
      screen.queryByTestId('studio-prov-inline-errors'),
    ).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('Display Name'));
    await user.type(screen.getByLabelText('Display Name'), 'Hold');
    expect(
      screen.queryByTestId('studio-prov-inline-errors'),
    ).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('Display Name'));
    await user.type(screen.getByLabelText('Display Name'), 'Macedon');
    expect(screen.getByTestId('studio-prov-inline-errors')).toHaveTextContent(
      "shares display name 'Macedon' with 'MAC'",
    );
  });

  it('keeps Save, Playtest and Publish disabled while the map being returned to loads', async () => {
    const user = userEvent.setup();
    const base = makeAegeanDraft();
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

  it('asks before a library action discards unsaved changes', async () => {
    const user = userEvent.setup();
    const base = makeAegeanDraft();
    const summary = (id: string, name: string) => ({
      id,
      name,
      powerCount: 3,
      provinceCount: 14,
      scCount: 7,
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const body = String(input).endsWith('/studio/maps')
        ? {
            myMaps: [summary('mine', 'My Map')],
            templates: [],
          }
        : { ...base, manifest: { ...base.manifest, id: 'mine' } };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <MapStudioPage
        authUser={null}
        onOpenAuth={vi.fn()}
        onPlaytestMap={vi.fn(async () => {})}
        onHostWithMap={vi.fn()}
        triggerToast={vi.fn()}
      />,
    );
    const root = screen.getByTestId('map-studio-page');
    const library = () => screen.queryByTestId('studio-library-modal');
    const openLibrary = () =>
      user.click(screen.getByTestId('studio-library-btn'));

    // Enter World Crop from the Hub so the Studio toolbar & library modal are available.
    await user.click(screen.getByTestId('studio-hub-new-map-btn'));

    // Nothing edited yet: opens at once.
    await openLibrary();
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() => expect(root).toHaveAttribute('data-map-id', 'mine'));
    await user.click(screen.getByTestId('studio-clear-edges-btn'));
    const loads = () =>
      fetchMock.mock.calls.filter(([url]) =>
        String(url).includes('/studio/maps/'),
      ).length;
    expect(loads()).toBe(1);

    await openLibrary();
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    const ask = screen.getByRole('alertdialog');
    await user.click(within(ask).getAllByRole('button', { name: 'Cancel' })[1]);
    expect(library()).toBeInTheDocument();

    // Escape closes only the confirmation.
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(library()).toBeInTheDocument();
    expect(loads()).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByTestId('btn-confirm-modal-confirm'));
    expect(library()).not.toBeInTheDocument();
    await waitFor(() => expect(loads()).toBe(2));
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

  it('disables Save, Delete, and Publish when canPublish is false, and playtests unsaved drafts ephemerally', async () => {
    const base = makeAegeanDraft('aegean_gated');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/studio/maps/aegean_gated')) {
          return new Response(
            JSON.stringify({
              manifest: base.manifest,
              nodes: base.nodes,
              geometry: base.geometry,
              style: base.style,
              openings: base.openings,
              meta: { ...base.meta, isPublic: false },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ myMaps: [], templates: [] }), {
          status: 200,
        });
      }),
    );
    const user = userEvent.setup();
    const onPlaytestDraft = vi.fn(async () => {});
    const onPlaytestMap = vi.fn(async () => {});
    render(
      <MapStudioPage
        initialMapId="aegean_gated"
        canPublish={false}
        authUser={null}
        onOpenAuth={vi.fn()}
        onPlaytestMap={onPlaytestMap}
        onPlaytestDraft={onPlaytestDraft}
        onHostWithMap={vi.fn()}
        triggerToast={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('map-studio-page')).toHaveAttribute(
        'data-loading',
        'false',
      ),
    );
    expect(screen.getByTestId('studio-save-btn')).toBeDisabled();
    await user.click(
      within(
        screen.getByRole('tablist', { name: 'Map Studio stages' }),
      ).getByRole('tab', { name: 'Publish' }),
    );
    expect(screen.getByTestId('studio-publish-btn')).toBeDisabled();
    expect(screen.getByTestId('studio-delete-btn')).toBeDisabled();
    expect(screen.getByTestId('studio-publish-gated-hint')).toBeInTheDocument();

    await user.click(screen.getByTestId('studio-playtest-btn'));
    expect(onPlaytestDraft).toHaveBeenCalledTimes(1);
    expect(onPlaytestMap).not.toHaveBeenCalled();
  });
});
