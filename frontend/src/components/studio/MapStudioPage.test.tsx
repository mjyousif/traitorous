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
import { createAegeanStarterDraft } from '../../utils/studio/studioTemplates';
import { MapStudioPage } from './MapStudioPage';

describe('MapStudioPage', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ myMaps: [], templates: [] }), {
            status: 200,
          }),
      ),
    );
  });

  it('renders the 6-stage Studio shell, selects nodes, generates borders, and navigates stages', async () => {
    const user = userEvent.setup();
    const triggerToast = vi.fn();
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
        triggerToast={triggerToast}
      />,
    );

    expect(screen.getByTestId('map-studio-page')).toBeInTheDocument();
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

    // Switch through Borders, Art, Style, Nations, and Publish stages
    const tablist = screen.getByRole('tablist', { name: 'Map Studio stages' });
    await user.click(within(tablist).getByRole('tab', { name: 'Borders' }));
    expect(screen.getByTestId('studio-borders-inspector')).toBeInTheDocument();
    await user.click(screen.getByTestId('studio-generate-borders-btn'));
    expect(triggerToast).toHaveBeenCalled();

    await user.click(within(tablist).getByRole('tab', { name: 'Art' }));
    expect(screen.getByTestId('studio-art-inspector')).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'Style' }));
    expect(screen.getByTestId('studio-style-inspector')).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'Nations' }));
    expect(screen.getByTestId('studio-nations-inspector')).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'Publish' }));
    expect(screen.getByTestId('studio-publish-inspector')).toBeInTheDocument();
    expect(screen.getByTestId('studio-validation-ok')).toBeInTheDocument();

    // Borders workflow selector switches to Mode B and exposes Terrain Brush
    await user.click(within(tablist).getByRole('tab', { name: 'Borders' }));
    await user.selectOptions(
      screen.getByTestId('studio-border-mode-select'),
      'mask-auto-graph',
    );
    expect(screen.getByTestId('studio-terrain-brush-card')).toBeInTheDocument();
    await user.click(screen.getByTestId('studio-brush-land'));
    expect(
      screen.getByTestId('studio-canvas-svg').getAttribute('data-tool'),
    ).toBe('brush');
    await user.click(screen.getByTestId('studio-generate-borders-btn'));

    // Switch top-level workspace to File / AI for blueprint import & parameterized prompts
    const wsTabs = screen.getByRole('tablist', {
      name: 'Studio workspace mode',
    });
    await user.click(within(wsTabs).getByRole('tab', { name: 'File / AI' }));
    expect(screen.getByTestId('studio-ai-file-inspector')).toBeInTheDocument();
    expect(screen.getByTestId('studio-ai-feedback-card')).toBeInTheDocument();
    await user.click(screen.getByTestId('studio-ai-copy-brief-btn'));
    expect(triggerToast).toHaveBeenCalled();

    // Select Nations stage in File / AI import card and paste JSON
    await user.selectOptions(
      screen.getByTestId('studio-ai-import-stage-select'),
      'nations',
    );
    expect(
      screen.getByTestId('studio-import-card-nations'),
    ).toBeInTheDocument();
    await user.click(screen.getByTestId('studio-toggle-paste-nations'));
    await user.type(
      screen.getByTestId('studio-paste-textarea-nations'),
      '{"name":"Imported AI Theater"}'.replace(/\{/g, '{{'),
    );
    await user.click(screen.getByTestId('studio-import-paste-nations'));

    // Return to Manual workspace -> Nations & Nodes checks
    await user.click(within(wsTabs).getByRole('tab', { name: 'Manual' }));
    const manualTabs = screen.getByRole('tablist', {
      name: 'Map Studio stages',
    });
    await user.click(within(manualTabs).getByRole('tab', { name: 'Nations' }));
    expect(screen.getByText('Imported AI Theater')).toBeInTheDocument();

    // Adding a 3-letter nation like USA generates a DATC-safe power ID automatically
    await user.type(screen.getByLabelText('New nation name'), 'USA');
    await user.click(screen.getByRole('button', { name: /Add Nation/i }));
    expect(screen.getByText(/Nation Details: USA_POWER/i)).toBeInTheDocument();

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

  it('asks before a library action discards unsaved changes', async () => {
    const user = userEvent.setup();
    const base = createAegeanStarterDraft();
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
            templates: [summary('public', 'Public Map')],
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
    const startingId = root.getAttribute('data-map-id');

    // Nothing edited yet: acts at once.
    await openLibrary();
    await user.click(screen.getByTestId('studio-template-blank'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(library()).not.toBeInTheDocument();
    const blankId = root.getAttribute('data-map-id');
    expect(blankId).not.toBe(startingId);

    // The new starter is unsaved, so all four actions ask, and Cancel keeps everything.
    await openLibrary();
    await screen.findByText('My Map');
    for (const name of [
      'Use Aegean Starter',
      'Use Blank Starter',
      'Open Draft',
      'Clone as New Draft',
    ]) {
      await user.click(screen.getByRole('button', { name }));
      const ask = screen.getByRole('alertdialog');
      await user.click(
        within(ask).getAllByRole('button', { name: 'Cancel' })[1],
      );
      expect(library()).toBeInTheDocument();
      expect(root).toHaveAttribute('data-map-id', blankId);
    }

    // Escape closes only the confirmation.
    await user.click(screen.getByRole('button', { name: 'Open Draft' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(library()).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).includes('/studio/maps/'),
      ),
    ).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Open Draft' }));
    await user.click(screen.getByTestId('btn-confirm-modal-confirm'));
    expect(library()).not.toBeInTheDocument();
    await waitFor(() => expect(root).toHaveAttribute('data-map-id', 'mine'));
  });
});
