/** MarkdownEditor's comment-action caret: create / edit / reply / resolve put the caret right after the thread's marker (focused unless focusOnCommentAction=false), delete puts it where the marker was, and every scroll request is 'nearest' so a visible marker never moves the document. Also covers markers in headings, table cells and list items, Raw and Formatted. The desktop Comments pane and the docked mobile sheet are layout siblings of the editor (they shrink its scroller, never overlay it), so the 20px yMargin is all "visible" needs. */
import { render } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { createRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { editThreadMessage, formatCommentMarker, parseCommentMarkers } from '../comment-threads';
import { replyText, statusText, deleteText } from '../controllers/threadEdits';
import { listThreads } from '../model/threads';
import { MarkdownEditor, type EditorHandle } from './MarkdownEditor';

const ID = 'c20260910143022a3f9c1';
const BLOCK = `<!--\n@thread ${ID}\n@status open\n\n[User | 2026-09-10T14:30:22+02:00]\nWhy?\n-->`;
const DOC = `# Title\n\nOne two [💬](#md-thread-${ID}) three four.\n\n${BLOCK}\n`;

function mount(focusOnCommentAction?: boolean, text = DOC, readOnly = false, raw = false) {
  const ref = createRef<EditorHandle>();
  render(
    <MarkdownEditor ref={ref} tabId={1} text={text} raw={raw} readOnly={readOnly} tabIds={[1]} onChange={() => {}} onSelection={() => {}} docPath={null} onOpenThread={() => {}} onTable={() => {}} onContextMenu={() => {}} focusOnCommentAction={focusOnCommentAction} />,
  );
  const view = EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)!;
  view.contentDOM.blur();
  view.dispatch({ selection: { anchor: 0 } });
  return { h: ref.current!, view };
}
const after = (doc: string) => parseCommentMarkers(doc).get(ID)![0].to;
const item = () => listThreads(DOC)[0];
const ref = { id: ID, ordinal: 0 };

afterEach(() => vi.restoreAllMocks());

it('edit, reply and resolve put the caret after the marker and focus the editor', () => {
  const edits = [
    (t: string) => editThreadMessage(t, ref, 'Changed'),
    (t: string) => replyText(t, item(), 'User', 'Reply'),
    (t: string) => statusText(t, item(), 'resolved'),
  ];
  for (const edit of edits) {
    const { h, view } = mount();
    h.setText(edit(DOC), ref);
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.state.selection.main.head).toBe(after(view.state.doc.toString()));
    expect(view.hasFocus).toBe(true);
    document.body.innerHTML = '';
  }
});

it('create puts the caret right after the new marker', () => {
  const { h, view } = mount(undefined, 'Alpha beta gamma.\n');
  const doc = h.createThread({ from: 6, to: 10 }, 'User', 'Why?');
  const id = [...parseCommentMarkers(doc).keys()][0];
  expect(view.state.selection.main.head).toBe(parseCommentMarkers(doc).get(id)![0].to);
  expect(view.state.sliceDoc(view.state.selection.main.head - formatCommentMarker(id).length, view.state.selection.main.head)).toBe(formatCommentMarker(id));
  expect(view.hasFocus).toBe(true);
});

it('focusOnCommentAction=false places the caret but leaves the editor unfocused (phone)', () => {
  const { h, view } = mount(false);
  h.setText(statusText(DOC, item(), 'resolved'), ref);
  expect(view.state.selection.main.head).toBe(after(view.state.doc.toString()));
  expect(view.hasFocus).toBe(false);
});

it('deleting a thread puts the caret where its marker was', () => {
  const { h, view } = mount();
  const at = parseCommentMarkers(DOC).get(ID)![0].from;
  h.setText(deleteText(DOC, item()), at);
  expect(view.state.selection.main.head).toBe(at);
});

it('works in a read-only tab: the caret moves, the text is untouched', () => {
  const { h, view } = mount(undefined, DOC, true);
  expect(h.placeCaretAfterMarker(ref)).toBe(true);
  expect(view.state.selection.main.head).toBe(after(DOC));
  expect(view.state.doc.toString()).toBe(DOC);
  expect(h.placeCaretAfterMarker({ id: 'missing', ordinal: 0 })).toBe(false);
});

it('every scroll request is nearest, so a visible marker does not scroll; opening a thread uses it too', () => {
  const spy = vi.spyOn(EditorView, 'scrollIntoView');
  const { h } = mount();
  h.placeCaretAfterMarker(ref);
  h.setText(statusText(DOC, item(), 'resolved'), ref);
  h.createThread(3, 'User', 'New');
  h.reveal(parseCommentMarkers(DOC).get(ID)![0].from);
  expect(spy).toHaveBeenCalledTimes(4);
  for (const call of spy.mock.calls) expect(call[1]).toMatchObject({ y: 'nearest' });
});

const MARKER = `[💬](#md-thread-${ID})`;
const inContext: Record<string, string> = {
  'an ATX heading': `# Title ${MARKER}\n\n${BLOCK}\n`,
  'a setext heading': `Title ${MARKER}\n=====\n\n${BLOCK}\n`,
  'a table cell': `| A | B |\n| - | - |\n| one ${MARKER} | two |\n\n${BLOCK}\n`,
  'a list item': `- first\n- second ${MARKER} item\n\n${BLOCK}\n`,
};

for (const raw of [false, true]) {
  for (const [name, doc] of Object.entries(inContext)) {
    it(`${raw ? 'Raw' : 'Formatted'}: edit, resolve and delete keep the caret at the marker inside ${name}`, () => {
      for (const edit of [(t: string) => editThreadMessage(t, ref, 'Changed'), (t: string) => statusText(t, listThreads(t)[0], 'resolved')]) {
        const { h, view } = mount(undefined, doc, false, raw);
        h.setText(edit(doc), ref);
        expect(view.state.selection.main.head).toBe(after(view.state.doc.toString()));
        expect(view.state.sliceDoc(0, view.state.selection.main.head).endsWith(`](#md-thread-${ID})`)).toBe(true);
        document.body.innerHTML = '';
      }
      const { h, view } = mount(undefined, doc, false, raw);
      const at = parseCommentMarkers(doc).get(ID)![0].from;
      h.setText(deleteText(doc, listThreads(doc)[0]), at);
      expect(view.state.selection.main.head).toBe(at);
      document.body.innerHTML = '';
    });
  }
}
