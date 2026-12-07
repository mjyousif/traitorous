import './styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './lib/storageMigration';
import App from './App.tsx';
import { MapPackProvider } from './map/mapPackStore.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MapPackProvider mapId="europe_1901">
      <App />
    </MapPackProvider>
  </StrictMode>,
);
