import { useState } from 'react';
import {
  computePolylabel,
  parseMultiPolygonPath,
} from '../../../utils/studio/polygonPaths';
import {
  buildClippedCoastPaths,
  COAST_OFFSETS,
  computeShorelineCoastAnchor,
  syncAutoCoastTags,
} from '../../../utils/studio/splitCoasts';
import { updateProvinceInDraft } from '../../../utils/studio/studioDraftMutations';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import styles from './StudioInspector.module.css';

export interface SplitCoastsFieldProps {
  provinceId: string;
  coasts: string[];
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { syncEdges?: boolean },
  ) => void;
}

/** Manages split-coast codes on a coastal province and auto-seeds initial fleet anchors. */
export function SplitCoastsField({
  provinceId,
  coasts,
  onCommitDraft,
}: SplitCoastsFieldProps) {
  const [newCoast, setNewCoast] = useState('');

  return (
    <div className={fieldStyles.field}>
      <label>Split Coasts (e.g. NC, SC, EC)</label>
      <div className={styles.chipList}>
        {coasts.map((c) => (
          <span key={c} className={styles.chip}>
            {c}
            <Button
              variant="ghost"
              size="sm"
              className={styles.chipRemove}
              aria-label={`Remove coast ${c}`}
              onClick={() =>
                onCommitDraft(
                  (prev) => {
                    const updated = updateProvinceInDraft(
                      prev,
                      provinceId,
                      (existing) => ({
                        coasts: existing.coasts.filter((x) => x !== c),
                      }),
                    );
                    const nextProvCoasts =
                      updated.nodes.provinces[provinceId]?.coasts ?? [];
                    const pStyle = prev.style.provinces[provinceId];
                    const nextCoasts = { ...(pStyle?.coasts ?? {}) };
                    delete nextCoasts[c];
                    const nextProvStyles = {
                      ...updated.style.provinces,
                      ...(pStyle && {
                        [provinceId]: {
                          ...pStyle,
                          coasts:
                            Object.keys(nextCoasts).length > 0
                              ? nextCoasts
                              : undefined,
                        },
                      }),
                    };
                    const geom = prev.geometry.provinces[provinceId];
                    const nextCoastPaths = geom?.path
                      ? buildClippedCoastPaths(
                          geom.path,
                          nextProvCoasts,
                          nextCoasts,
                        )
                      : {};
                    const nextGeomProvs = geom
                      ? {
                          ...updated.geometry.provinces,
                          [provinceId]: {
                            ...geom,
                            coastPaths:
                              Object.keys(nextCoastPaths).length > 0
                                ? nextCoastPaths
                                : undefined,
                          },
                        }
                      : updated.geometry.provinces;
                    return {
                      ...updated,
                      geometry: {
                        ...updated.geometry,
                        provinces: nextGeomProvs,
                      },
                      style: {
                        ...updated.style,
                        provinces: nextProvStyles,
                        coastTags: syncAutoCoastTags(
                          updated.style.coastTags,
                          updated.nodes.provinces,
                          nextProvStyles,
                        ),
                      },
                    };
                  },
                  { syncEdges: true },
                )
              }
            >
              ×
            </Button>
          </span>
        ))}
      </div>
      <div className={styles.row2}>
        <input
          maxLength={2}
          placeholder="NC"
          value={newCoast}
          onChange={(e) => setNewCoast(e.target.value.toUpperCase())}
        />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            const code = newCoast.trim().toUpperCase();
            if (!/^[A-Z]{2}$/.test(code) || coasts.includes(code)) return;
            onCommitDraft(
              (prev) => {
                const updated = updateProvinceInDraft(
                  prev,
                  provinceId,
                  (existing) => ({ coasts: [...existing.coasts, code] }),
                );
                const nextProvCoasts =
                  updated.nodes.provinces[provinceId]?.coasts ?? [];
                const pStyle = prev.style.provinces[provinceId];
                const geom = prev.geometry.provinces[provinceId];
                const pos = prev.nodePositions[provinceId] ?? {
                  x: 100,
                  y: 100,
                };
                const [ux, uy] = pStyle?.unit ?? [pos.x, pos.y];
                const [dx, dy] = COAST_OFFSETS[code] ?? [14, -10];
                const primaryRing = geom?.path
                  ? parseMultiPolygonPath(geom.path)[0]
                  : undefined;
                const seededAnchor: [number, number] =
                  pStyle?.coasts?.[code] ??
                  (primaryRing
                    ? computeShorelineCoastAnchor(
                        primaryRing,
                        computePolylabel(primaryRing),
                        code,
                        [],
                      )
                    : [Math.round(ux + dx), Math.round(uy + dy)]);
                const nextCoasts = {
                  ...(pStyle?.coasts ?? {}),
                  [code]: seededAnchor,
                };
                const nextProvStyles = {
                  ...updated.style.provinces,
                  [provinceId]: {
                    ...(pStyle ?? { unit: [ux, uy] }),
                    coasts: nextCoasts,
                  },
                };
                const nextCoastPaths = geom?.path
                  ? buildClippedCoastPaths(
                      geom.path,
                      nextProvCoasts,
                      nextCoasts,
                    )
                  : {};
                const nextGeomProvs = geom
                  ? {
                      ...updated.geometry.provinces,
                      [provinceId]: {
                        ...geom,
                        coastPaths:
                          Object.keys(nextCoastPaths).length > 0
                            ? nextCoastPaths
                            : undefined,
                      },
                    }
                  : updated.geometry.provinces;
                return {
                  ...updated,
                  geometry: {
                    ...updated.geometry,
                    provinces: nextGeomProvs,
                  },
                  style: {
                    ...updated.style,
                    provinces: nextProvStyles,
                    coastTags: syncAutoCoastTags(
                      updated.style.coastTags,
                      updated.nodes.provinces,
                      nextProvStyles,
                    ),
                  },
                };
              },
              { syncEdges: true },
            );
            setNewCoast('');
          }}
        >
          Add Coast
        </Button>
      </div>
    </div>
  );
}
