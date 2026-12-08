import { describe, expect, it } from 'vitest';
import type { ValidationIssue } from '../../types/diplomacy';
import { groupIssues, listNames, sanityTitle } from './sanityGroups';

const issue = (
  id: string,
  code: string,
  severity: ValidationIssue['severity'],
  province: string,
): ValidationIssue =>
  ({
    id,
    code,
    severity,
    title: code === 'UNASSIGNED_UNIT' ? 'No order' : 'Illegal move',
    message: `${province} message`,
    provinces: [province],
    unit_ids: [],
    power: 'FRANCE',
  }) as unknown as ValidationIssue;

describe('sanity check grouping', () => {
  it('puts issues of one kind on one line, errors first', () => {
    const groups = groupIssues([
      issue('1', 'UNASSIGNED_UNIT', 'warning', 'PAR'),
      issue('2', 'ILLEGAL_MOVE', 'error', 'BRE'),
      issue('3', 'UNASSIGNED_UNIT', 'warning', 'MAR'),
    ]);
    expect(groups.map((g) => [g.code, g.issues.length])).toEqual([
      ['ILLEGAL_MOVE', 1],
      ['UNASSIGNED_UNIT', 2],
    ]);
  });

  it('lists places the way a sentence would', () => {
    expect(listNames(['Paris'])).toBe('Paris');
    expect(listNames(['Paris', 'Brest'])).toBe('Paris and Brest');
    expect(listNames(['Paris', 'Marseilles', 'Brest'])).toBe(
      'Paris, Marseilles and Brest',
    );
  });

  it('asks a plain question, naming problems only when an order is illegal', () => {
    expect(sanityTitle([issue('1', 'UNASSIGNED_UNIT', 'warning', 'PAR')])).toBe(
      'Finalize with 1 warning?',
    );
    expect(
      sanityTitle([
        issue('1', 'UNASSIGNED_UNIT', 'warning', 'PAR'),
        issue('2', 'ILLEGAL_MOVE', 'error', 'BRE'),
      ]),
    ).toBe('Finalize with 2 problems?');
  });
});
