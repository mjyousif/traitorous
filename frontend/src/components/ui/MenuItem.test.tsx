// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MenuItem } from './MenuItem';

describe('MenuItem', () => {
  it('is a button with its icon, label and trailing element', async () => {
    const onClick = vi.fn();
    render(
      <MenuItem
        icon={<svg data-testid="icon" />}
        trailing={<span data-testid="chevron" />}
        onClick={onClick}
      >
        Display Settings
      </MenuItem>,
    );
    const item = screen.getByRole('button', { name: 'Display Settings' });
    expect(item).toHaveAttribute('type', 'button');
    expect(item).toContainElement(screen.getByTestId('icon'));
    expect(item).toContainElement(screen.getByTestId('chevron'));
    await userEvent.click(item);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('is a link when given an href', () => {
    render(
      <MenuItem href="/privacy" target="_blank" rel="noopener">
        Privacy Policy
      </MenuItem>,
    );
    const link = screen.getByRole('link', { name: 'Privacy Policy' });
    expect(link).toHaveAttribute('href', '/privacy');
    expect(link).not.toHaveAttribute('type');
  });

  it('marks the danger tone and the active row', () => {
    render(
      <MenuItem tone="danger" active>
        Delete
      </MenuItem>,
    );
    const item = screen.getByRole('button', { name: 'Delete' });
    expect(item).toHaveAttribute('data-tone', 'danger');
    expect(item).toHaveAttribute('data-active', 'true');
  });
});
