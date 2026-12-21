// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Panel } from './Panel';

describe('Panel', () => {
  it('is a section with default tone and md padding', () => {
    render(<Panel data-testid="p">Body</Panel>);
    const panel = screen.getByTestId('p');
    expect(panel.tagName).toBe('SECTION');
    expect(panel).toHaveAttribute('data-tone', 'default');
    expect(panel).toHaveAttribute('data-padding', 'md');
    expect(panel).toHaveTextContent('Body');
  });

  it('renders the element, tone and padding asked for', () => {
    render(
      <Panel as="article" tone="featured" padding="none" data-testid="p" />,
    );
    const panel = screen.getByTestId('p');
    expect(panel.tagName).toBe('ARTICLE');
    expect(panel).toHaveAttribute('data-tone', 'featured');
    expect(panel).toHaveAttribute('data-padding', 'none');
  });
});
