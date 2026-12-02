import { ImageOff } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import {
  groupPortraitsByCountry,
  portraitIdFromUrl,
  portraitUrl,
} from '../../data/leaderPortraits';
import { loadOwnAvatarUrl, saveAccountPortrait } from '../../lib/portraits';
import { Button } from '../ui/Button';
import styles from './PortraitPicker.module.css';

interface PortraitPickerProps {
  /** Called after a portrait is saved or cleared, with the toast message. */
  onChanged: (message: string) => void;
}

export const PortraitPicker: React.FC<PortraitPickerProps> = ({
  onChanged,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadOwnAvatarUrl().then((url) => {
      if (!cancelled) setSelectedId(portraitIdFromUrl(url));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const choose = async (id: string | null, label: string) => {
    setSaving(true);
    setError(null);
    const res = await saveAccountPortrait(id);
    setSaving(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setSelectedId(id);
    onChanged(id ? `Portrait set to ${label}.` : 'Portrait removed.');
  };

  return (
    <section
      className={styles.picker}
      aria-label="Profile portrait"
      data-testid="portrait-picker"
    >
      <div className={styles.header}>
        <span className={styles.title}>Profile Portrait</span>
        {selectedId && (
          <Button
            variant="secondary"
            disabled={saving}
            onClick={() => choose(null, '')}
            data-testid="portrait-clear"
          >
            <ImageOff size={13} aria-hidden="true" />
            <span>Remove</span>
          </Button>
        )}
      </div>
      <div className={styles.scroll}>
        {groupPortraitsByCountry().map((group) => (
          <div key={group.country} className={styles.group}>
            <div className={styles.country}>{group.country}</div>
            <div className={styles.grid} role="radiogroup">
              {group.portraits.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={selectedId === p.id}
                  aria-label={`${p.name}, ${p.role}`}
                  title={`${p.name} (${p.role})`}
                  disabled={saving}
                  className={`${styles.option} ${selectedId === p.id ? styles.selected : ''}`}
                  data-testid={`portrait-option-${p.id}`}
                  onClick={() => choose(p.id, p.name)}
                >
                  <img
                    src={portraitUrl(p.id)}
                    alt=""
                    loading="lazy"
                    className={styles.img}
                  />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {error && (
        <div role="alert" className={styles.error}>
          {error}
        </div>
      )}
      <p className={styles.credit}>
        Public-domain photographs from{' '}
        <a
          href="https://commons.wikimedia.org/"
          target="_blank"
          rel="noreferrer"
        >
          Wikimedia Commons
        </a>
        . Credits are in <code>leaderPortraits.json</code>.
      </p>
    </section>
  );
};
