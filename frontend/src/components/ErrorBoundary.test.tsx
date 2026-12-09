// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetClientErrorReporter } from '../lib/clientErrorReporter';
import { ErrorBoundary } from './ErrorBoundary';

function Bomb({ message = 'Kaboom!' }: { message?: string }): never {
  throw new Error(message);
}

describe('ErrorBoundary', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetClientErrorReporter();
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('shows the app-level fallback with Reload, Back to lobby, and saved-orders copy', async () => {
    const onBackToLobby = vi.fn();
    render(
      <ErrorBoundary name="App" variant="app" onBackToLobby={onBackToLobby}>
        <Bomb message="Crash in mp_secret123" />
      </ErrorBoundary>,
    );

    expect(screen.getByTestId('app-error-fallback')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/orders are already saved on the server/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Back to lobby' }),
    );
    expect(onBackToLobby).toHaveBeenCalledOnce();

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/client-errors');
    const body = JSON.parse(init.body as string);
    expect(body.source).toBe('error_boundary');
    expect(body.message).toContain('[game_id]');
    expect(body.message).not.toContain('mp_secret123');
  });

  it('isolates a panel crash so sibling panels stay usable', () => {
    render(
      <div>
        <ErrorBoundary name="ToolsSidebar" variant="panel">
          <Bomb />
        </ErrorBoundary>
        <ErrorBoundary name="GameMap" variant="panel">
          <div data-testid="healthy-map">Map is still running</div>
        </ErrorBoundary>
      </div>,
    );

    expect(
      screen.getByTestId('panel-error-fallback-ToolsSidebar'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('healthy-map')).toHaveTextContent(
      'Map is still running',
    );
  });

  it('renders a dismissible fallback for a crashed modal', async () => {
    const onReset = vi.fn();
    render(
      <ErrorBoundary name="SanityCheckModal" variant="modal" onReset={onReset}>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByTestId('modal-error-fallback')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onReset).toHaveBeenCalledOnce();
  });
});
