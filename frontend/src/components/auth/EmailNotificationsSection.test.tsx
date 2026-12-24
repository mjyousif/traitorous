// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadNotificationSettings,
  saveEmailOnAdjudication,
  saveNotificationTimezone,
} from '../../lib/notificationSettings';
import { EmailNotificationsSection } from './EmailNotificationsSection';

vi.mock('../../lib/notificationSettings', () => ({
  loadNotificationSettings: vi.fn(),
  saveEmailOnAdjudication: vi.fn(),
  saveNotificationTimezone: vi.fn(),
}));

const load = vi.mocked(loadNotificationSettings);
const save = vi.mocked(saveEmailOnAdjudication);
const saveTz = vi.mocked(saveNotificationTimezone);

describe('EmailNotificationsSection', () => {
  beforeEach(() => {
    load.mockReset();
    save.mockReset();
    saveTz.mockReset();
  });

  it('shows the Notifications heading, saved setting, and turns it off', async () => {
    load.mockResolvedValue({
      settings: {
        email_on_adjudication: true,
        push_on_adjudication: false,
        timezone: null,
        delivery_enabled: true,
      },
      error: null,
    });
    save.mockResolvedValue({
      settings: {
        email_on_adjudication: false,
        push_on_adjudication: false,
        timezone: null,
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
    expect(screen.getByTestId('email-timezone-select')).toHaveTextContent(
      'UTC (default)',
    );
    expect(screen.getByTestId('email-timezone-select')).not.toBeDisabled();

    await userEvent.click(toggle);

    expect(save).toHaveBeenCalledWith(false);
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(screen.getByTestId('email-timezone-select')).toBeDisabled();
    expect(screen.getByTestId('use-device-timezone-btn')).toBeDisabled();
  });

  it('saves a selected timezone and reverts on error', async () => {
    load.mockResolvedValue({
      settings: {
        email_on_adjudication: true,
        push_on_adjudication: false,
        timezone: null,
        delivery_enabled: true,
      },
      error: null,
    });
    saveTz.mockResolvedValueOnce({
      settings: {
        email_on_adjudication: true,
        push_on_adjudication: false,
        timezone: 'America/Los_Angeles',
        delivery_enabled: true,
      },
      error: null,
    });
    render(<EmailNotificationsSection userId="u1" />);

    const select = await screen.findByTestId('email-timezone-select');
    await userEvent.click(select);
    await userEvent.click(
      screen.getByRole('option', { name: 'America/Los_Angeles' }),
    );

    expect(saveTz).toHaveBeenCalledWith('America/Los_Angeles');
    await waitFor(() =>
      expect(select).toHaveTextContent('America/Los_Angeles'),
    );

    saveTz.mockResolvedValueOnce({
      settings: null,
      error: 'Could not save your notification settings.',
    });
    await userEvent.click(select);
    await userEvent.click(
      screen.getByRole('option', { name: 'UTC (default)' }),
    );

    expect(saveTz).toHaveBeenLastCalledWith(null);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save your notification settings.',
    );
    expect(select).toHaveTextContent('America/Los_Angeles');
  });

  it('puts the switch back and says why when saving fails', async () => {
    load.mockResolvedValue({
      settings: {
        email_on_adjudication: true,
        push_on_adjudication: false,
        timezone: null,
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
        timezone: null,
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
