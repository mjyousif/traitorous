// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UnitSizeSlider } from './UnitSizeSlider';

describe('UnitSizeSlider', () => {
  it('reports the dragged size as a number', () => {
    const onChange = vi.fn();
    render(<UnitSizeSlider value={100} onChange={onChange} />);
    fireEvent.change(screen.getByRole('slider', { name: 'Unit size' }), {
      target: { value: '130' },
    });
    expect(onChange).toHaveBeenCalledWith(130);
  });

  it('resets to the default, and only when changed', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <UnitSizeSlider value={100} onChange={onChange} />,
    );
    const reset = screen.getByRole('button', { name: 'Reset' });
    expect(reset).toBeDisabled();
    rerender(<UnitSizeSlider value={80} onChange={onChange} />);
    fireEvent.click(reset);
    expect(onChange).toHaveBeenCalledWith(100);
  });
});
