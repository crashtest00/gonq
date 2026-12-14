/** Covers stripCommentSyntax: markers, blocks, guidance, code, malformed and orphaned blocks, blank-line handling, CRLF. */
import { describe, expect, it } from 'vitest'
import { AGENT_GUIDANCE, appendThreadBlock, createCommentThread, formatCommentMarker, serializeCommentThread, stripCommentSyntax } from './index'

const block = (id: string, status: 'open' | 'resolved' = 'open') =>
  serializeCommentThread({ id, status, messages: [{ author: 'User', timestamp: '2026-01-01T00:00:00+00:00', body: 'Hello' }] })
const m = (id: string) => formatCommentMarker(id)

describe('stripCommentSyntax', () => {
  it('returns a document without comments unchanged', () => {
    const doc = '# Title\n\nSome `code` and\n\n```\n[x](y)\n```\n\n- a\n- b\n'
    expect(stripCommentSyntax(doc)).toBe(doc)
    expect(stripCommentSyntax('')).toBe('')
  })

  it('removes markers in paragraphs, headings, lists and tables and keeps the rest', () => {
    const doc = [
      `# Head${m('a')}`, '',
      `Para ${m('b')}graph.`, '',
      `- item${m('c')}`, `- other`, '',
      '| h1 | h2 |', '| -- | -- |', `| cell${formatCommentMarker('d', 'resolved')} | two |`, '',
      block('a'), '', block('b'), '', AGENT_GUIDANCE, '', block('c'), '', block('d', 'resolved'), ''
    ].join('\n')
    expect(stripCommentSyntax(doc)).toBe('# Head\n\nPara graph.\n\n- item\n- other\n\n| h1 | h2 |\n| -- | -- |\n| cell | two |\n')
  })

  it('leaves no extra blank line for a marker alone on its line', () => {
    expect(stripCommentSyntax(`one\n${m('a')}\ntwo\n`)).toBe('one\ntwo\n')
    expect(stripCommentSyntax(`one\n\n${m('a')}\n\ntwo\n`)).toBe('one\n\ntwo\n')
    expect(stripCommentSyntax(`one\n\n  ${m('a')} ${m('b')}\n\ntwo`)).toBe('one\n\ntwo')
  })

  it('keeps a line that still has text and removes a block between paragraphs without a gap', () => {
    expect(stripCommentSyntax(`a ${m('x')}\n`)).toBe('a \n')
    expect(stripCommentSyntax(`a\n\n${block('x')}\n\nb\n`)).toBe('a\n\nb\n')
  })

  it('keeps markers in fenced and inline code, and thread blocks written inside a fence', () => {
    const doc = `\`\`\`\n${m('a')}\n${block('a')}\n\`\`\`\n\nInline \`${m('b')}\` then ${m('c')}.\n`
    expect(stripCommentSyntax(doc)).toBe(`\`\`\`\n${m('a')}\n${block('a')}\n\`\`\`\n\nInline \`${m('b')}\` then .\n`)
  })

  it('removes an orphaned block and a dangling marker', () => {
    expect(stripCommentSyntax(`text\n\n${block('gone')}\n`)).toBe('text\n')
    expect(stripCommentSyntax(`text ${m('nobody')}\n`)).toBe('text \n')
  })

  it('keeps a malformed or unterminated comment and does not throw', () => {
    const malformed = '<!--\n@thread x\n@status bogus\n-->'
    expect(stripCommentSyntax(`a ${m('x')}\n\n${malformed}\n`)).toBe(`a \n\n${malformed}\n`)
    const open = `a\n\n<!--\n@thread y\n@status open\n`
    expect(stripCommentSyntax(open)).toBe(open)
    expect(() => stripCommentSyntax('<!--\n-->\n<!--\n@thread\n-->\n[💬](#md-thread-')).not.toThrow()
    expect(stripCommentSyntax('<!-- plain note -->\ntext')).toBe('<!-- plain note -->\ntext')
  })

  it('works on CRLF documents', () => {
    const doc = `one\r\n${m('a')}\r\ntwo ${m('b')}\r\n\r\n${block('a').replace(/\n/g, '\r\n')}\r\n`
    expect(stripCommentSyntax(doc)).toBe('one\r\ntwo \r\n')
  })

  it('is the inverse of adding a thread', () => {
    const original = '# T\n\nHello world.\n'
    const t = createCommentThread('User', 'hi')
    const withThread = `# T\n\nHello${m(t.id)} world.\n${appendThreadBlock('# T\n\nHello world.\n', serializeCommentThread(t))}\n`
    expect(stripCommentSyntax(withThread)).toBe(original)
  })
})
