import { ArrowRight, BoxSelect, Globe } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MapCropSource } from '../../../types/mapPack';
import type { CameraPosition } from '../../../utils/displayPrefs';
import type { StudioMapPalette } from '../../../utils/studio/studioMapPalette';
import { buildCropSource } from '../../../utils/studio/worldCrop/cropSource';
import { loadNaturalEarthBundle } from '../../../utils/studio/worldCrop/naturalEarthLoader';
import { buildCroppedSilhouette } from '../../../utils/studio/worldCrop/silhouetteGeometry';
import {
  type CroppedSilhouette,
  DEFAULT_BBOX,
  type GeoBBox,
  type GeoJsonFeatureCollection,
} from '../../../utils/studio/worldCrop/types';
import type { ScrollAction } from '../../../utils/wheelIntent';
import { Button } from '../../ui/Button';
import { SidebarResizeHandle } from '../../ui/SidebarResizeHandle';
import { StudioRightSidebar } from '../StudioRightSidebar';
import { useNaturalEarthData } from './useNaturalEarthData';
import styles from './WorldCropWorkspace.module.css';
import { WorldSelectInspector } from './WorldSelectInspector';
import {
  type WorldInteractionMode,
  WorldSelectorCanvas,
} from './WorldSelectorCanvas';

export interface WorldCropHandoffPayload {
  silhouette: CroppedSilhouette;
  crop: MapCropSource;
}

export interface WorldCropWorkspaceProps {
  active?: boolean;
  hasActiveDraft?: boolean;
  compact?: boolean;
  cameraPosition?: CameraPosition;
  scrollAction?: ScrollAction;
  palette?: StudioMapPalette;
  rightSidebarCollapsed?: boolean;
  onToggleRightSidebar?: () => void;
  rightSidebarWidth?: number;
  onChangeRightSidebarWidth?: (width: number) => void;
  onReturnToDraft?: () => void;
  triggerToast: (msg: string) => void;
  onHandoffToStudio: (
    payload: WorldCropHandoffPayload,
    event: React.MouseEvent,
  ) => void;
}

const DEFAULT_MAX_VERTICES = 3600;

/**
 * Step 1 of Map Studio: pick a region of the world on the fast 1:50m preview,
 * then hand its locked coastline and reference guides straight into `Provinces`.
 */
export function WorldCropWorkspace({
  active = true,
  hasActiveDraft = false,
  compact = false,
  cameraPosition = 'top-left',
  scrollAction = 'auto',
  palette,
  rightSidebarCollapsed = false,
  onToggleRightSidebar = () => {},
  rightSidebarWidth = 340,
  onChangeRightSidebarWidth,
  onReturnToDraft,
  triggerToast,
  onHandoffToStudio,
}: WorldCropWorkspaceProps) {
  const [interactionMode, setInteractionMode] =
    useState<WorldInteractionMode>('pan');
  const [bbox, setBBox] = useState<GeoBBox>(DEFAULT_BBOX);
  const [focusRequest, setFocusRequest] = useState<{
    bbox: GeoBBox;
    seq: number;
  } | null>(null);
  const [mobileCollapsed, setMobileCollapsed] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [highDetail, setHighDetail] = useState(false);
  const [detailData, setDetailData] = useState<{
    land: GeoJsonFeatureCollection;
    lakes: GeoJsonFeatureCollection | null;
  } | null>(null);
  const [, setResizing] = useState(false);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const effectiveCameraPosition: CameraPosition =
    cameraPosition === 'hidden' ? 'top-left' : cameraPosition;

  const previewData = useNaturalEarthData({
    resolution: '110m',
    loadRivers: false,
    loadBorders: false,
    loadAdmin1: false,
    loadGlaciated: false,
  });

  // Lazily fetch 1:50m land & lakes once the user zooms in past the LOD threshold.
  useEffect(() => {
    if (!highDetail || detailData) return;
    let cancelled = false;
    loadNaturalEarthBundle('50m', {
      loadRivers: false,
      loadBorders: false,
      loadAdmin1: false,
      loadGlaciated: false,
    })
      .then((bundle) => {
        if (cancelled) return;
        setDetailData({ land: bundle.land, lakes: bundle.lakes });
      })
      .catch(() => {
        // Keep showing 1:110m if the higher-detail preview fails to load.
      });
    return () => {
      cancelled = true;
    };
  }, [highDetail, detailData]);

  // Photoshop-style tool shortcuts: H = Pan Map, M / C = Select Map Region.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'h') {
        setInteractionMode('pan');
      } else if (key === 'm' || key === 'c') {
        setInteractionMode('select-region');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);

  const showHighDetail = highDetail && detailData !== null;

  const handleContinueToProvinces = async (event: React.MouseEvent) => {
    if (bbox.maxLon <= bbox.minLon || bbox.maxLat <= bbox.minLat) {
      triggerToast('Bounding box max values must exceed min values.');
      return;
    }
    setGenerating(true);
    try {
      const bundle = await loadNaturalEarthBundle('50m', {
        loadRivers: true,
        loadBorders: true,
        loadAdmin1: true,
        loadGlaciated: false,
      });
      const built = buildCroppedSilhouette({
        bbox,
        projection: 'equirectangular',
        resolution: '50m',
        landData: bundle.land,
        lakesData: bundle.lakes,
        riversData: bundle.rivers,
        bordersData: bundle.borders,
        admin1Data: bundle.admin1,
        glaciatedData: bundle.glaciated,
        maxVertices: DEFAULT_MAX_VERTICES,
      });
      const crop = buildCropSource(built, DEFAULT_MAX_VERTICES, {
        rivers: true,
        borders: true,
        admin1: true,
        glaciated: false,
      });
      onHandoffToStudio({ silhouette: built, crop }, event);
    } catch (err) {
      triggerToast(
        err instanceof Error
          ? err.message
          : 'Failed to load vector data for selected region.',
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      ref={workspaceRef}
      className={styles.workspace}
      data-testid="world-crop-workspace"
    >
      <WorldSelectorCanvas
        landData={showHighDetail ? detailData.land : previewData.land}
        lakesData={showHighDetail ? detailData.lakes : previewData.lakes}
        resolution={showHighDetail ? '50m' : '110m'}
        loading={previewData.loading || generating}
        error={previewData.error}
        interactionMode={interactionMode}
        onChangeInteractionMode={setInteractionMode}
        compact={compact}
        cameraPosition={effectiveCameraPosition}
        scrollAction={scrollAction}
        rightSidebarCollapsed={rightSidebarCollapsed}
        onToggleRightSidebar={onToggleRightSidebar}
        bbox={bbox}
        onChangeBBox={setBBox}
        focusRequest={focusRequest}
        onDetailChange={setHighDetail}
        palette={palette}
      />

      {!compact && !rightSidebarCollapsed && onChangeRightSidebarWidth && (
        <SidebarResizeHandle
          side="right"
          width={rightSidebarWidth}
          otherOccupiedWidth={0}
          getWorkspaceWidth={() => workspaceRef.current?.clientWidth ?? 0}
          onWidthChange={onChangeRightSidebarWidth}
          onResizeStateChange={setResizing}
        />
      )}

      <StudioRightSidebar
        prefix="Step 1"
        title="World Crop"
        description={
          <>
            <span>Frame the part of the world your map will cover.</span>
            <span>
              Pick a region preset below, or click the{' '}
              <strong>select tool</strong>{' '}
              <BoxSelect
                size={12}
                aria-hidden="true"
                style={{
                  display: 'inline',
                  verticalAlign: '-2px',
                  margin: '0 2px',
                }}
              />{' '}
              in the zoom bar to create custom bounds on the map.
            </span>
          </>
        }
        icon={<Globe size={13} />}
        collapsed={rightSidebarCollapsed}
        onToggleCollapse={onToggleRightSidebar}
        mobileCollapsed={mobileCollapsed}
        onToggleMobileCollapse={() => setMobileCollapsed((v) => !v)}
        cameraPosition={effectiveCameraPosition}
        compact={compact}
        testId="world-crop-sidebar"
        footer={
          <>
            <Button
              variant="primary"
              size="footer"
              disabled={!previewData.land || generating || previewData.loading}
              data-testid="world-generate-silhouette-btn"
              onClick={(event) => void handleContinueToProvinces(event)}
            >
              <span>
                {previewData.loading || generating
                  ? 'Loading vector data…'
                  : 'Next Step'}
              </span>
              {!previewData.loading && !generating && (
                <ArrowRight size={15} aria-hidden="true" />
              )}
            </Button>
            {hasActiveDraft && onReturnToDraft && (
              <Button
                size="sm"
                variant="secondary"
                fullWidth
                data-testid="world-return-provinces-btn"
                onClick={onReturnToDraft}
              >
                <span>Return to Current Draft</span>
              </Button>
            )}
          </>
        }
      >
        <WorldSelectInspector
          bbox={bbox}
          onSelectPreset={(nextBBox) => {
            setBBox(nextBBox);
            setFocusRequest((prev) => ({
              bbox: nextBBox,
              seq: (prev?.seq ?? 0) + 1,
            }));
          }}
        />
      </StudioRightSidebar>
    </div>
  );
}
