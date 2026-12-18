// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MapOptionsContext } from '../mapOptions';
import { MapCameraBar } from './MapCameraBar';

const noop = () => {};

function renderBar(onChange?: (c: { smoothZoom?: boolean }) => void) {
  return render(
    <MapOptionsContext.Provider
      value={{ smoothZoom: true, unitZoomScale: 'map', onChange }}
    >
      <MapCameraBar
        position="bottom-right"
        onZoomIn={noop}
        onZoomOut={noop}
        onResetCamera={noop}
      />
    </MapOptionsContext.Provider>,
  );
}

describe('MapOptionsButton', () => {
  it('opens the map options under Fit Map and saves a change', () => {
    const onChange = vi.fn();
    renderBar(onChange);
    const button = screen.getByRole('button', { name: 'Map options' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(button);
    const panel = screen.getByRole('dialog', { name: 'Map options' });
    // From a bottom-right bar it opens leftward, level with its bottom.
    expect(panel).toHaveAttribute('data-side', 'right');
    expect(panel).toHaveAttribute('data-edge', 'bottom');

    const toggle = screen.getByRole('checkbox', { name: /Smooth zoom/ });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith({ smoothZoom: false });
  });

  it('closes on Escape and on a click on the map', () => {
    renderBar(vi.fn());
    fireEvent.click(screen.getByRole('button', { name: 'Map options' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Map options' }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is left out where nothing can save the options', () => {
    renderBar(undefined);
    expect(screen.queryByRole('button', { name: 'Map options' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Fit Map' })).toBeVisible();
  });
});
