// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TermsOfServicePage } from './TermsOfServicePage';

const AGENT = {
  name: 'Copyright Agent',
  address: 'PO Box 1, Springfield, IL 62701, USA',
  phone: '+1 555 0100',
  email: 'copyright@example.com',
  designation: 'DMCA-1234567',
};

describe('TermsOfServicePage', () => {
  it('covers conduct, age, content, removal, disclaimers and trademarks', () => {
    render(
      <TermsOfServicePage onBackToLobby={() => {}} copyrightAgent={null} />,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Terms of Service' }),
    ).toBeInTheDocument();
    for (const name of [
      'Who can use Traitorous',
      'Acceptable use',
      'What you post and upload',
      'Removing content and accounts',
      'Copyright and takedown notices',
      'Trademarks',
      'No warranty',
      'Limitation of liability',
      'Contact and reporting abuse',
    ]) {
      expect(
        screen.getByRole('heading', { level: 2, name }),
      ).toBeInTheDocument();
    }
    expect(screen.getByText(/at least 13 years old/)).toBeInTheDocument();
    expect(
      screen.getByText(/not affiliated with, endorsed or sponsored by Hasbro/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Privacy Policy' }),
    ).toHaveAttribute('href', '/privacy');
  });

  it('sends copyright notices to the contact address until an agent is registered', () => {
    render(
      <TermsOfServicePage onBackToLobby={() => {}} copyrightAgent={null} />,
    );
    expect(screen.queryByTestId('dmca-agent')).toBeNull();
    const pending = screen.getByTestId('dmca-agent-pending');
    expect(pending).toHaveTextContent('privacy@traitoro.us');
  });

  it('names the registered DMCA agent with every detail the statute asks for', () => {
    render(
      <TermsOfServicePage onBackToLobby={() => {}} copyrightAgent={AGENT} />,
    );
    expect(screen.queryByTestId('dmca-agent-pending')).toBeNull();
    const agent = screen.getByTestId('dmca-agent');
    for (const value of [AGENT.name, AGENT.address, AGENT.phone]) {
      expect(agent).toHaveTextContent(value);
    }
    expect(screen.getByRole('link', { name: AGENT.email })).toHaveAttribute(
      'href',
      `mailto:${AGENT.email}`,
    );
    expect(screen.getByText(AGENT.designation)).toBeInTheDocument();
  });

  it('goes back to the lobby', async () => {
    const onBackToLobby = vi.fn();
    render(
      <TermsOfServicePage
        onBackToLobby={onBackToLobby}
        copyrightAgent={null}
      />,
    );
    await userEvent.click(screen.getByTestId('terms-back-lobby-btn'));
    expect(onBackToLobby).toHaveBeenCalledOnce();
  });
});
