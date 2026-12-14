/**
 * stripCommentSyntax: the document without its comment syntax (File > Export… > Clean). Removes every comment marker,
 * every thread block and the agent guidance block, and keeps every other character. Reuses the library's own scanners,
 * so markers inside fenced code or inline code are left alone, like thread blocks written inside a fence.
 */
import { AGENT_GUIDANCE_TITLE } from './guidance'
import { parseCommentMarkers } from './markers'
import { parseCommentThreads } from './parser'
import { fencedCodeRanges, htmlCommentRanges, inlineCodeRanges, type DocumentRange } from './positions'

const GUIDANCE_OPENER_RE = new RegExp(`^<!--\\s*${AGENT_GUIDANCE_TITLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)

const inside = (ranges: DocumentRange[], offset: number): boolean => ranges.some(r => offset >= r.from && offset < r.to)

interface Line { from: number, to: number, end: number }

/**
 * Returns `doc` without markers, thread blocks and the guidance block.
 *
 * - A line left empty by a removal goes with its line break, and so does one blank line beside it, so a marker alone
 *   on a line, or a block between two paragraphs, leaves no extra blank line. A block at the end of the document takes the
 *   blank lines before it too.
 * - A comment that is not a readable thread (a malformed block, an unterminated one) is not comment syntax this library
 *   knows, so it stays. A block with no marker (an orphan) is removed like any other thread.
 * - Never throws; a document without comment syntax comes back identical.
 */
export function stripCommentSyntax (doc: string): string {
  const fenced = fencedCodeRanges(doc)
  const code = [ ...fenced, ...inlineCodeRanges(doc) ]
  const comments = htmlCommentRanges(doc)

  const cuts: DocumentRange[] = []
  for (const thread of parseCommentThreads(doc)) {
    if (!inside(fenced, thread.from)) cuts.push({ from: thread.from, to: thread.to })
  }
  for (const comment of comments) {
    if (GUIDANCE_OPENER_RE.test(doc.slice(comment.from, comment.to))) cuts.push(comment)
  }
  for (const found of parseCommentMarkers(doc).values()) {
    for (const marker of found) {
      if (!inside(code, marker.from) && !inside(comments, marker.from)) cuts.push({ from: marker.from, to: marker.to })
    }
  }
  if (cuts.length === 0) return doc

  const removed = new Uint8Array(doc.length)
  for (const cut of cuts) removed.fill(1, cut.from, cut.to)

  const lines: Line[] = []
  for (let from = 0; from < doc.length;) {
    const nl = doc.indexOf('\n', from)
    lines.push({ from, to: nl < 0 ? doc.length : nl, end: nl < 0 ? doc.length : nl + 1 })
    from = nl < 0 ? doc.length : nl + 1
  }

  const isBlank = (l: Line) => doc.slice(l.from, l.to).trim() === ''
  const dropped = lines.map(l => {
    // An empty line inside a removed block has no characters; its line break (inside the cut) shows it was removed.
    let touched = l.to < doc.length && removed[l.to] === 1
    for (let i = l.from; i < l.to; i++) {
      if (removed[i] === 1) touched = true
      else if (!/\s/.test(doc[i])) return false
    }
    return touched
  })

  // Blank lines that would pile up around a dropped run go with it.
  for (let s = 0; s < lines.length; s++) {
    if (!dropped[s] || (s > 0 && dropped[s - 1])) continue
    let e = s
    while (e + 1 < lines.length && dropped[e + 1]) e++
    if ((s === 0 || isBlank(lines[s - 1])) && e + 1 < lines.length && isBlank(lines[e + 1]) && !dropped[e + 1]) dropped[e + 1] = true
  }
  // Removed text at the very end takes the blank lines before it.
  if (dropped[lines.length - 1]) {
    for (let i = lines.length - 1; i >= 0 && (dropped[i] || isBlank(lines[i])); i--) dropped[i] = true
  }

  let out = ''
  lines.forEach((l, index) => {
    if (dropped[index]) return
    for (let i = l.from; i < l.end; i++) if (removed[i] === 0) out += doc[i]
  })
  return out
}
