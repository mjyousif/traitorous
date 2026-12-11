// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_DISPLAY_PREFS } from '../../utils/displayPrefs';
import {
  DisplaySettingsModal,
  type DisplaySettingsModalProps,
} from './DisplaySettingsModal';

function renderModal(overrides: Partial<DisplaySettingsModalProps> = {}) {
  const props: DisplaySettingsModalProps = {
    isOpen: true,
    prefs: DEFAULT_DISPLAY_PREFS,
    saveState: 'device',
    onChange: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  const view = render(<DisplaySettingsModal {...props} />);
  return { ...view, props };
}

describe('DisplaySettingsModal', () => {
  it('renders nothing when closed', () => {
    renderModal({ isOpen: false });
    expect(
      screen.queryByTestId('display-settings-modal'),
    ).not.toBeInTheDocument();
  });

  it('defaults to Interface category and switches to Board Appearance', async () => {
    renderModal({ saveState: 'account' });

    expect(
      screen.getByRole('dialog', { name: 'Display Settings' }),
    ).toBeInTheDocument();
    const interfaceTab = screen.getByRole('tab', { name: 'Interface' });
    const boardTab = screen.getByRole('tab', { name: 'Board Appearance' });
    expect(interfaceTab).toHaveAttribute('aria-selected', 'true');
    expect(boardTab).toHaveAttribute('aria-selected', 'false');

    expect(screen.getByText('Spacing')).toBeInTheDocument();
    expect(screen.getByText('Zoom controls')).toBeInTheDocument();
    expect(screen.getByText('Standings order')).toBeInTheDocument();
    expect(screen.queryByText('Sound effects')).not.toBeInTheDocument();
    expect(screen.queryByText('Piece style')).not.toBeInTheDocument();

    await userEvent.click(boardTab);
    expect(boardTab).toHaveAttribute('aria-selected', 'true');
    expect(interfaceTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('Piece style')).toBeInTheDocument();
    expect(screen.getByText('Army and fleet marks')).toBeInTheDocument();
    expect(screen.getByText('Territory names')).toBeInTheDocument();
    expect(screen.queryByText('Spacing')).not.toBeInTheDocument();

    // Selected dropdown values match defaults after switching tabs.
    expect(screen.getByTestId('display-piece-style-select')).toHaveTextContent(
      'Piece',
    );
    expect(screen.getByTestId('display-unit-mark-select')).toHaveTextContent(
      'Swords and ship',
    );

    await userEvent.click(interfaceTab);
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Compact' })).not.toBeChecked();

    expect(screen.getByRole('status')).toHaveTextContent(
      'Saved to your account.',
    );
  });

  it('updates Interface preferences (spacing order, zoom dropdown + toggle, sound)', async () => {
    const { props, rerender } = renderModal();

    const normalRadio = screen.getByRole('radio', { name: 'Normal' });
    const compactRadio = screen.getByRole('radio', { name: 'Compact' });
    expect(
      normalRadio.compareDocumentPosition(compactRadio) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(normalRadio).toBeChecked();
    expect(compactRadio).not.toBeChecked();

    await userEvent.click(compactRadio);
    expect(props.onChange).toHaveBeenCalledWith({ uiSpacing: 'compact' });

    const showZoomCheckbox = screen.getByRole('checkbox', {
      name: 'Show zoom controls',
    });
    expect(showZoomCheckbox).toBeChecked();
    await userEvent.click(screen.getByTestId('display-camera-position-select'));
    await userEvent.click(
      screen.getByTestId('display-camera-position-bottom-right'),
    );
    expect(props.onChange).toHaveBeenCalledWith({
      cameraPosition: 'bottom-right',
    });

    await userEvent.click(showZoomCheckbox);
    expect(props.onChange).toHaveBeenCalledWith({ cameraPosition: 'hidden' });

    rerender(
      <DisplaySettingsModal
        {...props}
        prefs={{ ...DEFAULT_DISPLAY_PREFS, cameraPosition: 'hidden' }}
      />,
    );
    expect(
      screen.queryByTestId('display-camera-position-select'),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Show zoom controls' }),
    );
    expect(props.onChange).toHaveBeenCalledWith({
      cameraPosition: 'top-left',
    });

    await userEvent.click(screen.getByRole('radio', { name: /canonical/i }));
    expect(props.onChange).toHaveBeenCalledWith({ standingsSort: 'default' });
    // The theme draws the map too, so it sits under Board Appearance
    expect(screen.queryByTestId('display-theme-1901')).not.toBeInTheDocument();

    // Sounds live on their own Notifications tab
    await userEvent.click(screen.getByRole('tab', { name: 'Notifications' }));
    await userEvent.click(
      screen.getByRole('checkbox', { name: /Sound effects/i }),
    );
    expect(props.onChange).toHaveBeenCalledWith({ soundNotifications: false });

    await userEvent.click(
      screen.getByRole('checkbox', { name: /Anonymous message/i }),
    );
    expect(props.onChange).toHaveBeenCalledWith({
      soundEvents: { ...DEFAULT_DISPLAY_PREFS.soundEvents, anon: false },
    });

    expect(screen.getByRole('radio', { name: /^Always/ })).toBeChecked();
    await userEvent.click(
      screen.getByRole('radio', { name: /^Only in a background tab/ }),
    );
    expect(props.onChange).toHaveBeenCalledWith({ soundWhen: 'background' });
  });

  it('disables the per-event sound switches while sound is off (#552)', async () => {
    renderModal({
      prefs: { ...DEFAULT_DISPLAY_PREFS, soundNotifications: false },
    });
    await userEvent.click(screen.getByRole('tab', { name: 'Notifications' }));
    expect(
      screen.getByRole('checkbox', { name: /Private message/i }),
    ).toBeDisabled();
    expect(screen.getByRole('radio', { name: /^Always/ })).toBeDisabled();
    expect(
      screen.getByRole('checkbox', { name: /Sound effects/i }),
    ).toBeEnabled();
  });

  it('hides the order buttons choice unless Compact spacing is selected (#530)', () => {
    renderModal();
    expect(
      screen.queryByRole('radiogroup', { name: 'Compact order buttons' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('radio', { name: /^Letters/ }),
    ).not.toBeInTheDocument();
  });

  it('switches the compact order buttons between symbols and letters under Compact spacing (#514)', async () => {
    const { props } = renderModal({
      prefs: { ...DEFAULT_DISPLAY_PREFS, uiSpacing: 'compact' },
    });
    const group = screen.getByRole('radiogroup', {
      name: 'Compact order buttons',
    });
    const symbols = within(group).getByRole('radio', { name: /^Symbols/ });
    const letters = within(group).getByRole('radio', { name: /^Letters/ });
    expect(symbols).toBeChecked();
    expect(letters).not.toBeChecked();
    await userEvent.click(letters);
    expect(props.onChange).toHaveBeenCalledWith({ orderButtons: 'letters' });
  });

  it('updates Board Appearance preferences (theme, piece style dropdown, unit marks dropdown, territory names)', async () => {
    const { props } = renderModal();

    await userEvent.click(
      screen.getByRole('tab', { name: 'Board Appearance' }),
    );

    await userEvent.click(screen.getByTestId('display-theme-1901'));
    expect(props.onChange).toHaveBeenCalledWith({ theme: '1901' });

    await userEvent.click(screen.getByTestId('display-piece-style-select'));
    await userEvent.click(screen.getByTestId('display-piece-style-seated'));
    expect(props.onChange).toHaveBeenCalledWith({ pieceStyle: 'seated' });

    await userEvent.click(screen.getByTestId('display-unit-mark-select'));
    await userEvent.click(screen.getByTestId('display-unit-mark-letters'));
    expect(props.onChange).toHaveBeenCalledWith({ unitMark: 'letters' });

    await userEvent.click(
      screen.getByRole('radio', { name: /Abbreviations/i }),
    );
    expect(props.onChange).toHaveBeenCalledWith({
      territoryNames: 'abbreviated',
    });
  });

  it('previews the piece style and marks under the pointer or keyboard before they are chosen', async () => {
    const { props } = renderModal();
    await userEvent.click(
      screen.getByRole('tab', { name: 'Board Appearance' }),
    );
    const board = () =>
      within(screen.getByTestId('piece-preview-card')).getByRole('img');
    expect(board()).toHaveAttribute('data-piece-style', 'compact');

    await userEvent.click(screen.getByTestId('display-piece-style-select'));
    await userEvent.hover(screen.getByTestId('display-piece-style-seated'));
    expect(board()).toHaveAttribute('data-piece-style', 'seated');
    expect(screen.getByTestId('piece-preview-card')).toHaveTextContent(
      'Star seat',
    );

    // Leaving the list, or closing it without choosing, goes back to the saved style.
    await userEvent.unhover(screen.getByRole('listbox'));
    expect(board()).toHaveAttribute('data-piece-style', 'compact');
    await userEvent.click(screen.getByTestId('display-piece-style-select'));

    // From the keyboard: opening lands on the saved style, the arrows move the preview.
    screen.getByTestId('display-piece-style-select').focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(board()).toHaveAttribute('data-piece-style', 'compact');
    await userEvent.keyboard('{ArrowDown}');
    expect(board()).toHaveAttribute('data-piece-style', 'seated');
    expect(props.onChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('display-piece-style-select'));
    expect(board()).toHaveAttribute('data-piece-style', 'compact');

    await userEvent.click(screen.getByTestId('display-unit-mark-select'));
    await userEvent.hover(screen.getByTestId('display-unit-mark-vehicles'));
    expect(board()).toHaveAttribute('data-unit-mark', 'vehicles');
  });

  it('previews the theme pieces in place of the piece style and marks', async () => {
    renderModal({ prefs: { ...DEFAULT_DISPLAY_PREFS, theme: '1901' } });
    await userEvent.click(
      screen.getByRole('tab', { name: 'Board Appearance' }),
    );
    const card = screen.getByTestId('piece-preview-card');
    expect(within(card).getByRole('img')).toHaveAttribute(
      'data-piece-style',
      'kriegsspiel',
    );
    // The Pieces note names the theme's pieces; the card does not repeat it.
    expect(
      within(card).getByRole('img', { name: 'Kriegsspiel blocks preview' }),
    ).toBeInTheDocument();
    expect(card).not.toHaveTextContent('Kriegsspiel blocks');
    expect(screen.getByTestId('display-theme-pieces')).toHaveTextContent(
      'Kriegsspiel blocks',
    );
    expect(
      screen.queryByTestId('display-piece-style-select'),
    ).not.toBeInTheDocument();
  });

  it("lets the player put their own marks on the theme's pieces", async () => {
    const { props } = renderModal({
      prefs: { ...DEFAULT_DISPLAY_PREFS, theme: '1901', unitMark: 'vehicles' },
    });
    await userEvent.click(
      screen.getByRole('tab', { name: 'Board Appearance' }),
    );
    const board = () =>
      within(screen.getByTestId('piece-preview-card')).getByRole('img');
    // The theme's own marks until the player picks others; the Default theme's pick stays apart.
    expect(board()).toHaveAttribute('data-unit-mark', 'kriegsspiel');
    const select = screen.getByTestId('display-theme-unit-mark-select');
    expect(select).toHaveTextContent('Field gun and dreadnought');

    await userEvent.click(select);
    await userEvent.hover(
      screen.getByTestId('display-theme-unit-mark-letters'),
    );
    expect(board()).toHaveAttribute('data-unit-mark', 'letters');
    expect(board()).toHaveAttribute('data-piece-style', 'kriegsspiel');
    expect(props.onChange).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByTestId('display-theme-unit-mark-letters'),
    );
    expect(props.onChange).toHaveBeenCalledWith({ themeUnitMark: 'letters' });
  });

  it('closes via Done button, close button, backdrop click, and Escape', async () => {
    const { props } = renderModal();

    await userEvent.click(screen.getByTestId('display-settings-done'));
    await userEvent.click(screen.getByTestId('display-settings-close'));
    await userEvent.click(screen.getByTestId('display-settings-backdrop'));
    await userEvent.keyboard('{Escape}');

    expect(props.onClose).toHaveBeenCalledTimes(4);
  });
});
