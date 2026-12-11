// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { IconButton } from './IconButton';

describe('IconButton', () => {
  it('is a named button that defaults to a neutral md square', () => {
    render(<IconButton aria-label="Zoom in">+</IconButton>);
    const button = screen.getByRole('button', { name: 'Zoom in' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('data-tone', 'neutral');
    expect(button).toHaveAttribute('data-size', 'md');
    expect(button).not.toHaveAttribute('aria-pressed');
  });

  it('reports a toggle state through aria-pressed', () => {
    const { rerender } = render(
      <IconButton aria-label="Openings" tone="gold" pressed={false} />,
    );
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'false');
    rerender(<IconButton aria-label="Openings" tone="gold" pressed />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  });

  it('passes clicks, refs and test ids through', async () => {
    const onClick = vi.fn();
    const ref = { current: null as HTMLButtonElement | null };
    render(
      <IconButton
        ref={ref}
        aria-label="Clear"
        tone="danger"
        size="sm"
        data-testid="clear"
        onClick={onClick}
      />,
    );
    await userEvent.click(screen.getByTestId('clear'));
    expect(onClick).toHaveBeenCalledOnce();
    expect(ref.current).toBe(screen.getByTestId('clear'));
    expect(ref.current).toHaveAttribute('data-size', 'sm');
  });
});
