// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminSettingsOptions } from './AdminSettingsMenu';

const handlers = () => ({
  onOpenAdminTools: vi.fn(),
  onToggleAdminOverride: vi.fn(),
  onResolveTurn: vi.fn(),
});

describe('AdminSettingsOptions', () => {
  it("disables Edit Board and Resolve Turn for a public match's host, and keeps the clock", () => {
    render(<AdminSettingsOptions {...handlers()} adminLevel="clock" />);
    expect(screen.getByTestId('btn-toggle-direct-edit')).toBeDisabled();
    expect(screen.getByTestId('btn-admin-resolve-turn')).toBeDisabled();
    expect(screen.getByTestId('btn-toggle-direct-edit')).toHaveTextContent(
      'Not available in public matches.',
    );
    expect(screen.getByTestId('btn-open-admin-console')).toBeEnabled();
    expect(screen.getByTestId('btn-open-admin-console')).toHaveTextContent(
      'Run the turn clock.',
    );
  });

  it("offers everything to a private match's host", () => {
    render(<AdminSettingsOptions {...handlers()} adminLevel="full" />);
    expect(screen.getByTestId('btn-toggle-direct-edit')).toBeEnabled();
    expect(screen.getByTestId('btn-admin-resolve-turn')).toBeEnabled();
  });
});
