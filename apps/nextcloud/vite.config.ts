/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pkg from './package.json';

const here = path.dirname(fileURLToPath(import.meta.url));
const adapter = (name: string) => path.join(here, 'src/platform', `${name}.ts`);

/**
 * The shared editor reaches a few platform modules (images, external links) that call Tauri. This host never
 * edits shared source: it swaps each of them, wherever it is imported from, for a Nextcloud adapter in src/platform/, so the bundle holds no @tauri-apps code.
 */
export function nextcloudPlatform(): Plugin {
  const replaced = new Map<string, string>([
    ['images', adapter('images')],
    ['external', adapter('external')],
  ]);
  return {
    name: 'gonq-nextcloud-platform',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      const m = /(?:^|\/)platform\/(\w+)(?:\.ts)?$/.exec(source);
      if (!m || !replaced.has(m[1]) || importer?.startsWith(path.join(here, 'src'))) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!resolved || !/[\\/]packages[\\/]editor[\\/]src[\\/]platform[\\/]/.test(resolved.id)) return null;
      return replaced.get(m[1])!;
    },
  };
}

// Nextcloud serves the build from the app's own folder, so assets are relative and file names are stable for the PHP template.
export default defineConfig({
  plugins: [nextcloudPlatform(), react()],
  server: { port: 1422, strictPort: true, host: true },
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    rollupOptions: {
      input: { index: path.join(here, 'index.html'), 'gonq-files-action': path.join(here, 'src/filesAction.ts') },
      output: { entryFileNames: (c) => (c.name === 'index' ? 'assets/gonq-editor.js' : 'assets/[name].js'), chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' },
    },
  },
  clearScreen: false,
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setupTests.ts'],
    css: { include: [/editor\.css/] },
  },
});
