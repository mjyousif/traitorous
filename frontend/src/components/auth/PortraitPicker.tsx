import { Check, ChevronDown, ChevronUp, ImageOff } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import {
  groupPortraitsByCountry,
  LEADER_PORTRAITS,
  portraitIdFromUrl,
  portraitUrl,
} from '../../data/leaderPortraits';
import { loadOwnAvatarUrl, saveAccountPortrait } from '../../lib/portraits';
import { cx } from '../../utils/cx';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import styles from './PortraitPicker.module.css';

interface PortraitPickerProps {
  /** Controlled portrait id when the parent already loaded the user's avatar. */
  selectedId?: string | null;
  /** Called after a portrait is saved or cleared, with toast text and new avatar URL. */
  onChanged: (message: string, avatarUrl: string | null) => void;
  /** Hide the gallery behind a "Change portrait" toggle (closed by default). */
  collapsible?: boolean;
  /** Hide the section heading when rendered inside a modal that already has a title. */
  hideTitle?: boolean;
}

export const PortraitPicker: React.FC<PortraitPickerProps> = ({
  selectedId: controlledId,
  onChanged,
  collapsible = false,
  hideTitle = false,
}) => {
  const [expanded, setExpanded] = useState(!collapsible);
  const isControlled = controlledId !== undefined;
  const [uncontrolledId, setUncontrolledId] = useState<string | null>(null);
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [savingId, setSavingId] = useState<string | null>(null);
  const saving = savingId !== null;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isControlled) return;
    let cancelled = false;
    loadOwnAvatarUrl().then((url) => {
      if (!cancelled) setUncontrolledId(portraitIdFromUrl(url));
    });
    return () => {
      cancelled = true;
    };
  }, [isControlled]);

  const selectedId = isControlled ? controlledId : uncontrolledId;
  const groups = groupPortraitsByCountry();
  const visibleGroups =
    countryFilter === 'ALL'
      ? groups
      : groups.filter((g) => g.country === countryFilter);
  const selectedPortrait = selectedId
    ? (LEADER_PORTRAITS.find((p) => p.id === selectedId) ?? null)
    : null;

  const choose = async (id: string | null, label: string) => {
    setSavingId(id ?? '__clear__');
    setError(null);
    const res = await saveAccountPortrait(id);
    setSavingId(null);
    if (res.error) {
      setError(res.error);
      return;
    }
    if (!isControlled) setUncontrolledId(id);
    onChanged(
      id ? `Portrait set to ${label}.` : 'Portrait removed.',
      res.avatarUrl,
    );
  };

  return (
    <section
      className={styles.picker}
      aria-label="Profile portrait"
      data-testid="portrait-picker"
    >
      <div className={styles.header}>
        <div>
          {!hideTitle && <h2 className={styles.title}>Profile Portrait</h2>}
          <p className={styles.subtitle}>
            Choose a public-domain WWI leader or commander shown on your profile
            and in search.
          </p>
        </div>
        <div className={styles.headerActions}>
          {collapsible && (
            <Button
              variant="secondary"
              size="sm"
              aria-expanded={expanded}
              aria-controls="portrait-gallery"
              onClick={() => setExpanded((v) => !v)}
              data-testid="portrait-toggle"
            >
              {expanded ? (
                <ChevronUp size={13} aria-hidden="true" />
              ) : (
                <ChevronDown size={13} aria-hidden="true" />
              )}
              <span>{expanded ? 'Hide Portraits' : 'Change Portrait'}</span>
            </Button>
          )}
          {selectedId && (
            <Button
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={() => choose(null, '')}
              data-testid="portrait-clear"
            >
              {savingId === '__clear__' ? (
                <Spinner size={13} />
              ) : (
                <ImageOff size={13} aria-hidden="true" />
              )}
              <span>
                {savingId === '__clear__' ? 'Removing...' : 'Remove Portrait'}
              </span>
            </Button>
          )}
        </div>
      </div>

      {collapsible && selectedPortrait && !expanded && (
        <div className={styles.currentRow} data-testid="portrait-current">
          <img
            src={portraitUrl(selectedPortrait.id)}
            alt=""
            className={styles.currentImg}
          />
          <div className={styles.caption}>
            <span className={styles.leaderName}>{selectedPortrait.name}</span>
            <span className={styles.leaderRole}>{selectedPortrait.role}</span>
          </div>
        </div>
      )}

      {expanded && (
        <div id="portrait-gallery" className={styles.gallery}>
          <div
            className={styles.filterBar}
            role="group"
            aria-label="Filter portraits by nation"
          >
            <button
              type="button"
              className={cx(
                styles.filterPill,
                countryFilter === 'ALL' && styles.filterPillActive,
              )}
              aria-pressed={countryFilter === 'ALL'}
              onClick={() => setCountryFilter('ALL')}
              data-testid="portrait-filter-ALL"
            >
              All ({LEADER_PORTRAITS.length})
            </button>
            {groups.map((g) => (
              <button
                key={g.country}
                type="button"
                className={cx(
                  styles.filterPill,
                  countryFilter === g.country && styles.filterPillActive,
                )}
                aria-pressed={countryFilter === g.country}
                onClick={() => setCountryFilter(g.country)}
                data-testid={`portrait-filter-${g.country}`}
              >
                {g.country}
              </button>
            ))}
          </div>

          <div className={styles.groups}>
            {visibleGroups.map((group) => (
              <div key={group.country} className={styles.group}>
                <div className={styles.country}>{group.country}</div>
                <div className={styles.grid} role="radiogroup">
                  {group.portraits.map((p) => {
                    const isSelected = selectedId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        aria-label={`${p.name}, ${p.role}`}
                        disabled={saving}
                        className={cx(
                          styles.option,
                          isSelected && styles.selected,
                        )}
                        data-testid={`portrait-option-${p.id}`}
                        onClick={() => choose(p.id, p.name)}
                      >
                        <div className={styles.thumbWrap}>
                          <img
                            src={portraitUrl(p.id)}
                            alt=""
                            loading="lazy"
                            className={styles.img}
                          />
                          {(isSelected || savingId === p.id) && (
                            <span
                              className={styles.selectedBadge}
                              aria-hidden="true"
                            >
                              {savingId === p.id ? (
                                <Spinner size={12} />
                              ) : (
                                <Check size={12} strokeWidth={3} />
                              )}
                            </span>
                          )}
                        </div>
                        <div className={styles.caption}>
                          <span className={styles.leaderName}>{p.name}</span>
                          <span className={styles.leaderRole}>{p.role}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className={styles.error}>
          {error}
        </div>
      )}

      <div className={styles.footerCredits}>
        {selectedPortrait && (
          <p
            className={styles.selectedAttribution}
            data-testid="portrait-credit"
          >
            Selected: <strong>{selectedPortrait.name}</strong> —{' '}
            {selectedPortrait.author || 'Unknown author'} (
            {selectedPortrait.license}) ·{' '}
            <a
              href={selectedPortrait.source_url}
              target="_blank"
              rel="noreferrer"
            >
              Source on Wikimedia Commons
            </a>
          </p>
        )}
        <p className={styles.credit}>
          All portraits are public-domain or CC0 photographs from{' '}
          <a
            href="https://commons.wikimedia.org/"
            target="_blank"
            rel="noreferrer"
          >
            Wikimedia Commons
          </a>
          .
        </p>
      </div>
    </section>
  );
};
