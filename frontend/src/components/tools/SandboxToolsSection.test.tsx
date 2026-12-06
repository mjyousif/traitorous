// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  SandboxToolsSection,
  type SandboxToolsSectionProps,
} from './SandboxToolsSection';

const props = (
  extra: Partial<SandboxToolsSectionProps> = {},
): SandboxToolsSectionProps => ({
  sandboxMode: false,
  onToggleSandboxMode: vi.fn(),
  onClearForeignPreMoves: vi.fn(),
  foreignModifiedOrdersCount: 0,
  ...extra,
});

describe('SandboxToolsSection: the mode switch', () => {
  it('offers to enter, then to exit, Hypothetical Mode', async () => {
    const onToggleSandboxMode = vi.fn();
    const { rerender } = render(
      <SandboxToolsSection {...props({ onToggleSandboxMode })} />,
    );
    const toggle = screen.getByTestId('btn-toggle-sandbox');
    expect(toggle).toHaveTextContent('Enter Hypothetical Mode');
    expect(toggle).not.toHaveAttribute('data-active', 'true');
    expect(screen.queryByText('ACTIVE')).toBeNull();
    expect(
      screen.getByText(/Enter Hypothetical Mode to test foreign moves/),
    ).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(onToggleSandboxMode).toHaveBeenCalledTimes(1);

    rerender(
      <SandboxToolsSection
        {...props({ onToggleSandboxMode, sandboxMode: true })}
      />,
    );
    expect(toggle).toHaveTextContent('Exit Mode (Discard Guesses)');
    expect(toggle).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('sandbox-live-pill')).toHaveTextContent('ACTIVE');
    expect(screen.getByText(/Hypothetical Mode active/)).toBeInTheDocument();
  });
});

describe('SandboxToolsSection: foreign moves', () => {
  it('counts the plotted foreign moves and clears them, in Hypothetical Mode only', async () => {
    const onClearForeignPreMoves = vi.fn();
    const { rerender } = render(
      <SandboxToolsSection
        {...props({ onClearForeignPreMoves, foreignModifiedOrdersCount: 3 })}
      />,
    );
    expect(screen.queryByText('3 foreign moves plotted')).toBeNull();
    rerender(
      <SandboxToolsSection
        {...props({
          onClearForeignPreMoves,
          foreignModifiedOrdersCount: 3,
          sandboxMode: true,
        })}
      />,
    );
    expect(screen.getByText('3 foreign moves plotted')).toBeInTheDocument();
    await userEvent.click(screen.getByTitle('Discard all foreign pre-moves'));
    expect(onClearForeignPreMoves).toHaveBeenCalledTimes(1);
    rerender(
      <SandboxToolsSection
        {...props({ foreignModifiedOrdersCount: 0, sandboxMode: true })}
      />,
    );
    expect(screen.queryByText(/foreign moves plotted/)).toBeNull();
  });

  it('does not render a Save Sandbox button inside Hypothetical Mode', () => {
    render(<SandboxToolsSection {...props()} />);
    expect(screen.queryByTestId('btn-save-sandbox')).toBeNull();
  });
});
