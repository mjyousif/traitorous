import { memo } from 'react';
import {
  AUTHENTIC_BACKGROUND_SVG,
  AUTHENTIC_DEFS_SVG,
  AUTHENTIC_FOREGROUND_SVG,
} from '../../../data/europeMapGeometry';
import styles from './StaticLayers.module.css';

export const StaticBackgroundLayer = memo(() => (
  <g
    className={styles.authenticBackgroundLayer}
    pointerEvents="none"
    dangerouslySetInnerHTML={{ __html: AUTHENTIC_BACKGROUND_SVG }}
  />
));

export const StaticForegroundLayer = memo(() => (
  <g
    className="authentic-foreground-layer"
    pointerEvents="none"
    dangerouslySetInnerHTML={{ __html: AUTHENTIC_FOREGROUND_SVG }}
  />
));

export const StaticDefsLayer = memo(() => (
  <g dangerouslySetInnerHTML={{ __html: AUTHENTIC_DEFS_SVG }} />
));
