import React from 'react';
import ReactDOM from 'react-dom/client';
import { Chart } from 'chart.js';
import App from './App';
import { LanguageProvider } from './i18n';
import { listenForInstall, registerServiceWorker } from './offline';
import './styles/App.css';

// Charts draw their own text, so give them the app font too.
Chart.defaults.font.family = "'Krishi Text', 'Noto Sans Devanagari', system-ui, sans-serif";

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </React.StrictMode>
);

listenForInstall();
registerServiceWorker();
