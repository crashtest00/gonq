/**
 * Fails the Nextcloud build when the editor or Files action bundle mentions Tauri, a gonq plugin command, the GitHub API, SSH, the keyring or Android storage: the host bundle must be
 * browser-only (platform calls go through src/platform adapters). Run by `npm run build`; exits 1 listing each file and pattern.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('..', import.meta.url));
const bundles = readdirSync(dir + 'dist/assets/').filter((name) => name.endsWith('.js')).map((name) => 'dist/assets/' + name);
bundles.push('js/gonq-files-action.js');
const banned = [
  /@tauri-apps/, /__TAURI/, /plugin:gonq/, /api\.github\.com/, /github_[a-z_]+/, /ssh_[a-z_]+/,
  /keyring/i, /russh/i, /take_launch_paths/, /list_android_|android_storage/i,
];
let bad = 0;
for (const f of bundles) {
  const src = readFileSync(dir + f, 'utf8');
  for (const re of banned) if (re.test(src)) (console.error(`${f} matches ${re}`), bad++);
}
if (bad) process.exit(1);
console.log('Nextcloud bundle: no native, GitHub or SSH code.');
