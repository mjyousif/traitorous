// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadNotificationSettings,
  saveEmailOnAdjudication,
} from '../../lib/notificationSettings';
import { EmailNotificationsSection } from './EmailNotificationsSection';

vi.mock('../../lib/notificationSettings', () => ({
  loadNotificationSettings: vi.fn(),
  saveEmailOnAdjudication: vi.fn(),
}));

const load = vi.mocked(loadNotificationSettings);
const save = vi.mocked(saveEmailOnAdjudication);

describe('EmailNotificationsSection', () => {
  beforeEach(() => {
    load.mockReset();
    save.mockReset();
  });

  it('shows the Notifications heading, saved setting, and turns it off', async () => {
    load.mockResolvedValue({
      settings: {
        email_on_adjudication: true,
        push_on_adjudication: false,
        delivery_enabled: true,
      },
      error: null,
    });
    save.mockResolvedValue({
      settings: {
        email_on_adjudication: false,
        push_on_adjudication: false,
        delivery_enabled: true,
      },
      error: null,
    });
    render(<EmailNotificationsSection userId="u1" />);

    expect(
      await screen.findByRole('heading', { name: 'Notifications' }),
    ).toBeInTheDocument();
    const toggle = screen.getByTestId('email-on-adjudication-toggle');
    expect(toggle).toBeChecked();
    expect(screen.queryByTestId('email-delivery-off')).not.toBeInTheDocument();

    await userEvent.click(toggle);

    expect(save).toHaveBeenCalledWith(false);
    await waitFor(() => expect(toggle).not.toBeChecked());
  });

  it('puts the switch back and says why when saving fails', async () => {
    load.mockResolvedValue({
      settings: {
        email_on_adjudication: true,
        push_on_adjudication: false,
        delivery_enabled: true,
      },
      error: null,
    });
    save.mockResolvedValue({
      settings: null,
      error: 'Could not save your notification settings.',
    });
    render(<EmailNotificationsSection userId="u1" />);

    const toggle = await screen.findByTestId('email-on-adjudication-toggle');
    await userEvent.click(toggle);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save your notification settings.',
    );
    expect(toggle).toBeChecked();
  });

  it('says when the server is not sending emails yet', async () => {
    load.mockResolvedValue({
      settings: {
        email_on_adjudication: true,
        push_on_adjudication: false,
        delivery_enabled: false,
      },
      error: null,
    });
    render(<EmailNotificationsSection userId="u1" />);
    expect(await screen.findByTestId('email-delivery-off')).toBeInTheDocument();
  });

  it('shows the error when the setting cannot be loaded', async () => {
    load.mockResolvedValue({
      settings: null,
      error: 'Notification settings unavailable.',
    });
    render(<EmailNotificationsSection userId="u1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Notification settings unavailable.',
    );
    expect(
      screen.queryByTestId('email-on-adjudication-toggle'),
    ).not.toBeInTheDocument();
  });
});
