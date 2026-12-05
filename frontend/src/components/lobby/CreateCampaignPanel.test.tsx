// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  CreateCampaignPanel,
  type CreateCampaignPanelProps,
} from './CreateCampaignPanel';
import { ME } from './lobby.testkit';

function setup(over: Partial<CreateCampaignPanelProps> = {}) {
  const props: CreateCampaignPanelProps = {
    user: ME,
    newGameName: '',
    setNewGameName: vi.fn(),
    isPrivate: false,
    setIsPrivate: vi.fn(),
    passcode: '',
    setPasscode: vi.fn(),
    selectedCreatePower: 'FRANCE',
    setSelectedCreatePower: vi.fn(),
    createError: null,
    creating: false,
    handleCreateMatch: vi.fn((e) => e.preventDefault()),
    ...over,
  };
  const view = render(<CreateCampaignPanel {...props} />);
  return { props, view, user: userEvent.setup() };
}

describe('CreateCampaignPanel', () => {
  it('is only the Host card, with no Join card beside it', () => {
    const { view } = setup();
    expect(view.container.children).toHaveLength(1);
    expect(view.container.firstElementChild).toHaveAttribute(
      'data-testid',
      'create-campaign-card',
    );
    expect(screen.queryByText('Join Private Campaign')).not.toBeInTheDocument();
  });

  it('reports the name, and public or private', async () => {
    const { props, user } = setup({ isPrivate: true, passcode: 'abc' });
    fireEvent.change(screen.getByLabelText('Campaign Name'), {
      target: { value: 'Vienna' },
    });
    expect(props.setNewGameName).toHaveBeenCalledWith('Vienna');
    await user.click(screen.getByRole('button', { name: /Public Lobby/ }));
    expect(props.setIsPrivate).toHaveBeenCalledWith(false);
    expect(props.setPasscode).toHaveBeenCalledWith('');
    await user.click(
      screen.getByRole('button', { name: /Private \(Passcode\)/ }),
    );
    expect(props.setIsPrivate).toHaveBeenLastCalledWith(true);
    expect(props.setPasscode).toHaveBeenCalledTimes(1);
  });

  it('asks for a passcode only when private', () => {
    const pub = setup();
    expect(
      screen.queryByLabelText('Campaign Passcode / PIN'),
    ).not.toBeInTheDocument();
    pub.view.unmount();
    const { props } = setup({ isPrivate: true, passcode: 'v1' });
    const input = screen.getByLabelText('Campaign Passcode / PIN');
    expect(input).toHaveValue('v1');
    expect(input).toBeRequired();
    fireEvent.change(input, { target: { value: 'v2' } });
    expect(props.setPasscode).toHaveBeenCalledWith('v2');
  });

  it('marks the active access button and the chosen country', () => {
    const pub = setup({ isPrivate: false, selectedCreatePower: 'ITALY' });
    expect(
      screen.getByRole('button', { name: /Public Lobby/ }),
    ).toHaveAttribute('data-active', 'true');
    expect(
      screen.getByRole('button', { name: /Private \(Passcode\)/ }),
    ).not.toHaveAttribute('data-active');
    const marked = document.querySelectorAll('[data-selected="true"]');
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent('Italy');
    pub.view.unmount();
    setup({ isPrivate: true });
    expect(
      screen.getByRole('button', { name: /Private \(Passcode\)/ }),
    ).toHaveAttribute('data-active', 'true');
    expect(
      screen.getByRole('button', { name: /Public Lobby/ }),
    ).not.toHaveAttribute('data-active');
  });

  it('picks a country and names it on the submit button', async () => {
    const { props, user } = setup({ isPrivate: true });
    expect(
      screen.getByRole('button', { name: 'Create Private & Play as France' }),
    ).toBeInTheDocument();
    await user.click(screen.getByText('Germany'));
    expect(props.setSelectedCreatePower).toHaveBeenCalledWith('GERMANY');
  });

  it('submits, shows its busy state, a guest prompt and an error', () => {
    const a = setup();
    fireEvent.submit(
      screen
        .getByRole('button', { name: /Create & Play as France/ })
        .closest('form') as Element,
    );
    expect(a.props.handleCreateMatch).toHaveBeenCalledTimes(1);
    a.view.unmount();
    const b = setup({ creating: true });
    const creatingBtn = screen.getByRole('button', {
      name: 'Creating Campaign...',
    });
    expect(creatingBtn).toBeDisabled();
    expect(
      creatingBtn.querySelector('[data-spinner="true"]'),
    ).toBeInTheDocument();
    b.view.unmount();
    setup({ user: null, createError: 'Name taken' });
    expect(
      screen.getByRole('button', { name: 'Sign In to Host Campaign' }),
    ).toBeEnabled();
    expect(screen.getByText('Name taken')).toBeInTheDocument();
  });

  it('shows the Map Theater selector when mapStudioEnabled is true and availableMaps is provided', async () => {
    const setSelectedMapId = vi.fn();
    const { user } = setup({
      mapStudioEnabled: true,
      selectedMapId: 'europe_1901',
      setSelectedMapId,
      availableMaps: [
        {
          schemaVersion: 1,
          id: 'europe_1901',
          version: '1.0.0',
          name: 'Europe 1901 (Classic)',
          viewBox: { x: 0, y: 0, width: 1524, height: 1357 },
          victoryCenters: 18,
          startSeason: 'Spring',
          startYear: 1901,
          layers: { nodes: '', geometry: '', style: '', art: {} },
        },
        {
          schemaVersion: 1,
          id: 'aegean_custom',
          version: '1.0.0',
          name: 'Aegean 431 BC',
          viewBox: { x: 0, y: 0, width: 800, height: 600 },
          victoryCenters: 6,
          startSeason: 'Spring',
          startYear: 431,
          layers: { nodes: '', geometry: '', style: '', art: {} },
        },
      ],
    });
    const select = screen.getByTestId('host-map-select');
    await user.selectOptions(select, 'aegean_custom');
    expect(setSelectedMapId).toHaveBeenCalledWith('aegean_custom');
    expect(screen.getByText(/published custom map/i)).toBeInTheDocument();
  });

  it('hides the Map Theater selector when mapStudioEnabled is false', () => {
    setup({
      mapStudioEnabled: false,
      selectedMapId: 'europe_1901',
      setSelectedMapId: vi.fn(),
      availableMaps: [
        {
          schemaVersion: 1,
          id: 'europe_1901',
          version: '1.0.0',
          name: 'Europe 1901 (Classic)',
          viewBox: { x: 0, y: 0, width: 1524, height: 1357 },
          victoryCenters: 18,
          startSeason: 'Spring',
          startYear: 1901,
          layers: { nodes: '', geometry: '', style: '', art: {} },
        },
      ],
    });
    expect(screen.queryByTestId('host-map-select')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Map Theater')).not.toBeInTheDocument();
    expect(screen.queryByText(/published custom map/i)).not.toBeInTheDocument();
  });
});
