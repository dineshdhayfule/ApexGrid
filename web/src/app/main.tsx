import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/styles/styles.css';
import App from './App';
import { ErrorBoundary } from '../shared/components/ErrorBoundary';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scope="app">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
