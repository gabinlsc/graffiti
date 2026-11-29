import '@fontsource-variable/inter';
import '@fontsource/rubik-spray-paint';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Élément racine #root introuvable.');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
