/** Comments on headings: the isCommentableAt gate, where the marker lands (openThread), and that outline and TOC still read the heading text. */
import { describe, expect, test } from 'vitest';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { formatCommentMarker, openThread } from '../comment-threads';
import { isCommentableAt, selectionRange } from './newThread';
import { outlineOf } from './outline';
import { buildToc } from './toc';

const at = (src: string) => isCommentableAt(src.replace('^', ''), src.indexOf('^'));
const MARKER = /\[💬\]\(#md-thread-[^)]*\)/;

/** The document after adding a thread at the `^` caret (or over `[...]`), cut back to the heading text for easy reading. */
function add(src: string): string {
  const from = src.indexOf('[');
  const sel = from >= 0 && src.includes(']') && !src.includes('^');
  let doc: string;
  let target: number | { from: number; to: number };
  if (sel) {
    doc = src.replace('[', '').replace(']', '');
    target = { from, to: src.indexOf(']') - 1 };
  } else {
    doc = src.replace('^', '');
    target = src.indexOf('^');
  }
  const out = openThread(doc, target, 'me', 'hi').doc;
  return out.slice(0, out.indexOf('<!--') >= 0 ? out.indexOf('<!--') : undefined).replace(/\n+$/, '');
}
const shown = (s: string) => s.replace(MARKER, '@');
const headings = (doc: string) => {
  const found: string[] = [];
  markdownLanguage.parser.parse(doc).iterate({
    enter(n) {
      if (/Heading\d$/.test(n.name)) found.push(n.name);
    },
  });
  return found;
};

describe('isCommentableAt on headings', () => {
  test.each([
    ['ATX', '## He^ad', true],
    ['ATX at line start', '^## Head', true],
    ['ATX closing hashes', '## Ti^tle ##', true],
    ['empty ATX', '#^', true],
    ['setext text line', 'Ti^tle\n=====', true],
    ['setext underline', 'Title\n==^===', true],
    ['setext H2 underline', 'Title\n--^-', true],
    ['setext, two text lines, second', 'One\nTw^o\n---', true],
    ['quoted ATX', '> ## He^ad', true],
    ['quoted setext underline', '> Title\n> ==^=', true],
    ['list item heading', '- ## He^ad', true],
    ['thematic break alone', '---^', false],
    ['thematic break after a blank line', 'text\n\n--^-\n\nmore', false],
    ['spaced thematic break after text', 'text\n- -^ -', false],
    ['thematic break after an ATX heading', '# A\n--^-', false],
    ['front matter', '---\ntitle: x^\n---\n\nbody', false],
    ['front matter closing fence', '---\ntitle: x\n--^-\n\nbody', false],
    ['heading in a fence', '```\n## He^ad\n```', false],
  ])('%s', (_n, src, expected) => {
    expect(at(src)).toBe(expected);
  });

  test('a selection ending in a heading is accepted, one spanning a blank line is not', () => {
    const t = 'Intro text\n\n## Head\n';
    expect(selectionRange(t, 14, 18)).toEqual({ from: 14, to: 18 });
    expect(selectionRange(t, 2, 18)).toBeNull();
  });
});

describe('where the marker goes in a heading', () => {
  test('ATX: at the caret', () => {
    expect(shown(add('## He^ad'))).toBe('## He@ad');
  });
  test('ATX: at the end of a selection', () => {
    expect(shown(add('## [Head] more'))).toBe('## Head@ more');
  });
  test('ATX: a caret on the # opener moves to the text', () => {
    expect(shown(add('#^# Head'))).toBe('## @Head');
    expect(shown(add('^## Head'))).toBe('## @Head');
  });
  test('ATX: closing hashes stay closing hashes', () => {
    expect(shown(add('## Title ##^'))).toBe('## Title@ ##');
    expect(shown(add('## Title #^#'))).toBe('## Title@ ##');
    expect(shown(add('## Ti^tle ##'))).toBe('## Ti@tle ##');
  });
  test('ATX: an empty heading gets a space so it stays a heading', () => {
    const doc = add('#^');
    expect(shown(doc)).toBe('# @');
    expect(headings(doc)).toEqual(['ATXHeading1']);
    expect(shown(add('# ##^'))).toBe('# @ ##');
  });
  test('setext: caret or selection end on the text line', () => {
    expect(shown(add('Ti^tle\n====='))).toBe('Ti@tle\n=====');
    expect(shown(add('[Title]\n---'))).toBe('Title@\n---');
  });
  test('setext: caret on the underline goes to the end of the text, the underline gets none', () => {
    expect(shown(add('Title\n==^==='))).toBe('Title@\n=====');
    expect(shown(add('Title  \n---^'))).toBe('Title@  \n---');
    expect(shown(add('One\nTwo\n^---'))).toBe('One\nTwo@\n---');
  });
  test('setext: text over several lines, caret on the first', () => {
    expect(shown(add('On^e\nTwo\n---'))).toBe('On@e\nTwo\n---');
  });
  test.each([
    ['inline code', '## Use `a^b` here', '## Use `ab`@ here'],
    ['a link', '## See [li^nk](http://x.y) now', '## See [link](http://x.y)@ now'],
    ['emphasis', '## A *bo^ld* word', '## A *bo@ld* word'],
    ['a quote', '> ## He^ad', '> ## He@ad'],
    ['a list item', '- ## He^ad', '- ## He@ad'],
    ['a list item opener', '- #^# Head', '- ## @Head'],
    ['a quote with a setext underline', '> Title\n> ==^=', '> Title@\n> ==='],
  ])('inside %s', (_n, src, expected) => {
    expect(shown(add(src))).toBe(expected);
  });
  test('the heading keeps its level after the marker is added', () => {
    for (const [src, kinds] of [
      ['# One^', ['ATXHeading1']],
      ['### Three ###^', ['ATXHeading3']],
      ['Title^\n=====', ['SetextHeading1']],
      ['Title\n--^-', ['SetextHeading2']],
      ['> ## Quoted^', ['ATXHeading2']],
      ['- ## Listed^', ['ATXHeading2']],
    ] as const) {
      expect(headings(add(src))).toEqual(kinds);
    }
  });
  test('the thread is a normal one: it parses back with one marker and the heading text for outline and TOC', () => {
    const doc = openThread('## Title ##\n', 8, 'me', 'hi').doc;
    expect(doc).toMatch(/^## Title@? ?##|^## Title\[💬\]/);
    expect(outlineOf(doc).map((h) => h.text)).toEqual(['Title']);
  });
});

describe('outline and table of contents ignore markers in headings', () => {
  test('ATX, closing hashes and setext', () => {
    const doc = openThread(openThread(openThread('## A ##\n\nB\n===\n\nC\n---\n', 4, 'me', 'x').doc, 14, 'me', 'x').doc, 22, 'me', 'x').doc;
    expect((doc.match(/\[💬\]/g) ?? []).length).toBe(3);
    expect(outlineOf(doc).map((h) => [h.level, h.text])).toEqual([[2, 'A'], [1, 'B'], [2, 'C']]);
    expect(buildToc(doc)).not.toMatch(/💬|md-thread/);
    expect(buildToc(doc)).toContain('- [A](#a)');
  });
  test('two threads in one heading, and a resolved marker', () => {
    const one = openThread('## Title\n', 4, 'me', 'x').doc;
    const two = openThread(one, 8 + 0, 'me', 'y').doc;
    expect((two.match(/\[💬\]/g) ?? []).length).toBe(2);
    expect(outlineOf(two).map((h) => h.text)).toEqual(['Title']);
    const resolved = `## Title${formatCommentMarker('ab12cd34', 'resolved')}\n`;
    expect(resolved).toContain('](#md-thread-');
    expect(outlineOf(resolved).map((h) => h.text)).toEqual(['Title']);
    expect(buildToc(two)).toContain('- [Title](#title)');
  });
  test('a setext heading over several lines lists all its text', () => {
    expect(outlineOf('One\ntwo\n===\n').map((h) => h.text)).toEqual(['One two']);
  });
  test('the anchor in the TOC is the same with and without a marker', () => {
    const plain = buildToc('## Hello World\n');
    const marked = buildToc(openThread('## Hello World\n', 8, 'me', 'x').doc);
    expect(marked).toBe(plain);
  });
});
