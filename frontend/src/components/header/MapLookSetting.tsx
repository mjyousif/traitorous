import { useMapPack } from '../../map/mapPackStore';
import { resolveSkin } from '../../map/mapSkins';
import type { DisplayPrefs } from '../../utils/displayPrefs';
import styles from './DisplaySettings.module.css';

interface MapLookSettingProps {
  prefs: DisplayPrefs;
  onChange: (change: Partial<DisplayPrefs>) => void;
}

/**
 * The looks the open map offers (its manifest's `skins`). The choice is kept per map, so
 * picking a look here leaves every other map's look alone. Hidden when the map has one look.
 */
export function MapLookSetting({ prefs, onChange }: MapLookSettingProps) {
  const { manifest } = useMapPack();
  const skins = manifest.skins ?? [];
  if (skins.length < 2) return null;

  const current = resolveSkin(manifest, prefs.mapLooks[manifest.id])?.id;

  return (
    <fieldset
      className={styles.displaySettingsGroup}
      data-testid="display-map-look"
    >
      <legend>Map look</legend>
      <div className={styles.nativeControlList}>
        {skins.map((skin) => (
          <label key={skin.id} className={styles.nativeControlRow}>
            <input
              type="radio"
              name="display-map-look"
              className={styles.nativeControlInput}
              checked={current === skin.id}
              onChange={() =>
                onChange({
                  mapLooks: { ...prefs.mapLooks, [manifest.id]: skin.id },
                })
              }
              data-testid={`display-map-look-${skin.id}`}
            />
            <span className={styles.displayOptionText}>
              <span className={styles.displayOptionName}>{skin.name}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
