import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useState,
} from 'react';
import {
  computeDampedZoomScale,
  PieceScaleContext,
  ZoomScaleContext,
} from './pieceScale';

const MapZoomReportContext = createContext<
  ((percent: number) => void) | undefined
>(undefined);

export const useMapZoomReport = () => useContext(MapZoomReportContext);

/** Provides `PieceScaleContext` and `ZoomScaleContext` damped as the map zooms in. */
export function ZoomPieceScaleProvider({
  unitSize,
  children,
}: {
  unitSize: number;
  children: ReactNode;
}) {
  const [mapZoomPercent, setMapZoomPercent] = useState(100);
  const reportMapZoom = useCallback((percent: number) => {
    const clamped = Math.max(percent, 100);
    setMapZoomPercent((prev) => (prev === clamped ? prev : clamped));
  }, []);
  const zoomScale = computeDampedZoomScale(mapZoomPercent / 100);
  return (
    <MapZoomReportContext.Provider value={reportMapZoom}>
      <ZoomScaleContext.Provider value={zoomScale}>
        <PieceScaleContext.Provider value={(unitSize / 100) * zoomScale}>
          {children}
        </PieceScaleContext.Provider>
      </ZoomScaleContext.Provider>
    </MapZoomReportContext.Provider>
  );
}
