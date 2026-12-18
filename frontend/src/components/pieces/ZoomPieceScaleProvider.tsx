import { createContext, type ReactNode, useContext, useState } from 'react';
import type { UnitZoomScale } from '../../utils/displayPrefs';
import {
  computeUnitZoomScale,
  PieceScaleContext,
  ZoomScaleContext,
} from './pieceScale';

const MapZoomReportContext = createContext<
  ((percent: number) => void) | undefined
>(undefined);

export const useMapZoomReport = () => useContext(MapZoomReportContext);

/** Provides `PieceScaleContext` and `ZoomScaleContext` scaled by the map's settled zoom. */
export function ZoomPieceScaleProvider({
  prefs,
  children,
}: {
  prefs: { unitSize: number; unitZoomScale: UnitZoomScale };
  children: ReactNode;
}) {
  const [mapZoomPercent, setMapZoomPercent] = useState(100);
  const zoomScale = computeUnitZoomScale(
    mapZoomPercent / 100,
    prefs.unitZoomScale,
  );
  return (
    <MapZoomReportContext.Provider value={setMapZoomPercent}>
      <ZoomScaleContext.Provider value={zoomScale}>
        <PieceScaleContext.Provider value={(prefs.unitSize / 100) * zoomScale}>
          {children}
        </PieceScaleContext.Provider>
      </ZoomScaleContext.Provider>
    </MapZoomReportContext.Provider>
  );
}
