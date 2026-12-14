/** Contrast of the selected/hover/focus/disabled rows and badges in tokens.css, light and dark (WCAG AA 4.5:1), plus the tokens this fix must leave alone. */
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolvePath(__dirname, 'tokens.css'), 'utf8');
const block = (start: RegExp) => {
  const i = css.search(start);
  return css.slice(i, css.indexOf('\n}', i));
};
const parse = (b: string) => Object.fromEntries([...b.matchAll(/--([\w-]+):([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const light = parse(block(/^:root\{\n--turquoise/m));
const dark = { ...light, ...parse(block(/^\.dark,/m)) };

const resolve = (t: Record<string, string>, name: string): string => {
  let v = t[name];
  for (let n = 0; n < 10 && v?.startsWith('var('); n++) v = t[v.slice(6, -1)];
  return v;
};
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (t: Record<string, string>, fg: string, bg: string) => {
  const [a, b] = [lum(resolve(t, fg)), lum(resolve(t, bg))];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

const pairs: [string, string, string][] = [
  ['selected', 'row-selected-foreground', 'row-selected'],
  ['hover', 'foreground', 'row-hover'],
  ['selected + hover (hover never overrides the selected fill)', 'row-selected-foreground', 'row-selected'],
  ['focus (ring on the page)', 'foreground', 'background'],
  ['disabled row text on the surface', 'muted-foreground', 'surface'],
  ['badge on the surface', 'foreground', 'surface'],
  ['badge on a hovered row', 'foreground', 'row-hover'],
  ['mobile badge (RepoPicker, --foreground on the page)', 'foreground', 'background'],
];

describe('row and badge contrast', () => {
  for (const [theme, t] of [['light', light], ['dark', dark]] as const) {
    for (const [name, fg, bg] of pairs) {
      it(`${theme}: ${name} >= 4.5:1`, () => {
        expect(ratio(t, fg, bg)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('dark selected row uses the existing accent fill and --on-accent ink', () => {
    expect(dark['row-selected']).toBe('var(--accent)');
    expect(dark['row-selected-foreground']).toBe('var(--on-accent)');
  });

  it('leaves the existing tokens unchanged', () => {
    expect(dark['accent-foreground']).toBe('#7FCBDE');
    expect(dark['on-accent']).toBe('#14171F');
    expect(dark['accent']).toBe('#A4DDED');
    expect(dark['muted-foreground']).toBe('#8A8F98');
    expect(light['accent-foreground']).toBe('var(--npb-ink-light)');
    expect(light['on-accent']).toBe('var(--accent-foreground)');
  });
});
