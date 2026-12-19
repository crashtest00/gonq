/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pkg from './package.json';

const here = path.dirname(fileURLToPath(import.meta.url));
const adapter = (name: string) => path.join(here, 'src/platform', `${name}.ts`);

/**
 * The shared editor reaches a platform modules that call Tauri and a state factory used to enforce read-only access. This host never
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
      if (source === './extensions' && importer?.endsWith('/packages/editor/src/editor/MarkdownEditor.tsx')) {
        return adapter('editorState');
      }
      const m = /(?:^|\/)platform\/(\w+)(?:\.ts)?$/.exec(source);
      if (!m || !replaced.has(m[1]) || importer?.startsWith(path.join(here, 'src'))) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!resolved || !/[\\/]packages[\\/]editor[\\/]src[\\/]platform[\\/]/.test(resolved.id)) return null;
      return replaced.get(m[1])!;
    },
  };
}

// Nextcloud serves the build from the app's own folder, so assets are relative; assets/gonq-editor.js and .css have stable names because templates/main.php loads them.
export default defineConfig({
  plugins: [nextcloudPlatform(), react()],
  server: { port: 1422, strictPort: true, host: true },
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    cssCodeSplit: false,
    rollupOptions: {
      input: { index: path.join(here, 'index.html') },
      output: {
        entryFileNames: 'assets/gonq-editor.js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: (a) => (a.name?.endsWith('.css') ? 'assets/gonq-editor.css' : 'assets/[name]-[hash][extname]'),
      },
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
