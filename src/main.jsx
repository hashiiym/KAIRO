import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { applyThemePreferences, getSavedTheme, getSavedDensity } from './utils/theme';

applyThemePreferences(getSavedTheme(), getSavedDensity());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
