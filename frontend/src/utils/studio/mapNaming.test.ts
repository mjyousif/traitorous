import { describe, expect, it } from 'vitest';
import { makeAegeanDraft } from '../../test/studioDraftFixtures';
import { analyzeDraftClient } from './clientValidation';
import { isProvinceId, makePowerId } from './mapNaming';
import type { StudioDraft } from './studioTypes';

/** The draft with a nation added, and with some provinces renamed. */
function withNames(
  nation: { id: string; adjective: string },
  provinceNames: Record<string, string> = {},
): StudioDraft {
  const draft = makeAegeanDraft();
  const provinces = { ...draft.nodes.provinces };
  for (const [id, name] of Object.entries(provinceNames)) {
    provinces[id] = { ...provinces[id], name };
  }
  return {
    ...draft,
    nodes: {
      ...draft.nodes,
      provinces,
      powers: [
        ...draft.nodes.powers,
        { ...nation, name: nation.id, shortName: nation.id },
      ],
    },
  };
}

describe('mapNaming', () => {
  it('takes order words and short IDs like any other names', () => {
    const report = analyzeDraftClient(
      withNames({ id: 'USA', adjective: 'American' }, { ATH: 'Hold' }),
    );
    expect(report.errors).toEqual([]);
    expect(isProvinceId('VIA')).toBe(true);
    expect(isProvinceId('N01')).toBe(true);
    expect(isProvinceId('PA')).toBe(false);
    expect(isProvinceId('pär')).toBe(false);
  });

  it('flags names that mean two things', () => {
    const { nodes } = makeAegeanDraft();
    const report = analyzeDraftClient(
      withNames(
        { id: 'ATH', adjective: ` ${nodes.provinces.MAC.name}` },
        { COR: nodes.provinces.ATH.name.toLowerCase() },
      ),
    );
    expect(report.valid).toBe(false);
    expect(
      report.errors.map((e) => [e.code, e.provinceId ?? e.powerId]),
    ).toEqual([
      ['DUPLICATE_DATC_ALIAS', 'COR'],
      ['DUPLICATE_DATC_ALIAS', 'ATH'],
      ['DUPLICATE_DATC_ALIAS', 'ATH'],
    ]);
  });

  it('makes nation IDs the server accepts', () => {
    const taken = new Set(['ROM', 'NEW_EMPIRE', 'NEW_EMPIRE_2']);
    expect(makePowerId('USA', taken)).toBe('USA');
    expect(makePowerId(' Holy-Roman Empire! ', taken)).toBe(
      'HOLY_ROMAN_EMPIRE',
    );
    expect(makePowerId('New Empire', taken)).toBe('NEW_EMPIRE_3');
    expect(makePowerId('Rom', taken)).toBe('ROM_2');
    expect(makePowerId('X', taken)).toBe('N_X');
    expect(makePowerId('1st Rome', taken)).toBe('N_1ST_ROME');
    expect(makePowerId('Ελλάς', taken)).toBe('N_POWER');
    expect(makePowerId('A'.repeat(60), taken).length).toBeLessThanOrEqual(32);
  });
});
