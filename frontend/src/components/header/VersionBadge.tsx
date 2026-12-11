import { Check, ExternalLink, GitCommit } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { parseBuildRevision } from '../../utils/buildRevision';
import { copyText } from '../../utils/clipboard';
import { cx } from '../../utils/cx';
import styles from './VersionBadge.module.css';

interface VersionBadgeProps {
  className?: string;
  showExternalLink?: boolean;
  /** The build stamp; defaults to the one this build was made with. */
  stamp?: string;
}

export const VersionBadge: React.FC<VersionBadgeProps> = ({
  className = '',
  showExternalLink = true,
  stamp = typeof __COMMIT_HASH__ !== 'undefined' ? __COMMIT_HASH__ : undefined,
}) => {
  const [copyState, setCopyState] = useState<'copied' | 'failed' | null>(null);
  const copied = copyState === 'copied';
  const revision = parseBuildRevision(stamp);
  // The app only ever shows, announces or copies the short hash; the full one stays in the
  // GitHub link's URL (#712).
  const shown = revision.short;
  const commitUrl = revision.url;
  const linkTitle = revision.dirty
    ? `Built from local changes on top of commit ${revision.shortCommit}; view that commit on GitHub`
    : `View commit ${shown} on GitHub`;

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyText(shown);
    setCopyState(ok ? 'copied' : 'failed');
    setTimeout(() => setCopyState(null), 2000);
  };

  return (
    <div
      className={cx(styles.versionBadgeContainer, className)}
      title={`Build revision: ${shown}`}
    >
      <button
        type="button"
        className={styles.versionBadgeCopyBtn}
        onClick={handleCopy}
        aria-label={`Copy revision hash ${shown}`}
        title="Click to copy commit hash"
      >
        {copied ? (
          <Check size={11} className={styles.versionBadgeCheckIcon} />
        ) : (
          <GitCommit size={11} className={styles.versionBadgeCommitIcon} />
        )}
        <span className={styles.versionBadgeText}>
          {copied
            ? 'copied'
            : copyState === 'failed'
              ? 'copy failed'
              : `rev ${shown}`}
        </span>
      </button>

      {showExternalLink && commitUrl && (
        <a
          href={commitUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.versionBadgeLink}
          title={linkTitle}
          aria-label="View commit on GitHub"
        >
          <ExternalLink size={10} />
        </a>
      )}
    </div>
  );
};
