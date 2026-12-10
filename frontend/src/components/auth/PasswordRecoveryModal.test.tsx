// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateAccountPassword } from '../../lib/accountCredentials';
import { PasswordRecoveryModal } from './PasswordRecoveryModal';

vi.mock('../../lib/accountCredentials', () => ({
  MIN_PASSWORD_LEN: 6,
  updateAccountPassword: vi.fn(),
}));

describe('PasswordRecoveryModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not render when closed', () => {
    render(
      <PasswordRecoveryModal
        isOpen={false}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('displays validation error and submits new password', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    vi.mocked(updateAccountPassword)
      .mockResolvedValueOnce({ error: 'Passwords do not match.' })
      .mockResolvedValueOnce({ error: null });

    render(
      <PasswordRecoveryModal
        isOpen={true}
        onClose={onClose}
        onSuccess={onSuccess}
      />,
    );

    await user.type(screen.getByLabelText(/^New Password$/i), 'newsecret1');
    await user.type(
      screen.getByLabelText(/^Confirm New Password$/i),
      'mismatch',
    );
    await user.click(screen.getByTestId('password-recovery-submit-btn'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Passwords do not match.',
    );
    expect(onClose).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/^Confirm New Password$/i));
    await user.type(
      screen.getByLabelText(/^Confirm New Password$/i),
      'newsecret1',
    );
    await user.click(screen.getByTestId('password-recovery-submit-btn'));

    expect(updateAccountPassword).toHaveBeenLastCalledWith(
      'newsecret1',
      'newsecret1',
    );
    expect(onSuccess).toHaveBeenCalledWith('Your password has been updated.');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
