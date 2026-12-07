import './styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './lib/storageMigration';
import App from './App.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
