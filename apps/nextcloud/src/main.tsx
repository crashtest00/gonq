/** Entry point (index.html and the Nextcloud page template): reads the page settings from #gonq-root and renders <App/> with the backend client. */
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/public-sans/400.css';
import '@fontsource/public-sans/600.css';
import '@fontsource/jetbrains-mono/400.css';
import './styles.css';
import App from './App';
import { createApi, readConfig } from './api';

const root = document.getElementById('gonq-root')!;
const cfg = readConfig(root);
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <App api={createApi(cfg)} userId={cfg.userId} fileId={cfg.fileId} />
  </React.StrictMode>,
);
