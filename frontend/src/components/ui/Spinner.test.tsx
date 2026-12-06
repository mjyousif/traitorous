// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Spinner, spinIconClass } from './Spinner';

describe('Spinner', () => {
  it('renders an aria-hidden spinning Loader2 by default', () => {
    const { container } = render(<Spinner size={18} />);
    const svg = container.querySelector('svg[data-spinner="true"]');
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).not.toHaveAttribute('aria-label');
    expect(spinIconClass).toBeTruthy();
  });

  it('exposes an accessible label when standing alone', () => {
    render(<Spinner label="Loading lobbies" testId="standalone-spinner" />);
    const svg = screen.getByTestId('standalone-spinner');
    expect(svg).toHaveAttribute('aria-label', 'Loading lobbies');
    expect(svg).not.toHaveAttribute('aria-hidden');
  });
});
