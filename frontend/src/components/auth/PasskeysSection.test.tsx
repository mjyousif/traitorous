// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deletePasskey,
  listPasskeys,
  registerPasskey,
  renamePasskey,
} from '../../lib/passkeys';
import { PasskeysSection } from './PasskeysSection';

vi.mock('../../lib/passkeys', () => ({
  PASSKEY_NAME_MAX_LENGTH: 120,
  listPasskeys: vi.fn(),
  registerPasskey: vi.fn(),
  renamePasskey: vi.fn(),
  deletePasskey: vi.fn(),
}));

const laptop = {
  id: 'pk1',
  friendly_name: 'Laptop',
  created_at: '2026-11-01T00:00:00Z',
  last_used_at: '2026-11-20T00:00:00Z',
};
const phone = {
  id: 'pk2',
  friendly_name: 'Phone',
  created_at: '2026-11-02T00:00:00Z',
};

describe('PasskeysSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listPasskeys).mockResolvedValue({
      passkeys: [laptop, phone],
      error: null,
    });
  });

  it('lists the passkeys', async () => {
    render(<PasskeysSection />);
    expect(await screen.findByText('Laptop')).toBeInTheDocument();
    expect(screen.getByText('Phone')).toBeInTheDocument();
    expect(screen.getByText(/Never used/)).toBeInTheDocument();
  });

  it('says so when there are none', async () => {
    vi.mocked(listPasskeys).mockResolvedValue({ passkeys: [], error: null });
    render(<PasskeysSection />);
    expect(await screen.findByText(/No passkeys yet/)).toBeInTheDocument();
  });

  it('shows a failed read as an error, not as "no passkeys"', async () => {
    vi.mocked(listPasskeys).mockResolvedValue({
      passkeys: null,
      error: 'network down',
    });
    render(<PasskeysSection />);
    expect(await screen.findByRole('alert')).toHaveTextContent('network down');
    expect(screen.queryByText(/No passkeys yet/)).not.toBeInTheDocument();
  });

  it('adds a passkey and reloads the list', async () => {
    const user = userEvent.setup();
    vi.mocked(registerPasskey).mockResolvedValue({
      passkey: { id: 'pk3', created_at: '2026-12-01T00:00:00Z' },
      error: null,
    });
    render(<PasskeysSection />);
    await screen.findByText('Laptop');

    await user.click(screen.getByTestId('account-passkey-add'));

    expect(registerPasskey).toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Passkey added',
    );
    expect(listPasskeys).toHaveBeenCalledTimes(2);
  });

  it('shows nothing when the player dismisses the add prompt', async () => {
    const user = userEvent.setup();
    vi.mocked(registerPasskey).mockResolvedValue({
      passkey: null,
      error: null,
      cancelled: true,
    });
    render(<PasskeysSection />);
    await screen.findByText('Laptop');

    await user.click(screen.getByTestId('account-passkey-add'));

    await waitFor(() =>
      expect(screen.getByTestId('account-passkey-add')).toBeEnabled(),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renames a passkey', async () => {
    const user = userEvent.setup();
    vi.mocked(renamePasskey).mockResolvedValue({
      passkey: { ...laptop, friendly_name: 'Work laptop' },
      error: null,
    });
    render(<PasskeysSection />);
    await screen.findByText('Laptop');

    await user.click(screen.getByRole('button', { name: 'Rename Laptop' }));
    const input = screen.getByLabelText('Passkey name');
    await user.clear(input);
    await user.type(input, 'Work laptop');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(renamePasskey).toHaveBeenCalledWith('pk1', 'Work laptop');
    await waitFor(() =>
      expect(screen.queryByLabelText('Passkey name')).not.toBeInTheDocument(),
    );
  });

  it('removes a passkey after confirming', async () => {
    const user = userEvent.setup();
    vi.mocked(deletePasskey).mockResolvedValue({ error: null });
    render(<PasskeysSection />);
    await screen.findByText('Laptop');

    await user.click(screen.getByRole('button', { name: 'Remove Phone' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('It will no longer sign you in.');
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    expect(deletePasskey).toHaveBeenCalledWith('pk2');
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Passkey removed.',
    );
  });

  it('warns before removing the last passkey and keeps it when cancelled', async () => {
    const user = userEvent.setup();
    vi.mocked(listPasskeys).mockResolvedValue({
      passkeys: [laptop],
      error: null,
    });
    render(<PasskeysSection />);
    await screen.findByText('Laptop');

    await user.click(screen.getByRole('button', { name: 'Remove Laptop' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('It is your only passkey');
    await user.click(
      within(dialog).getAllByRole('button', { name: 'Cancel' })[0],
    );

    expect(deletePasskey).not.toHaveBeenCalled();
  });
});
