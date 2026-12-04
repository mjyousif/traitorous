// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

    // Per-stage import card works (test pasting Nations JSON)
    await user.click(within(tablist).getByRole('tab', { name: 'Nations' }));
    expect(
      screen.getByTestId('studio-import-card-nations'),
    ).toBeInTheDocument();
    await user.click(screen.getByTestId('studio-toggle-paste-nations'));
    await user.type(
      screen.getByTestId('studio-paste-textarea-nations'),
      '{"name":"Imported AI Theater"}'.replace(/\{/g, '{{'),
    );
    await user.click(screen.getByTestId('studio-import-paste-nations'));
    expect(screen.getByText('Imported AI Theater')).toBeInTheDocument();

    // Adding a 3-letter nation like USA generates a DATC-safe power ID automatically
    await user.type(screen.getByLabelText('New nation name'), 'USA');
    await user.click(screen.getByRole('button', { name: /Add Nation/i }));
    expect(screen.getByText(/Nation Details: USA_POWER/i)).toBeInTheDocument();

    // Selecting a province shows live inline errors for reserved DATC IDs & names
    await user.click(within(tablist).getByRole('tab', { name: 'Nodes' }));
    fireEvent.pointerDown(screen.getByTestId('studio-node-ATH'), {
      pointerId: 1,
    });
    await user.type(screen.getByLabelText('3-Char ID'), 'THE');
    expect(screen.getByRole('button', { name: 'Rename' })).toBeDisabled();
    expect(screen.getByTestId('studio-prov-inline-errors')).toHaveTextContent(
      /reserved Diplomacy keyword/i,
    );

    await user.clear(screen.getByLabelText('3-Char ID'));
    await user.clear(screen.getByLabelText('Display Name'));
    await user.type(screen.getByLabelText('Display Name'), 'HOLD');
    expect(screen.getByTestId('studio-prov-inline-errors')).toHaveTextContent(
      /reserved Diplomacy keyword/i,
    );
  });
});
