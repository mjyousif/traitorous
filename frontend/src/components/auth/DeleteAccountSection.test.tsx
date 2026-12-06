// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteOwnAccount } from '../../lib/accountDeletion';
import { DeleteAccountSection } from './DeleteAccountSection';

vi.mock('../../lib/accountDeletion', () => ({
  deleteOwnAccount: vi.fn(),
}));

describe('DeleteAccountSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deletes only after the player types DELETE, then reports back', async () => {
    vi.mocked(deleteOwnAccount).mockResolvedValue({
      result: {
        status: 'deleted',
        vacated_games: 1,
        detached_games: 0,
        deleted_games: 0,
      },
      error: null,
    });
    const onDeleted = vi.fn();
    render(<DeleteAccountSection userId="user-1" onDeleted={onDeleted} />);

    await userEvent.click(screen.getByTestId('delete-account-open-btn'));
    const submit = screen.getByTestId('delete-account-submit-btn');
    expect(submit).toBeDisabled();

    const input = screen.getByLabelText(/to confirm/i);
    await userEvent.type(input, 'delete');
    expect(submit).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, 'DELETE');
    expect(submit).toBeEnabled();

    await userEvent.click(submit);
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(deleteOwnAccount).toHaveBeenCalledWith('user-1');
  });

  it('keeps the account and shows the error when the server refuses', async () => {
    vi.mocked(deleteOwnAccount).mockResolvedValue({
      result: null,
      error: 'Your games could not be read just now, so nothing was deleted.',
    });
    const onDeleted = vi.fn();
    render(<DeleteAccountSection userId="user-1" onDeleted={onDeleted} />);

    await userEvent.click(screen.getByTestId('delete-account-open-btn'));
    await userEvent.type(screen.getByLabelText(/to confirm/i), 'DELETE');
    await userEvent.click(screen.getByTestId('delete-account-submit-btn'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'nothing was deleted',
    );
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screen.getByTestId('delete-account-submit-btn')).toBeEnabled();
  });

  it('cancelling closes the panel and forgets what was typed', async () => {
    render(<DeleteAccountSection userId="user-1" onDeleted={vi.fn()} />);
    await userEvent.click(screen.getByTestId('delete-account-open-btn'));
    await userEvent.type(screen.getByLabelText(/to confirm/i), 'DELETE');
    await userEvent.click(screen.getByTestId('delete-account-cancel-btn'));
    expect(screen.queryByTestId('delete-account-confirm')).toBeNull();

    await userEvent.click(screen.getByTestId('delete-account-open-btn'));
    expect(screen.getByLabelText(/to confirm/i)).toHaveValue('');
  });
});
