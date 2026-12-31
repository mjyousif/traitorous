import { measureMapName } from '../../data/mapTextMetrics';
import type { MapNamePlacement, Point } from '../../types/mapPack';
import type { AutoLabelLayout } from './autoLabelLayout';

const LABEL_CLEARANCE = 3;

export interface AutoLabelFootprint {
  center: Point;
  width: number;
  height: number;
  angle: number;
}

export function autoLabelFootprints(
  text: string,
  layout: AutoLabelLayout,
  placement: MapNamePlacement,
  sizeScale = 1,
): AutoLabelFootprint[] {
  const radians = (layout.angle * Math.PI) / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  const words = text.split(' ');
  const wrap = layout.wrap;
  const lines =
    wrap && words.length > wrap.after
      ? [
          {
            text: words.slice(0, wrap.after).join(' '),
            size: layout.size,
            spacing: placement.spacing ?? 0,
            dy: (-wrap.leading * sizeScale) / 2,
          },
          {
            text: words.slice(wrap.after).join(' '),
            size: wrap.size2 ?? layout.size,
            spacing: wrap.spacing2 ?? placement.spacing ?? 0,
            dy: (wrap.leading * sizeScale) / 2,
          },
        ]
      : [
          {
            text,
            size: layout.size,
            spacing: placement.spacing ?? 0,
            dy: 0,
          },
        ];
  return lines.map((line) => ({
    center: {
      x: layout.x - line.dy * sin,
      y: layout.y + line.dy * cos,
    },
    width:
      measureMapName(line.text, line.size * sizeScale) +
      line.spacing * line.text.length,
    height: line.size * sizeScale * 1.1,
    angle: layout.angle,
  }));
}

function footprintsOverlap(
  first: AutoLabelFootprint,
  second: AutoLabelFootprint,
): boolean {
  const firstAngle = (first.angle * Math.PI) / 180;
  const secondAngle = (second.angle * Math.PI) / 180;
  const axes = [
    { x: Math.cos(firstAngle), y: Math.sin(firstAngle) },
    { x: -Math.sin(firstAngle), y: Math.cos(firstAngle) },
    { x: Math.cos(secondAngle), y: Math.sin(secondAngle) },
    { x: -Math.sin(secondAngle), y: Math.cos(secondAngle) },
  ];
  const dx = second.center.x - first.center.x;
  const dy = second.center.y - first.center.y;
  return axes.every((axis) => {
    const distance = Math.abs(dx * axis.x + dy * axis.y);
    const firstRadius =
      (Math.abs(axis.x * Math.cos(firstAngle) + axis.y * Math.sin(firstAngle)) *
        first.width +
        Math.abs(-axis.x * Math.sin(firstAngle) + axis.y * Math.cos(firstAngle)) *
          first.height) /
      2;
    const secondRadius =
      (Math.abs(axis.x * Math.cos(secondAngle) + axis.y * Math.sin(secondAngle)) *
        second.width +
        Math.abs(-axis.x * Math.sin(secondAngle) + axis.y * Math.cos(secondAngle)) *
          second.height) /
      2;
    return distance < firstRadius + secondRadius + LABEL_CLEARANCE;
  });
}

export function overlapsAny(
  candidate: AutoLabelFootprint[],
  occupied: readonly AutoLabelFootprint[],
): boolean {
  return candidate.some((first) =>
    occupied.some((second) => footprintsOverlap(first, second)),
  );
}
