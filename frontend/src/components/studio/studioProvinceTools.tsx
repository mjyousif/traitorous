import {
  Eraser,
  GitBranch,
  Hand,
  Lasso,
  Pentagon,
  Scissors,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { StudioTool } from '../../utils/studio/studioTypes';
import type { MapCameraTool } from '../map/hud/MapCameraControls';

const DRAW_TOOLS = new Set<StudioTool>([
  'draw-land',
  'draw-sea',
  'draw-impassable',
]);

let lastDrawTool: StudioTool = 'draw-land';

export function buildProvinceCameraTools(
  activeTool: StudioTool,
  onChangeTool: (next: StudioTool) => void,
  compact: boolean,
  straightToggle = false,
  onSetStraight?: (straight: boolean) => void,
  hasSelectedProvince = false,
  hasReferenceImage = false,
): MapCameraTool[] {
  if (DRAW_TOOLS.has(activeTool)) {
    lastDrawTool = activeTool;
  }
  const isDrawing = DRAW_TOOLS.has(activeTool);
  const size = compact ? 18 : 14;
  return [
    {
      id: 'select',
      label: 'Pan / Select',
      icon: <Hand size={size} />,
      active: activeTool === 'select',
      testId: 'studio-tool-select',
      onSelect: () => onChangeTool('select'),
    },
    {
      id: 'draw-province',
      label: 'Magnetic Draw',
      icon: <Lasso size={size} />,
      active: isDrawing && !straightToggle,
      testId: 'studio-tool-draw-province',
      onSelect: () => {
        onSetStraight?.(false);
        onChangeTool(lastDrawTool);
      },
    },
    {
      id: 'draw-straight',
      label: 'Straight Line Draw',
      icon: <Pentagon size={size} />,
      active: isDrawing && straightToggle,
      testId: 'studio-tool-draw-straight',
      onSelect: () => {
        onSetStraight?.(true);
        onChangeTool(lastDrawTool);
      },
    },
    ...(hasReferenceImage
      ? [
          {
            id: 'magic-wand',
            label: 'Magic Wand (1-click province fill)',
            icon: <Wand2 size={size} />,
            active: activeTool === 'magic-wand',
            testId: 'studio-tool-magic-wand',
            onSelect: () => onChangeTool('magic-wand'),
          },
        ]
      : []),
    {
      id: 'split',
      label: hasSelectedProvince
        ? 'Split Province'
        : 'Select a province to split',
      icon: <Scissors size={size} />,
      active: activeTool === 'split' && hasSelectedProvince,
      disabled: !hasSelectedProvince,
      testId: 'studio-tool-split',
      onSelect: () => onChangeTool('split'),
    },
    {
      id: 'erase-island',
      label: 'Erase Islands',
      icon: <Eraser size={size} />,
      active: activeTool === 'erase-island',
      testId: 'studio-tool-erase-island',
      onSelect: () => onChangeTool('erase-island'),
    },
    {
      id: 'draw-edge',
      label: 'Connect',
      icon: <GitBranch size={size} />,
      active: activeTool === 'draw-edge',
      testId: 'studio-tool-draw-edge',
      onSelect: () => onChangeTool('draw-edge'),
    },
    {
      id: 'delete',
      label: 'Delete',
      icon: <Trash2 size={size} />,
      active: activeTool === 'delete',
      testId: 'studio-tool-delete',
      onSelect: () => onChangeTool('delete'),
    },
  ];
}
