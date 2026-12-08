import type { ValidationIssue } from '../../types/diplomacy';

/** Issues of one kind, shown as one line: what is wrong and where. */
export interface IssueGroup {
  code: string;
  title: string;
  severity: ValidationIssue['severity'];
  issues: ValidationIssue[];
}

const RANK: Record<ValidationIssue['severity'], number> = {
  error: 0,
  warning: 1,
  info: 2,
};

/**
 * The sanity check's issues grouped by kind (#504), so three units with no order read as one line
 * ("Paris, Marseilles and Brest") rather than three cards. Errors first, then warnings, then
 * notes, each group in the order its first issue came.
 */
export function groupIssues(issues: readonly ValidationIssue[]): IssueGroup[] {
  const groups = new Map<string, IssueGroup>();
  for (const issue of issues) {
    const key = `${issue.severity}|${issue.code}`;
    const group = groups.get(key);
    if (group) group.issues.push(issue);
    else
      groups.set(key, {
        code: issue.code,
        title: issue.title,
        severity: issue.severity,
        issues: [issue],
      });
  }
  return [...groups.values()].sort(
    (a, b) => RANK[a.severity] - RANK[b.severity],
  );
}

/** "Paris", "Paris and Brest", "Paris, Marseilles and Brest". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** The modal's title: plain, and a question. */
export function sanityTitle(issues: readonly ValidationIssue[]): string {
  const errors = issues.some((i) => i.severity === 'error');
  const n = issues.length;
  const noun = errors ? 'problem' : 'warning';
  return `Finalize with ${n} ${noun}${n === 1 ? '' : 's'}?`;
}
