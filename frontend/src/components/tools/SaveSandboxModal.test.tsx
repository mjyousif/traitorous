// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setCachedMapPack } from '../../map/mapPackLoader';
import { getMapLook } from '../../map/mapPackStore';
import { loadMapPackFromDisk } from '../../test/loadMapPackFromDisk';
import { SaveSandboxPage } from './SaveSandboxPage';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SaveSandboxPage', () => {
  it('does not render when isOpen is false', () => {
    render(
      <SaveSandboxPage
        isOpen={false}
        defaultName="French Opening Study"
        saving={false}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('save-sandbox-modal')).not.toBeInTheDocument();
  });

  it('renders with default name pre-filled and handles saving a custom name', async () => {
    const user = userEvent.setup();
    const handleSave = vi.fn();
    const handleCancel = vi.fn();

    render(
      <SaveSandboxPage
        isOpen={true}
        defaultName="Initial Sandbox Study"
        saving={false}
        onSave={handleSave}
        onCancel={handleCancel}
      />,
    );

    const input = screen.getByTestId('input-sandbox-name') as HTMLInputElement;
    expect(input.value).toBe('Initial Sandbox Study');

    await user.clear(input);
    await user.type(input, 'My Awesome Tactical Maneuver');
    await user.click(screen.getByTestId('btn-confirm-save-sandbox'));

    expect(handleSave).toHaveBeenCalledTimes(1);
    expect(handleSave).toHaveBeenCalledWith('My Awesome Tactical Maneuver');
    expect(handleCancel).not.toHaveBeenCalled();
  });

  it('calls onCancel when clicking Cancel or pressing Escape', async () => {
    const user = userEvent.setup();
    const handleCancel = vi.fn();

    const { rerender } = render(
      <SaveSandboxPage
        isOpen={true}
        defaultName="Study"
        saving={false}
        onSave={vi.fn()}
        onCancel={handleCancel}
      />,
    );

    await user.click(screen.getByTestId('btn-cancel-save-sandbox'));
    expect(handleCancel).toHaveBeenCalledTimes(1);

    await user.keyboard('{Escape}');
    expect(handleCancel).toHaveBeenCalledTimes(2);

    // When saving is in progress, escape is ignored
    rerender(
      <SaveSandboxPage
        isOpen={true}
        defaultName="Study"
        saving={true}
        onSave={vi.fn()}
        onCancel={handleCancel}
      />,
    );
    await user.keyboard('{Escape}');
    expect(handleCancel).toHaveBeenCalledTimes(2);
    const saveBtn = screen.getByTestId('btn-confirm-save-sandbox');
    expect(saveBtn).toBeDisabled();
    expect(saveBtn).toHaveTextContent('Saving...');
    expect(saveBtn.querySelector('[data-spinner="true"]')).toBeInTheDocument();
  });

  it('shows Include hypothetical moves checkbox when hasHypotheticalMoves is true and forwards selection', async () => {
    const user = userEvent.setup();
    const handleSave = vi.fn();
    render(
      <SaveSandboxPage
        isOpen={true}
        defaultName="Study"
        saving={false}
        hasHypotheticalMoves={true}
        onSave={handleSave}
        onCancel={vi.fn()}
      />,
    );

    const checkbox = screen.getByTestId(
      'checkbox-include-hypothetical',
    ) as HTMLInputElement;
    expect(checkbox).toBeChecked();

    await user.click(checkbox);
    expect(checkbox).not.toBeChecked();

    await user.click(screen.getByTestId('btn-confirm-save-sandbox'));
    expect(handleSave).toHaveBeenCalledWith('Study', false);
  });

  it('keeps what the player entered when the turn changes the default name', async () => {
    const user = userEvent.setup();
    const page = (isOpen: boolean, defaultName: string) => (
      <SaveSandboxPage
        isOpen={isOpen}
        defaultName={defaultName}
        saving={false}
        hasHypotheticalMoves={true}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    const { rerender } = render(page(true, "Ada's Spring 1903 Study"));
    const input = () => screen.getByTestId('input-sandbox-name');
    const checkbox = () => screen.getByTestId('checkbox-include-hypothetical');

    await user.clear(input());
    await user.type(input(), 'Western Triple');
    await user.click(checkbox());

    rerender(page(true, "Ada's Fall 1903 Study"));
    expect(input()).toHaveValue('Western Triple');
    expect(checkbox()).not.toBeChecked();

    // Opening it again starts from the current default
    rerender(page(false, "Ada's Fall 1903 Study"));
    rerender(page(true, "Ada's Fall 1903 Study"));
    expect(input()).toHaveValue("Ada's Fall 1903 Study");
    expect(checkbox()).toBeChecked();
  });

  it('names the countries of the map picked for a new sandbox, not the open one', async () => {
    const user = userEvent.setup();
    const greece = loadMapPackFromDisk('ancient_greece');
    setCachedMapPack(greece, getMapLook());
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json([
          loadMapPackFromDisk('europe_1901').manifest,
          greece.manifest,
        ]),
      ),
    );
    render(
      <SaveSandboxPage
        isOpen={true}
        defaultName="Study"
        saving={false}
        isNewSandbox={true}
        mapStudioEnabled={true}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    await user.click(await screen.findByTestId('sandbox-map-select'));
    await user.click(
      screen.getByRole('option', {
        name: `${greece.manifest.name} (${greece.manifest.startSeason} ${greece.manifest.startYear})`,
      }),
    );

    for (const power of greece.allPowers) {
      const row = screen
        .getByTestId(`sandbox-power-${power.toLowerCase()}`)
        .closest('label') as HTMLElement;
      const meta = greece.powerMeta[power];
      expect(within(row).getByText(meta.shortName)).toBeInTheDocument();
      expect(
        within(row).getByRole('img', { name: `Flag of ${meta.name}` }),
      ).toBeInTheDocument();
    }
  });
});
