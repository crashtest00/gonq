/** Entry point (index.html and the Nextcloud page template): reads the page settings from #gonq-root and renders <App/> with one Nextcloud Host. */
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/public-sans/400.css';
import '@fontsource/public-sans/600.css';
import '@fontsource/jetbrains-mono/400.css';
import './styles.css';
import App from './App';
import { commentAuthor } from './host/identity';
import { createPageHost } from './host/boundary';

const root = document.getElementById('gonq-root')!;
const { host, fileId } = createPageHost(root);
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <App host={host} fileId={fileId} filesUrl={root.dataset.filesUrl} author={commentAuthor(root.dataset.displayName, host.identity.openedUser)} />
  </React.StrictMode>,
);
