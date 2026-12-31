// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { withTerritoryNames } from '../../../data/provinceAbbreviations';
import { ZoomScaleContext } from '../../pieces/pieceScale';
import type { ProvinceInfo, ProvinceType } from '../../../types/diplomacy';
import { MapNamesLayer } from './MapNamesLayer';

const info = (id: string, name: string, type: ProvinceType): ProvinceInfo => ({
  id,
  name,
  type,
  is_supply_center: false,
  home_power: null,
  coasts: [],
  army_adj: [],
  fleet_adj: {},
});

const PROVINCES = {
  PAR: info('PAR', 'Paris', 'LAND'),
  NTH: info('NTH', 'North Sea', 'SEA'),
  ENG: info('ENG', 'English Channel', 'SEA'),
  SWI: info('SWI', 'Switzerland', 'IMPASSABLE'),
};

function lines(provinces: Record<string, ProvinceInfo>, zoomScale = 1) {
  const { container } = render(
    <svg>
      <ZoomScaleContext.Provider value={zoomScale}>
        <MapNamesLayer provinces={provinces} />
      </ZoomScaleContext.Provider>
    </svg>,
  );
  return container;
}

const texts = (root: Element) =>
  [...root.querySelectorAll('text')].map((t) => t.textContent);

describe('MapNamesLayer', () => {
  it('draws land and sea names from the province table, and leaves impassable terrain unnamed', () => {
    const shown = texts(lines(PROVINCES));
    expect(shown).toContain('Paris');
    expect(shown).toContain('NORTH SEA');
    expect(shown.join(' ')).not.toContain('Switzerland');
  });

  it('breaks a two-word sea name over two lines', () => {
    const root = lines(PROVINCES);
    const channel = [...root.querySelectorAll('text')].filter((t) =>
      ['ENGLISH', 'CHANNEL'].includes(t.textContent ?? ''),
    );
    expect(channel.map((t) => t.textContent)).toEqual(['ENGLISH', 'CHANNEL']);
    expect(channel.map((t) => t.getAttribute('font-size'))).toEqual([
      '10.8',
      '10.8',
    ]);
  });

  it('sets a sea in italic capitals and land in bold', () => {
    const root = lines(PROVINCES);
    const find = (label: string) =>
      [...root.querySelectorAll('text')].find((t) => t.textContent === label)!;
    expect(find('NORTH SEA').getAttribute('font-style')).toBe('italic');
    expect(find('Paris').getAttribute('font-weight')).toBe('700');
  });

  it('follows the abbreviation setting for seas as for land, on one line', () => {
    const shown = texts(lines(withTerritoryNames(PROVINCES, 'abbreviated')));
    expect(shown).toEqual(expect.arrayContaining(['PAR', 'NTH', 'ENG']));
    expect(shown).not.toContain('ENGLISH');
  });

  it('sets every sea abbreviation at one size', () => {
    const seas = {
      ...PROVINCES,
      HEL: info('HEL', 'Helgoland Bight', 'SEA'),
      BOT: info('BOT', 'Gulf of Bothnia', 'SEA'),
    };
    const sizeOf = (root: Element, label: string) =>
      [...root.querySelectorAll('text')]
        .find((t) => t.textContent === label)
        ?.getAttribute('font-size');

    const short = lines(withTerritoryNames(seas, 'abbreviated'));
    const nth = sizeOf(short, 'NTH');
    expect(nth).toBeTruthy();
    expect(['HEL', 'BOT', 'ENG'].map((code) => sizeOf(short, code))).toEqual([
      nth,
      nth,
      nth,
    ]);
  });

  it('shifts only the abbreviation of a name that has an abbreviation offset', () => {
    const table = { ALB: info('ALB', 'Albania', 'LAND') };
    const groupOf = (root: Element, label: string) =>
      [...root.querySelectorAll('text')]
        .find((t) => t.textContent === label)
        ?.parentElement?.getAttribute('transform');
    const origin = (transform: string | null | undefined) =>
      (transform?.match(/translate\(([-\d.]+), ([-\d.]+)\)/) ?? [])
        .slice(1)
        .map(Number);

    const [fx, fy] = origin(groupOf(lines(table), 'Albania'));
    const [ax, ay] = origin(
      groupOf(lines(withTerritoryNames(table, 'abbreviated')), 'ALB'),
    );
    expect(ax).toBeCloseTo(fx - 2.5);
    expect(ay).toBeCloseTo(fy - 2.5);
  });

  it('turns only the abbreviation of a name that has an abbreviation angle', () => {
    const table = { CON: info('CON', 'Constantinople', 'LAND') };
    const angleOf = (root: Element, label: string) =>
      Number(
        [...root.querySelectorAll('text')]
          .find((t) => t.textContent === label)
          ?.parentElement?.getAttribute('transform')
          ?.match(/rotate\(([-\d.]+)\)/)?.[1],
      );

    const full = angleOf(lines(table), 'Constantinople');
    const code = angleOf(
      lines(withTerritoryNames(table, 'abbreviated')),
      'CON',
    );
    expect(code).not.toBe(full);
    expect(code).toBe(full + 15);
  });

  it('shrinks text on zoom-in while keeping the label anchor and angle', () => {
    const table = { CON: info('CON', 'Constantinople', 'LAND') };
    const groupOf = (root: Element) =>
      [...root.querySelectorAll('text')]
        .find((t) => t.textContent === 'Constantinople')
        ?.parentElement;
    const normal = groupOf(lines(table))?.getAttribute('transform') ?? '';
    const zoomed = groupOf(lines(table, 2 ** -0.35))?.getAttribute('transform') ?? '';

    expect(normal).toContain('translate(');
    expect(normal).toContain('rotate(');
    expect(normal).not.toContain('scale(');
    expect(zoomed).toContain(normal);
    expect(zoomed).toMatch(/scale\(0\.7578/);
  });

  it('keeps coast tags', () => {
    const { container } = render(
      <svg>
        <MapNamesLayer provinces={PROVINCES} />
      </svg>,
    );
    expect(
      texts(container).filter((t) => ['NC', 'SC', 'EC'].includes(t ?? '')),
    ).toHaveLength(6);
  });
});
