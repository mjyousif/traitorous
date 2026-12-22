// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { game, ME, seat } from './lobby.testkit';
import { SandboxesTab } from './SandboxesTab';

const SANDBOX = game({
  game_id: 'sbx_1',
  name: 'Western Triple Study',
  is_sandbox: true,
  participants: { ITALY: seat('ITALY', 'me') },
});

describe('SandboxesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows sign-in prompt for guests while still offering New Sandbox', async () => {
    const user = userEvent.setup();
    const onNewSandbox = vi.fn();
    const onOpenAuth = vi.fn();
    render(
      <SandboxesTab
        user={null}
        sandboxes={[]}
        onNewSandbox={onNewSandbox}
        onOpenAuth={onOpenAuth}
        onEnterGame={vi.fn()}
        onOpenSurrenderModal={vi.fn()}
      />,
    );

    expect(screen.getByText('Sign In to Save Sandboxes')).toBeInTheDocument();
    await user.click(screen.getByTestId('btn-new-sandbox'));
    expect(onNewSandbox).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(onOpenAuth).toHaveBeenCalledWith(undefined, 'signin');
  });

  it('shows empty state for signed-in users with no saved sandboxes', async () => {
    const user = userEvent.setup();
    const onNewSandbox = vi.fn();
    render(
      <SandboxesTab
        user={ME}
        sandboxes={[]}
        onNewSandbox={onNewSandbox}
        onOpenAuth={vi.fn()}
        onEnterGame={vi.fn()}
        onOpenSurrenderModal={vi.fn()}
      />,
    );

    expect(screen.getByTestId('sandboxes-empty')).toBeInTheDocument();
    await user.click(screen.getByTestId('sandboxes-empty-new-btn'));
    expect(onNewSandbox).toHaveBeenCalledTimes(1);
  });

  it('renders saved sandbox cards with open and delete actions', async () => {
    const user = userEvent.setup();
    const onEnterGame = vi.fn();
    const onOpenSurrenderModal = vi.fn();
    render(
      <SandboxesTab
        user={ME}
        sandboxes={[SANDBOX]}
        onNewSandbox={vi.fn()}
        onOpenAuth={vi.fn()}
        onEnterGame={onEnterGame}
        onOpenSurrenderModal={onOpenSurrenderModal}
      />,
    );

    expect(screen.getByTestId('sandboxes-grid')).toBeInTheDocument();
    expect(screen.getByTestId('my-game-name')).toHaveTextContent(
      'Western Triple Study',
    );
    await user.click(screen.getByRole('button', { name: /Open sandbox/ }));
    expect(onEnterGame).toHaveBeenCalledWith(SANDBOX, 'ITALY');

    await user.click(
      screen.getByRole('button', {
        name: 'More actions for Western Triple Study',
      }),
    );
    await user.click(screen.getByTestId('leave-campaign-btn'));
    expect(onOpenSurrenderModal).toHaveBeenCalledWith(SANDBOX, 'ITALY');
  });
});
