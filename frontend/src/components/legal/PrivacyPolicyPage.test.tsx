// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PrivacyPolicyPage } from './PrivacyPolicyPage';

describe('PrivacyPolicyPage', () => {
  it('names what is stored and who processes it', () => {
    render(<PrivacyPolicyPage onBackToLobby={() => {}} />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Privacy Policy' }),
    ).toBeInTheDocument();
    for (const name of [
      'What we collect',
      'Storage in your browser',
      'Who processes your data',
      'How long we keep it',
      'Your choices and rights',
    ]) {
      expect(
        screen.getByRole('heading', { level: 2, name }),
      ).toBeInTheDocument();
    }
    expect(screen.getByText('Supabase')).toBeInTheDocument();
    expect(screen.getByText('Google Cloud')).toBeInTheDocument();
  });

  it('names Resend as the sender of sign-in emails as well as turn emails', () => {
    render(<PrivacyPolicyPage onBackToLobby={() => {}} />);
    const resend = screen.getByText('Resend').closest('li');
    expect(resend).toHaveTextContent(/sign-in links/);
    expect(resend).toHaveTextContent(/password resets/);
    expect(resend).toHaveTextContent(/turn emails/);
  });

  it('gives a working contact address', () => {
    render(<PrivacyPolicyPage onBackToLobby={() => {}} />);
    const links = screen.getAllByRole('link', { name: 'privacy@traitoro.us' });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute('href', 'mailto:privacy@traitoro.us');
    }
  });

  it('goes back to the lobby', async () => {
    const onBackToLobby = vi.fn();
    render(<PrivacyPolicyPage onBackToLobby={onBackToLobby} />);
    await userEvent.click(screen.getByTestId('privacy-back-lobby-btn'));
    expect(onBackToLobby).toHaveBeenCalledOnce();
  });
});
