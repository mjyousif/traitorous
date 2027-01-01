import type { LoadedMapPack } from '../../types/mapPack';
import type {
  BorderOverlapMode,
  MapValidationReport,
  StudioDraft,
  StudioLayerVisibility,
  StudioReferenceUnderlayVisibility,
  StudioStage,
  StudioTool,
} from '../../utils/studio/studioTypes';
import type { LockedSilhouetteData } from '../../utils/studio/worldCrop/types';
import { NationsInspector } from './inspectors/NationsInspector';
import { ProvincesInspector } from './inspectors/ProvincesInspector';
import { PublishInspector } from './inspectors/PublishInspector';
import { StyleInspector } from './inspectors/StyleInspector';

export interface StudioStageInspectorProps {
  stage: StudioStage;
  draft: StudioDraft;
  liveMapPack: LoadedMapPack;
  clientReport: MapValidationReport;
  serverReport: MapValidationReport | null;
  validating: boolean;
  publishing: boolean;
  loadingMap: boolean;
  isSignedIn: boolean;
  rulesChanged: boolean;
  tool: StudioTool;
  onChangeTool: (next: StudioTool) => void;
  overlapMode: BorderOverlapMode;
  onChangeOverlapMode: (next: BorderOverlapMode) => void;
  straightToggle: boolean;
  onToggleStraight: () => void;
  anchorCount: number;
  onUndoPoint: () => void;
  onCloseLoop: () => void;
  onCancelLoop: () => void;
  underlays: StudioReferenceUnderlayVisibility;
  onToggleUnderlay: (key: keyof StudioReferenceUnderlayVisibility) => void;
  layers?: StudioLayerVisibility;
  onToggleLayer?: (key: keyof StudioLayerVisibility) => void;
  hideSmallIslands?: boolean;
  onToggleHideSmallIslands?: () => void;
  hasReferenceImage?: boolean;
  showReferenceImage?: boolean;
  onToggleReferenceImage?: () => void;
  selectedProvinceId: string | null;
  onSelectProvince: (id: string | null) => void;
  highlightedProvinceIds: string[];
  onHighlightProvinces: (ids: string[]) => void;
  onRemoveProvince: (id: string) => void;
  onConnectEdge: (fromId: string, toId: string) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: {
      recordUndo?: boolean;
      syncEdges?: boolean;
      coalesceKey?: string;
    },
  ) => void;
  onForkVersion: () => void;
  onValidateServer: () => void;
  onPlaytest: () => void;
  onPublish: () => void;
  onUnpublish: () => void;
  onHostMatch: () => void;
  onDelete: () => void;
  onNavigateStage: (stage: StudioStage) => void;
  silhouetteOverride?: LockedSilhouetteData | null;
  triggerToast: (msg: string) => void;
}

export function StudioStageInspector(props: StudioStageInspectorProps) {
  switch (props.stage) {
    case 'provinces':
      return (
        <ProvincesInspector
          draft={props.draft}
          tool={props.tool}
          onChangeTool={props.onChangeTool}
          overlapMode={props.overlapMode}
          onChangeOverlapMode={props.onChangeOverlapMode}
          straightToggle={props.straightToggle}
          onToggleStraight={props.onToggleStraight}
          anchorCount={props.anchorCount}
          onUndoPoint={props.onUndoPoint}
          onCloseLoop={props.onCloseLoop}
          onCancelLoop={props.onCancelLoop}
          underlays={props.underlays}
          onToggleUnderlay={props.onToggleUnderlay}
          layers={props.layers}
          onToggleLayer={props.onToggleLayer}
          hideSmallIslands={props.hideSmallIslands}
          onToggleHideSmallIslands={props.onToggleHideSmallIslands}
          hasReferenceImage={props.hasReferenceImage}
          showReferenceImage={props.showReferenceImage}
          onToggleReferenceImage={props.onToggleReferenceImage}
          selectedProvinceId={props.selectedProvinceId}
          onSelectProvince={props.onSelectProvince}
          onRemoveProvince={props.onRemoveProvince}
          onConnectEdge={props.onConnectEdge}
          clientReport={props.clientReport}
          onCommitDraft={props.onCommitDraft}
          rulesChanged={props.rulesChanged}
          onForkVersion={props.onForkVersion}
          highlightedProvinceIds={props.highlightedProvinceIds}
          onHighlightProvinces={props.onHighlightProvinces}
          silhouetteOverride={props.silhouetteOverride}
          triggerToast={props.triggerToast}
        />
      );
    case 'cartography':
      return (
        <StyleInspector
          draft={props.draft}
          selectedProvinceId={props.selectedProvinceId}
          onCommitDraft={props.onCommitDraft}
        />
      );
    case 'nations':
      return (
        <NationsInspector
          draft={props.draft}
          liveMapPack={props.liveMapPack}
          clientReport={props.clientReport}
          selectedProvinceId={props.selectedProvinceId}
          onCommitDraft={props.onCommitDraft}
          rulesChanged={props.rulesChanged}
          onForkVersion={props.onForkVersion}
        />
      );
    case 'publish':
      return (
        <PublishInspector
          draft={props.draft}
          clientReport={props.clientReport}
          serverReport={props.serverReport}
          validating={props.validating}
          publishing={props.publishing}
          loadingMap={props.loadingMap}
          isSignedIn={props.isSignedIn}
          rulesChanged={props.rulesChanged}
          onForkVersion={props.onForkVersion}
          onValidateServer={props.onValidateServer}
          onPlaytest={props.onPlaytest}
          onPublish={props.onPublish}
          onUnpublish={props.onUnpublish}
          onHostMatch={props.onHostMatch}
          onDelete={props.onDelete}
          onSelectProvince={(pid) => {
            props.onSelectProvince(pid);
            props.onNavigateStage('provinces');
          }}
          onNavigateStage={props.onNavigateStage}
        />
      );
  }
}
