// What the version badge shows and links to. The deploy scripts stamp a build with the commit
// it came from (scripts/check_deploy_tree.py), after checking the tree is clean and the commit
// is on GitHub, so the link is where AGPL-3.0 section 13's source offer lives. An emergency
// deploy with --allow-dirty is stamped "<sha>-dirty": its source is not exactly that commit, so
// the badge says so and links to the commit it was built on.

export const DIRTY_SUFFIX = '-dirty';
const REPO_URL = 'https://github.com/mjyousif/traitorous';

export interface BuildRevision {
  /** The stamp as built, e.g. "abc1234" or "abc1234-dirty". */
  label: string;
  /** The commit part of the stamp. */
  commit: string;
  /** The build carried changes that are not in `commit`. */
  dirty: boolean;
  /** The commit on GitHub, or undefined when the build names no commit. */
  url?: string;
}

export function parseBuildRevision(
  stamp: string | undefined | null,
): BuildRevision {
  const label = stamp?.trim() || 'dev';
  const dirty = label.endsWith(DIRTY_SUFFIX);
  const commit = dirty ? label.slice(0, -DIRTY_SUFFIX.length) : label;
  const isCommit = /^[0-9a-f]{4,40}$/i.test(commit);
  return {
    label,
    commit,
    dirty,
    url: isCommit ? `${REPO_URL}/commit/${commit}` : undefined,
  };
}
