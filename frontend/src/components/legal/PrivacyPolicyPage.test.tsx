// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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

  it('names Amazon SES as the sender of sign-in emails as well as turn emails', () => {
    render(<PrivacyPolicyPage onBackToLobby={() => {}} />);
    const ses = screen
      .getByText('Amazon Web Services (Amazon SES)')
      .closest('li');
    expect(ses).toHaveTextContent(/sign-in links/);
    expect(ses).toHaveTextContent(/password resets/);
    expect(ses).toHaveTextContent(/turn emails/);
  });

  it('gives a working contact address', () => {
    render(<PrivacyPolicyPage onBackToLobby={() => {}} />);
    const links = screen.getAllByRole('link', { name: 'privacy@traitoro.us' });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute('href', 'mailto:privacy@traitoro.us');
    }
  });
});
