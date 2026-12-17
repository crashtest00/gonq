/**
 * Fails the Nextcloud build when dist/assets/*.js mentions Tauri, a gonq plugin command, the GitHub API, SSH, the keyring or Android storage: the host bundle must be
 * browser-only (platform calls go through src/platform adapters). Run by `npm run build`; exits 1 listing each file and pattern.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../dist/assets/', import.meta.url));
const banned = [
  /@tauri-apps/, /__TAURI/, /plugin:gonq/, /api\.github\.com/, /github_[a-z_]+/, /ssh_[a-z_]+/,
  /keyring/i, /russh/i, /take_launch_paths/, /list_android_|android_storage/i,
];
let bad = 0;
for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
  const src = readFileSync(dir + f, 'utf8');
  for (const re of banned) if (re.test(src)) (console.error(`dist/assets/${f} matches ${re}`), bad++);
}
if (bad) process.exit(1);
console.log('Nextcloud bundle: no native, GitHub or SSH code.');
