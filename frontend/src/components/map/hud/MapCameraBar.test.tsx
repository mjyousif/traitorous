// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MapCameraBar } from './MapCameraBar';

describe('MapCameraBar', () => {
  it('renders zoom in, zoom out, fit map, and right sidebar toggle in top-right mode', async () => {
    const onToggleSidebar = vi.fn();
    const onZoomIn = vi.fn();
    const onZoomOut = vi.fn();
    const onResetCamera = vi.fn();

    render(
      <MapCameraBar
        onToggleSidebar={onToggleSidebar}
        onZoomIn={onZoomIn}
        onZoomOut={onZoomOut}
        onResetCamera={onResetCamera}
      />,
    );

    expect(
      screen.getByTestId('map-camera-bar').getAttribute('data-position'),
    ).toBe('top-left');
    expect(
      screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Collapse Tools Sidebar', 'Zoom In', 'Zoom Out', 'Fit Map']);

    await userEvent.click(screen.getByRole('button', { name: 'Zoom In' }));
    await userEvent.click(screen.getByRole('button', { name: 'Zoom Out' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fit Map' }));
    await userEvent.click(screen.getByTestId('tools-sidebar-collapse-btn'));

    expect(onZoomIn).toHaveBeenCalledOnce();
    expect(onZoomOut).toHaveBeenCalledOnce();
    expect(onResetCamera).toHaveBeenCalledOnce();
    expect(onToggleSidebar).toHaveBeenCalledOnce();
  });

  it('supports floating top-left placement with collapse/expand toggle', async () => {
    const onToggleSidebar = vi.fn();
    const { rerender } = render(
      <MapCameraBar
        position="top-left"
        collapsed={false}
        onToggleSidebar={onToggleSidebar}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onResetCamera={vi.fn()}
      />,
    );

    const bar = screen.getByTestId('map-camera-bar');
    expect(bar.getAttribute('data-position')).toBe('top-left');
    expect(bar.getAttribute('data-collapsed')).toBeNull();
    expect(
      screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Collapse Tools Sidebar', 'Zoom In', 'Zoom Out', 'Fit Map']);
    await userEvent.click(screen.getByTestId('tools-sidebar-collapse-btn'));
    expect(onToggleSidebar).toHaveBeenCalledOnce();

    rerender(
      <MapCameraBar
        position="top-left"
        collapsed={true}
        onToggleSidebar={onToggleSidebar}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onResetCamera={vi.fn()}
      />,
    );
    expect(bar.getAttribute('data-collapsed')).toBe('true');
    expect(screen.getByTestId('tools-sidebar-expand-btn')).toBeInTheDocument();
  });

  it('supports collapsed rail mode for top-right with right sidebar expand toggle', async () => {
    const onToggleSidebar = vi.fn();
    render(
      <MapCameraBar
        position="top-right"
        collapsed={true}
        onToggleSidebar={onToggleSidebar}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onResetCamera={vi.fn()}
      />,
    );

    const bar = screen.getByTestId('map-camera-bar');
    expect(bar.getAttribute('data-position')).toBe('top-right');
    expect(bar.getAttribute('data-collapsed')).toBe('true');
    await userEvent.click(screen.getByTestId('macro-sidebar-expand-btn'));
    expect(onToggleSidebar).toHaveBeenCalledOnce();
  });

  it('omits the sidebar toggle in bottom-left and bottom-right modes', () => {
    const { rerender } = render(
      <MapCameraBar
        position="bottom-left"
        onToggleSidebar={vi.fn()}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onResetCamera={vi.fn()}
      />,
    );
    expect(
      screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Zoom In', 'Zoom Out', 'Fit Map']);
    expect(screen.queryByTestId('tools-sidebar-collapse-btn')).toBeNull();

    rerender(
      <MapCameraBar
        position="bottom-right"
        onToggleSidebar={vi.fn()}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onResetCamera={vi.fn()}
      />,
    );
    expect(
      screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Zoom In', 'Zoom Out', 'Fit Map']);
    expect(screen.queryByTestId('macro-sidebar-collapse-btn')).toBeNull();
  });

  it('dims the zoom button that has nothing left to do', () => {
    const bar = (zoomLimit: 'min' | 'max' | null) => (
      <MapCameraBar
        zoomLimit={zoomLimit}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onResetCamera={vi.fn()}
      />
    );
    const { rerender } = render(bar('max'));
    const zoomIn = screen.getByRole('button', { name: 'Zoom In' });
    const zoomOut = screen.getByRole('button', { name: 'Zoom Out' });
    expect(zoomIn).toHaveAttribute('aria-disabled', 'true');
    expect(zoomOut).toHaveAttribute('aria-disabled', 'false');
    rerender(bar('min'));
    expect(zoomIn).toHaveAttribute('aria-disabled', 'false');
    expect(zoomOut).toHaveAttribute('aria-disabled', 'true');
  });

  it('renders nothing when position is hidden', () => {
    render(
      <MapCameraBar
        position="hidden"
        onToggleSidebar={vi.fn()}
        onZoomIn={vi.fn()}
        onZoomOut={vi.fn()}
        onResetCamera={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('map-camera-bar')).toBeNull();
  });
});
