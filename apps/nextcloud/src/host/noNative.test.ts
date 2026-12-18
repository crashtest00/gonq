/**
 * Guards the host's entry graph: no source file under apps/nextcloud/src imports Tauri, the native platform modules (github, ssh/remote, files,
 * local, folders, recents, lifecycle, bindings) or the import-all-features commands barrel, and the entry point registers no feature.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? sources(p) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });

const FORBIDDEN = [
  /from ['"]@tauri-apps\//,
  /from ['"]@gonq\/editor\/commands(['"/])/,
  /from ['"]@gonq\/editor\/features\//,
  /from ['"]@gonq\/editor\/platform\/(github|remote|files|local|folders|recents|lifecycle|bindings|keyring|ssh|android)/,
  /from ['"]@gonq\/editor\/controllers\/(github|signIn|repoTree|folderListing|document)/,
  /\binvoke\(/,
];

describe('host sources stay native-free', () => {
  for (const file of sources(root)) {
    it(path.relative(root, file), () => {
      const src = readFileSync(file, 'utf8');
      for (const re of FORBIDDEN) expect(src, `${re}`).not.toMatch(re);
      if (!path.relative(root, file).startsWith(`host${path.sep}`)) {
        expect(src).not.toMatch(/import (?!type\b)[^;]*?from ['"][.\/]+api['"]/);
      }
    });
  }
});
