// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
} from '../../utils/sidebarWidth';
import { SidebarResizeHandle } from './SidebarResizeHandle';

describe('SidebarResizeHandle', () => {
  it('resizes the left sidebar when dragged right and left', () => {
    const onWidthChange = vi.fn();
    const onResizeStateChange = vi.fn();

    render(
      <SidebarResizeHandle
        side="left"
        width={360}
        otherOccupiedWidth={360}
        getWorkspaceWidth={() => 1440}
        onWidthChange={onWidthChange}
        onResizeStateChange={onResizeStateChange}
      />,
    );

    const handle = screen.getByTestId('sidebar-resize-left');
    fireEvent.pointerDown(handle, {
      button: 0,
      clientX: 360,
      pointerType: 'mouse',
    });
    expect(onResizeStateChange).toHaveBeenCalledWith(true);

    fireEvent.pointerMove(window, { clientX: 440 });
    expect(onWidthChange).toHaveBeenLastCalledWith(440);

    fireEvent.pointerUp(window);
    expect(onResizeStateChange).toHaveBeenLastCalledWith(false);
  });

  it('resizes the right sidebar when dragged left', () => {
    const onWidthChange = vi.fn();
    const onResizeStateChange = vi.fn();

    render(
      <SidebarResizeHandle
        side="right"
        width={360}
        otherOccupiedWidth={360}
        getWorkspaceWidth={() => 1440}
        onWidthChange={onWidthChange}
        onResizeStateChange={onResizeStateChange}
      />,
    );

    const handle = screen.getByTestId('sidebar-resize-right');
    fireEvent.pointerDown(handle, {
      button: 0,
      clientX: 1080,
      pointerType: 'mouse',
    });
    fireEvent.pointerMove(window, { clientX: 1000 });
    expect(onWidthChange).toHaveBeenLastCalledWith(440);
    fireEvent.pointerUp(window);
  });

  it('resets to default width on double-click and supports keyboard navigation', () => {
    const onWidthChange = vi.fn();

    render(
      <SidebarResizeHandle
        side="left"
        width={420}
        otherOccupiedWidth={360}
        getWorkspaceWidth={() => 1440}
        onWidthChange={onWidthChange}
        onResizeStateChange={vi.fn()}
      />,
    );

    const handle = screen.getByTestId('sidebar-resize-left');
    fireEvent.doubleClick(handle);
    expect(onWidthChange).toHaveBeenLastCalledWith(DEFAULT_SIDEBAR_WIDTH);

    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onWidthChange).toHaveBeenLastCalledWith(436);

    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
    expect(onWidthChange).toHaveBeenLastCalledWith(388);

    fireEvent.keyDown(handle, { key: 'Home' });
    expect(onWidthChange).toHaveBeenLastCalledWith(MIN_SIDEBAR_WIDTH);

    fireEvent.keyDown(handle, { key: 'End' });
    expect(onWidthChange).toHaveBeenLastCalledWith(MAX_SIDEBAR_WIDTH);

    fireEvent.keyDown(handle, { key: 'Enter' });
    expect(onWidthChange).toHaveBeenLastCalledWith(DEFAULT_SIDEBAR_WIDTH);
  });
});
