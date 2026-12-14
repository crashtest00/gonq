import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// The classes used by @gonq/editor's own components must not be purged: scan its source too.
const editorSrc = join(dirname(createRequire(import.meta.url).resolve('@gonq/editor/package.json')), 'src');

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}', `${editorSrc}/**/*.{ts,tsx}`],
  theme: {
    extend: {
      colors: {
        background: 'var(--background)',
        surface: 'var(--surface)',
        foreground: 'var(--foreground)',
        primary: { DEFAULT: 'var(--primary)', foreground: 'var(--primary-foreground)' },
        accent: { DEFAULT: 'var(--accent)', foreground: 'var(--accent-foreground)' },
        'primary-text': { DEFAULT: 'var(--primary-text)' },
        'on-accent': 'var(--on-accent)',
        'row-hover': 'var(--row-hover)',
        'row-selected': { DEFAULT: 'var(--row-selected)', foreground: 'var(--row-selected-foreground)' },
        scrim: 'var(--scrim)',
        border: 'var(--border)',
        'muted-foreground': 'var(--muted-foreground)',
        destructive: 'var(--destructive)',
        ring: 'var(--ring)',
      },
      fontFamily: { sans: ['var(--font-sans)'], mono: ['var(--font-mono)'] },
      borderRadius: { control: 'var(--radius-control)', container: 'var(--radius-container)' },
    },
  },
  plugins: [],
};
