import type { StudioStage } from '../../utils/studio/studioTypes';

export type StudioToolbarStep = 'world-crop' | StudioStage;

export const STUDIO_STAGE_OPTIONS: { value: StudioStage; label: string }[] = [
  { value: 'nations', label: 'Nations' },
  { value: 'provinces', label: 'Provinces' },
  { value: 'cartography', label: 'Cartography' },
  { value: 'publish', label: 'Publish' },
];

export const STUDIO_STAGE_DESCRIPTIONS: Record<
  StudioStage,
  readonly string[]
> = {
  provinces: [
    'Trace land, sea, and impassable provinces along the coastline.',
    'Click or hold-and-drag to drop points, close the loop to create a province, then refine its type and supply center status.',
  ],
  cartography: [
    'Shape the typography and label layout of your board.',
    'Colors and opacity automatically follow each player’s Display Settings look — tune fonts, label placements, markers, and coast tags here.',
  ],
  nations: [
    'Define the playable nations for this map.',
    'Set each nation’s name, map color, and flag before drawing provinces in Step 3.',
  ],
  publish: [
    'Check that your map is ready for live matches.',
    'Review validation checks, launch a sandbox playtest to test orders, and publish when everything looks good.',
  ],
};

export const STUDIO_STEP_OPTIONS: {
  value: StudioToolbarStep;
  label: string;
  stepNumber: number;
}[] = [
  { value: 'world-crop', label: 'World Crop', stepNumber: 1 },
  ...STUDIO_STAGE_OPTIONS.map((opt, idx) => ({
    ...opt,
    stepNumber: idx + 2,
  })),
];

export interface StudioHeaderState {
  activeStep: StudioToolbarStep;
  hasActiveDraft: boolean;
  draftName: string;
  isPublic: boolean;
  dirty: boolean;
  loadingMap: boolean;
  saving: boolean;
  rulesChanged: boolean;
  canUndo: boolean;
  canRedo: boolean;
  clientValid: boolean;
  firstClientError?: string;
  onSelectStep: (step: StudioToolbarStep) => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onPlaytest: () => void;
  onOpenLibrary: () => void;
}
