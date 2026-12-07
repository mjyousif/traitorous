// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GameRules, Power } from '../../types/diplomacy';
import {
  defaultGameRules,
  ruleChips,
  rulesProblem,
  sanitizeGameRules,
} from '../registry';
import { countriesOption } from './countries';

const POWERS: Power[] = ['ENGLAND', 'FRANCE', 'GERMANY', 'ITALY'];
const CONTEXT = { mapId: 'europe_1901', powers: POWERS };
const rules = (inactive_powers: Power[]): GameRules => ({
  ...defaultGameRules(),
  inactive_powers,
});

describe('Countries in play', () => {
  it('plays every country by default', () => {
    expect(defaultGameRules().inactive_powers).toEqual([]);
    expect(rulesProblem(rules([]), CONTEXT)).toBeNull();
  });

  it('summarises the countries that sit out', () => {
    const [chip] = ruleChips(rules(['ITALY', 'GERMANY']), CONTEXT);
    expect(chip.key).toBe('inactive_powers');
    expect(chip.label).toBe('2 countries');
    expect(chip.detail).toMatch(/^Italy, Germany sit out/);
  });

  it('refuses to leave out all but one country, any country being free to sit out', () => {
    // The host picks a country only in the waiting room, so none is locked in play here.
    expect(rulesProblem(rules(['FRANCE']), CONTEXT)).toBeNull();
    expect(rulesProblem(rules(['ENGLAND', 'GERMANY', 'ITALY']), CONTEXT)).toBe(
      'At least two countries must play.',
    );
    expect(rulesProblem(rules(['ENGLAND', 'GERMANY']), CONTEXT)).toBeNull();
  });

  it('ignores countries left out on another map', () => {
    expect(ruleChips(rules(['ATHENS']), CONTEXT)).toEqual([]);
    expect(rulesProblem(rules(['ATHENS', 'SPARTA']), CONTEXT)).toBeNull();
  });

  it('reads back only a list of distinct countries from storage', () => {
    expect(
      sanitizeGameRules({ inactive_powers: ['ITALY'] }).inactive_powers,
    ).toEqual(['ITALY']);
    for (const junk of ['ITALY', ['ITALY', 'ITALY'], [7], null]) {
      expect(
        sanitizeGameRules({ inactive_powers: junk }).inactive_powers,
      ).toEqual([]);
    }
  });

  it('toggles a country in and out', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <countriesOption.Control
        value={[]}
        onChange={onChange}
        rules={rules([])}
        context={CONTEXT}
      />,
    );
    expect(screen.getByTestId('country-in-play-FRANCE')).toBeEnabled();
    expect(screen.getByTestId('country-in-play-ITALY')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByTestId('country-in-play-ITALY'));
    expect(onChange).toHaveBeenLastCalledWith(['ITALY']);

    rerender(
      <countriesOption.Control
        value={['ITALY']}
        onChange={onChange}
        rules={rules(['ITALY'])}
        context={CONTEXT}
      />,
    );
    expect(screen.getByTestId('country-in-play-ITALY')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // A second country keeps the map's order.
    fireEvent.click(screen.getByTestId('country-in-play-GERMANY'));
    expect(onChange).toHaveBeenLastCalledWith(['GERMANY', 'ITALY']);
    fireEvent.click(screen.getByTestId('country-in-play-ITALY'));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
