import { ArrowLeft, RotateCcw, SlidersHorizontal, Upload } from 'lucide-react';
import type {
  TraceImageOptions,
  TraceImageResult,
} from '../../../utils/studio/traceImageCoastline';
import displayStyles from '../../header/DisplaySettings.module.css';
import historyStyles from '../../macro/HistoryTurnPanel.module.css';
import { Button } from '../../ui/Button';
import { CollapsibleSection } from '../../ui/CollapsibleSection';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import inspectorStyles from '../inspectors/StudioInspector.module.css';

export interface ImageTraceInspectorProps {
  fileName: string;
  options: TraceImageOptions;
  showOriginal: boolean;
  traced: TraceImageResult | null;
  onChangeOptions: (patch: Partial<TraceImageOptions>) => void;
  onToggleShowOriginal: () => void;
  onResetSeeds: () => void;
  onPickNewImage: () => void;
  onBackToWorld: () => void;
}

export function ImageTraceInspector({
  fileName,
  options,
  showOriginal,
  traced,
  onChangeOptions,
  onToggleShowOriginal,
  onResetSeeds,
  onPickNewImage,
  onBackToWorld,
}: ImageTraceInspectorProps) {
  return (
    <div
      className={`${historyStyles.historyScrollPanel} ${scrollbarStyles.thin}`}
      data-testid="image-trace-inspector"
    >
      <CollapsibleSection
        title="Image Trace"
        icon={
          <span className={inspectorStyles.sectionTitleIcon} aria-hidden="true">
            <SlidersHorizontal size={14} />
          </span>
        }
        collapsible={false}
        className={`${historyStyles.historyCollapsibleSection} ${inspectorStyles.step2Section} ${inspectorStyles.lastSection}`}
        headerClassName={`${historyStyles.historySectionHeader} ${inspectorStyles.step2SectionHeader}`}
      >
        <div
          className={`${inspectorStyles.sectionCardInner} ${inspectorStyles.step2Controls}`}
        >
          <p className={inspectorStyles.mutedHint} style={{ margin: 0 }}>
            <strong>{fileName}</strong>
            {traced
              ? ` · ${traced.landCount} landmass${traced.landCount === 1 ? '' : 'es'}, ${traced.lakeCount} lake${traced.lakeCount === 1 ? '' : 's'}`
              : ''}
          </p>

          <div style={{ display: 'flex', gap: '8px' }}>
            <Button size="sm" variant="secondary" onClick={onPickNewImage}>
              <Upload size={13} aria-hidden="true" />
              Replace
            </Button>
            <Button size="sm" variant="secondary" onClick={onBackToWorld}>
              <ArrowLeft size={13} aria-hidden="true" />
              World Map
            </Button>
          </div>

          <div className={inspectorStyles.rangeRow}>
            <div className={inspectorStyles.rangeHeader}>
              <span>Water Tolerance</span>
              <span>{options.tolerance}</span>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              step={1}
              value={options.tolerance}
              onChange={(e) =>
                onChangeOptions({ tolerance: Number(e.target.value) })
              }
            />
          </div>

          <div className={inspectorStyles.rangeRow}>
            <div className={inspectorStyles.rangeHeader}>
              <span>Coast Smoothing</span>
              <span>{options.simplifyEps.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={3.5}
              step={0.1}
              value={options.simplifyEps}
              onChange={(e) =>
                onChangeOptions({ simplifyEps: Number(e.target.value) })
              }
            />
          </div>

          <div
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <label className={displayStyles.nativeControlRow}>
              <input
                type="checkbox"
                className={displayStyles.nativeControlInput}
                checked={options.connectedOnly}
                onChange={() =>
                  onChangeOptions({ connectedOnly: !options.connectedOnly })
                }
              />
              <span className={displayStyles.displayOptionText}>
                <span className={displayStyles.displayOptionName}>
                  Connected water only (flood-fill)
                </span>
              </span>
            </label>

            <label className={displayStyles.nativeControlRow}>
              <input
                type="checkbox"
                className={displayStyles.nativeControlInput}
                checked={options.invert}
                onChange={() => onChangeOptions({ invert: !options.invert })}
              />
              <span className={displayStyles.displayOptionText}>
                <span className={displayStyles.displayOptionName}>
                  Invert land &amp; water
                </span>
              </span>
            </label>

            <label className={displayStyles.nativeControlRow}>
              <input
                type="checkbox"
                className={displayStyles.nativeControlInput}
                checked={showOriginal}
                onChange={onToggleShowOriginal}
              />
              <span className={displayStyles.displayOptionText}>
                <span className={displayStyles.displayOptionName}>
                  Show original image overlay
                </span>
              </span>
            </label>
          </div>

          {options.seeds.length > 0 && (
            <Button size="sm" variant="secondary" onClick={onResetSeeds}>
              <RotateCcw size={13} aria-hidden="true" />
              Reset Water Points ({options.seeds.length})
            </Button>
          )}
        </div>
      </CollapsibleSection>
    </div>
  );
}
