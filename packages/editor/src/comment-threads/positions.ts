/**
 * Where a marker may safely be inserted into raw Markdown.
 *
 * Placing an anchor marker at an arbitrary offset can corrupt the document:
 * dropped inside a fenced code block it becomes literal code, and dropped
 * inside an existing link or code span it breaks that construct. Worse, the
 * marker scanner is a plain regex with no notion of code blocks, so a marker
 * buried in a fence is still *found* -- the document silently acquires a thread
 * anchor that renders as source text.
 *
 * A marker may sit inside an ATX or setext heading (it is kept off the `#`
 * opener and the closing hashes, and a caret on a setext underline moves to the
 * end of the heading text), so a heading keeps its level.
 *
 * These helpers take a desired offset and return the nearest safe one, moving
 * forward to the end of any construct the offset landed inside.
 *
 * HTML comments are included, which covers thread blocks themselves. Thread
 * bodies live in HTML comments and sit at the end of the document by
 * convention, so without this the whole trailing region of every threaded
 * document is a trap: a marker written there is swallowed into another thread's
 * message body, while still being found by the marker scanner. Both threads then
 * report exactly one marker and the document looks healthy.
 */

export interface DocumentRange {
  from: number
  to: number
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/

/**
 * Character ranges covered by fenced code blocks, inclusive of both fence
 * lines. An unterminated fence runs to the end of the document, matching how
 * CommonMark treats it.
 */
export function fencedCodeRanges (doc: string): DocumentRange[] {
  const ranges: DocumentRange[] = []
  const lines = doc.split('\n')
  let offset = 0
  let openedAt: number|null = null
  let fence = ''

  for (const rawLine of lines) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    const match = FENCE_RE.exec(line)

    if (openedAt === null) {
      if (match !== null) {
        openedAt = offset
        fence = match[1]
      }
    } else if (match !== null && match[1][0] === fence[0] && match[1].length >= fence.length && match[2].trim() === '') {
      ranges.push({ from: openedAt, to: offset + line.length })
      openedAt = null
    }

    offset += rawLine.length + 1
  }

  if (openedAt !== null) {
    ranges.push({ from: openedAt, to: doc.length })
  }

  return ranges
}

/** Inline backtick code spans. Does not cross a line boundary. */
export function inlineCodeRanges (doc: string): DocumentRange[] {
  const ranges: DocumentRange[] = []
  const fenced = fencedCodeRanges(doc)
  const lines = doc.split('\n')
  let offset = 0

  for (const line of lines) {
    if (!fenced.some(range => offset >= range.from && offset < range.to)) {
      for (const match of line.matchAll(/(`+)(?:(?!\1).)*\1/gs)) {
        if (match.index !== undefined) {
          ranges.push({ from: offset + match.index, to: offset + match.index + match[0].length })
        }
      }
    }
    offset += line.length + 1
  }

  return ranges
}

/** Inline links, including anchor markers already present in the document. */
export function linkRanges (doc: string): DocumentRange[] {
  const ranges: DocumentRange[] = []

  for (const match of doc.matchAll(/\[[^\]\n]*\]\([^)\n]*\)/g)) {
    if (match.index !== undefined) {
      ranges.push({ from: match.index, to: match.index + match[0].length })
    }
  }

  return ranges
}

/**
 * HTML comment ranges, inclusive of both delimiters. This is what keeps a marker
 * out of a thread block. An unterminated comment runs to the end of the
 * document. Comments opened inside fenced code are not comments.
 *
 * The first unescaped `-->` closes the comment, which is exactly why
 * `serializeCommentThread` escapes that sequence in message bodies.
 */
export function htmlCommentRanges (doc: string): DocumentRange[] {
  const ranges: DocumentRange[] = []
  const fenced = fencedCodeRanges(doc)
  let search = 0

  while (search < doc.length) {
    const open = doc.indexOf('<!--', search)
    if (open === -1) {
      break
    }

    if (fenced.some(range => open >= range.from && open < range.to)) {
      search = open + 4
      continue
    }

    const close = doc.indexOf('-->', open + 4)
    const to = close === -1 ? doc.length : close + 3
    ranges.push({ from: open, to })
    search = to
  }

  return ranges
}

/**
 * Block constructs are closed by a delimiter that must be alone on its line: a
 * closing fence may carry no trailing content, and a thread block closes on a
 * line that is exactly `-->`. Landing a marker immediately after that delimiter
 * puts it on the delimiter's own line and the construct then never closes --
 * the fence swallows the rest of the document, the thread block swallows the
 * next one. So for block constructs the safe position is the start of the
 * following line, not the offset just past the delimiter.
 */
function throughEndOfLine (doc: string, range: DocumentRange): DocumentRange {
  const eol = doc.startsWith('\r\n', range.to) ? 2 : doc[range.to] === '\n' ? 1 : 0
  return eol > 0 ? { from: range.from, to: range.to + eol } : range
}

/**
 * Every range a marker must not land strictly inside, expressed as insertion
 * safety rather than as true construct extents: block ranges are extended
 * through their trailing newline for the reason above, so the individual
 * scanners above still report exact extents while this reports where it is
 * actually safe to write.
 */
export function unsafeRanges (doc: string): DocumentRange[] {
  return [
    ...fencedCodeRanges(doc).map(range => throughEndOfLine(doc, range)),
    ...htmlCommentRanges(doc).map(range => throughEndOfLine(doc, range)),
    ...inlineCodeRanges(doc),
    ...linkRanges(doc)
  ]
}

const CONTAINER = /^(?:[ \t]{0,3}>[ \t]?|[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+)*[ \t]{0,3}/
const SETEXT_UNDERLINE = /^[ \t]{0,3}(=+|-{2,})[ \t]*$/
const THEMATIC_BREAK = /^[ \t]{0,3}([-*_])([ \t]*\1){2,}[ \t]*$/

interface Line { from: number, to: number, text: string }

/** The line holding `position` (without its newline or CR). */
function lineAt (doc: string, position: number): Line {
  const from = doc.lastIndexOf('\n', position - 1) + 1
  const nl = doc.indexOf('\n', position)
  let to = nl < 0 ? doc.length : nl
  if (to > from && doc[to - 1] === '\r') to--
  return { from, to, text: doc.slice(from, to) }
}

/** The container prefix (quote and list markers) of a line, so `> ## Title` and `- ## Title` read as headings. */
function inner (line: Line): { text: string, offset: number } {
  const offset = CONTAINER.exec(line.text)?.[0].length ?? 0
  return { text: line.text.slice(offset), offset }
}

/** An ATX heading line: where its text starts and ends (closing hashes excluded) and where its opening hashes end. */
function atxHeading (line: Line): { start: number, end: number, opener: number } | null {
  const { text, offset } = inner(line)
  const hashes = /^#{1,6}(?=[ \t]|$)/.exec(text)
  if (hashes === null) return null
  const opener = hashes[0].length
  const after = text.slice(opener)
  let body = after.replace(/[ \t]+$/, '')
  const closing = /(^|[ \t])#+$/.exec(body)
  if (closing !== null) body = body.slice(0, closing.index).replace(/[ \t]+$/, '')
  const lead = after.length - after.trimStart().length
  const base = line.from + offset
  if (body.length <= lead) return { start: base + opener, end: base + opener, opener: base + opener }
  return { start: base + opener + lead, end: base + opener + body.length, opener: base + opener }
}

/** Whether `line` is plain paragraph text a setext underline could follow. */
function isSetextText (line: Line): boolean {
  const { text } = inner(line)
  return text.trim() !== '' && !/^#{1,6}(\s|$)/.test(text.trim()) && !THEMATIC_BREAK.test(text) && !SETEXT_UNDERLINE.test(text)
}

/** For a caret on a setext underline: the end of the heading text line above it, else null. */
function setextTextEnd (doc: string, position: number): number | null {
  const line = lineAt(doc, position)
  if (!SETEXT_UNDERLINE.test(inner(line).text) || line.from === 0) return null
  const prev = lineAt(doc, line.from - 1)
  if (!isSetextText(prev)) return null
  // The block's first line may not be a thematic break (that is front matter, not a heading).
  let first = prev
  while (first.from > 0 && lineAt(doc, first.from - 1).text.trim() !== '') first = lineAt(doc, first.from - 1)
  if (THEMATIC_BREAK.test(inner(first).text)) return null
  return prev.from + prev.text.replace(/[ \t]+$/, '').length
}

/** Moves `position` off a heading's `#` opener, closing hashes and setext underline. */
function headingPosition (doc: string, position: number): number {
  const underline = setextTextEnd(doc, position)
  if (underline !== null) return underline
  const atx = atxHeading(lineAt(doc, position))
  return atx === null ? position : Math.min(Math.max(position, atx.start), atx.end)
}

/**
 * The text a marker needs in front of it at `position`: a space when it would sit right after the
 * `#`s of an empty ATX heading (`#[💬]` is not a heading), else nothing.
 */
export function markerLeadIn (doc: string, position: number): string {
  const atx = atxHeading(lineAt(doc, position))
  return atx !== null && atx.start === atx.end && atx.opener === position ? ' ' : ''
}

/**
 * The nearest offset at or after `position` that does not fall inside a fenced
 * code block, HTML comment (including a thread block), code span, or link. Boundaries count as safe: an offset exactly
 * at the start or end of a construct is left alone. In a heading it is also kept inside the heading text.
 */
export function safeMarkerPosition (doc: string, position: number): number {
  let target = Math.max(0, Math.min(position, doc.length))
  const ranges = unsafeRanges(doc)
  if (!ranges.some(range => target > range.from && target < range.to)) target = headingPosition(doc, target)

  // Constructs can nest (a code span inside a link), so iterate to a fixed
  // point rather than assuming one hop is enough.
  for (let pass = 0; pass < ranges.length + 1; pass++) {
    const containing = ranges.find(range => target > range.from && target < range.to)
    if (containing === undefined) {
      return target
    }
    target = containing.to
  }

  return target
}
