// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_DISPLAY_PREFS } from '../../utils/displayPrefs';
import { DisplaySettingsPage } from './DisplaySettingsPage';

describe('DisplaySettingsPage', () => {
  it('renders three panes (sidebar, options, live preview) and switches categories', async () => {
    const onChange = vi.fn();
    render(
      <DisplaySettingsPage prefs={DEFAULT_DISPLAY_PREFS} onChange={onChange} />,
    );

    expect(screen.getByTestId('display-settings-page')).toBeInTheDocument();
    expect(screen.getByTestId('display-settings-preview')).toBeInTheDocument();
    expect(screen.getByTestId('display-category-interface')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      within(screen.getByRole('tabpanel')).getByText('Spacing'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('tabpanel')).getByText('Map'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('tabpanel')).getByText('Standings'),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    expect(onChange).toHaveBeenCalledWith({ uiSpacing: 'compact' });

    await userEvent.click(screen.getByTestId('display-category-board'));
    expect(screen.getByTestId('display-category-board')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('Army and fleet marks')).toBeInTheDocument();
    expect(
      within(screen.getByRole('tabpanel')).queryByText('Map'),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('display-settings-preview')).getByTestId(
        'piece-preview-card',
      ),
    ).toBeInTheDocument();
  });

  it('shows visual interface preview with zoom controls, units, and standings', () => {
    const { rerender } = render(
      <DisplaySettingsPage
        prefs={{
          ...DEFAULT_DISPLAY_PREFS,
          uiSpacing: 'compact',
          cameraPosition: 'bottom-right',
          standingsSort: 'score',
        }}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId('interface-preview')).toHaveAttribute(
      'data-spacing',
      'compact',
    );
    expect(screen.getByTestId('preview-zoom-controls')).toHaveAttribute(
      'data-corner',
      'bottom-right',
    );
    const standings = screen.getByTestId('preview-standings');
    expect(
      within(standings).getAllByTestId('power-standing-card')[0],
    ).toHaveAttribute('data-power', 'GERMANY');

    rerender(
      <DisplaySettingsPage
        prefs={{
          ...DEFAULT_DISPLAY_PREFS,
          cameraPosition: 'hidden',
          standingsSort: 'default',
        }}
        onChange={vi.fn()}
      />,
    );
    expect(
      screen.queryByTestId('preview-zoom-controls'),
    ).not.toBeInTheDocument();
    expect(
      within(standings).getAllByTestId('power-standing-card')[0],
    ).toHaveAttribute('data-power', 'FRANCE');
  });

  it('shows a return button in the header when opened from a game or sandbox', async () => {
    const onReturn = vi.fn();
    render(
      <DisplaySettingsPage
        prefs={DEFAULT_DISPLAY_PREFS}
        onChange={vi.fn()}
        returnLabel="Return to Sandbox"
        onReturn={onReturn}
      />,
    );

    expect(
      screen.queryByText(
        'Saved in this browser. Other devices keep their own settings.',
      ),
    ).not.toBeInTheDocument();

    const returnBtn = screen.getByRole('button', { name: 'Return to Sandbox' });
    await userEvent.click(returnBtn);
    expect(onReturn).toHaveBeenCalledTimes(1);
  });
});
