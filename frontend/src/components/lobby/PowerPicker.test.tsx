// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { getAllPowers, getPowerMeta } from '../../map/mapPackStore';

import { PowerPicker } from './PowerPicker';

describe('PowerPicker', () => {
  it('lists the seven powers in order and marks the chosen one', () => {
    render(<PowerPicker selected="ITALY" onSelect={vi.fn()} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.querySelector('span')?.textContent)).toEqual(
      getAllPowers().map((p) => getPowerMeta(p).shortName),
    );
    const selected = buttons.filter(
      (b) => b.getAttribute('data-selected') === 'true',
    );
    expect(selected).toHaveLength(1);
    expect(selected[0].querySelector('span')).toHaveTextContent(
      getPowerMeta('ITALY').shortName,
    );
    // The chosen one is told to assistive tech too, and only it carries its power's tint.
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(
      getAllPowers().map((p) => String(p === 'ITALY')),
    );
    expect(selected[0].style.backgroundColor).not.toBe('');
    expect(buttons[0].style.backgroundColor).toBe('');
    // None of them submit a form around them.
    expect(buttons.every((b) => b.getAttribute('type') === 'button')).toBe(
      true,
    );
  });

  it('reports the power that was pressed', async () => {
    const onSelect = vi.fn();
    render(<PowerPicker selected="FRANCE" onSelect={onSelect} />);
    await userEvent.click(screen.getByText(getPowerMeta('TURKEY').shortName));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('TURKEY');
  });

  it('defaults gracefully to active pack powers when optional mapId is passed', () => {
    render(
      <PowerPicker selected="FRANCE" mapId="europe_1901" onSelect={vi.fn()} />,
    );
    expect(
      screen.getByText(getPowerMeta('FRANCE').shortName),
    ).toBeInTheDocument();
  });
});
