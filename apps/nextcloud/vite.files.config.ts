/** Builds the standalone classic script loaded by Nextcloud Files. */
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'js',
    emptyOutDir: false,
    copyPublicDir: false,
    lib: {
      entry: 'src/filesAction.ts',
      name: 'GonqFilesAction',
      formats: ['iife'],
      fileName: () => 'gonq-files-action.js',
    },
  },
});
