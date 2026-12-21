import './styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './lib/storageMigration';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { installGlobalErrorHandlers } from './lib/clientErrorReporter.ts';

installGlobalErrorHandlers();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary name="App" variant="app">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
