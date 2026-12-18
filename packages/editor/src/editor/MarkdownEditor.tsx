/**
 * The one CodeMirror 6 editor for the document: one EditorView whose state is swapped per tab. Exposes
 * EditorHandle (format, replaceText for Reload as one minimal-diff change, threads, images, TOC, clipboard, scroll) and accepts a host image resolver. Reports changes,
 * selection and table target to App.tsx; every comment action leaves a caret after the thread's marker (placeCaretAfterMarker), scrolling only when the marker is hidden; shows the marker of `activeThreadKey` as active. A tab reloaded while parked comes back with its new text (the parked state is dropped when its text differs).
 */
import { redo, redoDepth, selectAll, undo, undoDepth } from '@codemirror/commands';
import { EditorState, Transaction, type Extension, type StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { caretOffset, keepCaretVisible } from './caretAnchor';
import { focusCaretCell, focusTableCell, releaseTable, runTableOp, tableTargetListener, type TableOp, type TableTarget } from './tables';
import { type Format } from '../model/formatting';
import { diff, formatView } from './formatCommands';
import { createCommentThread, formatCommentMarker, parseCommentMarkers, normalizeAnchor, serializeCommentThread, effectiveCommentCreationPosition, AGENT_GUIDANCE, hasAgentGuidance } from '../comment-threads';
import { commentThreadCreationChanges } from '../comment-threads/editor/codemirror';
import { createEditorState, modeCompartment, modeExtension, readOnlyCompartment, readOnlyExtension } from './extensions';
import { editorHost } from './host';
import { activeThread, setActiveThread, threadEdit } from './threads';
import { refreshToc } from './toc';
import { tocChange } from '../model/toc';

/** A comment thread's marker: the thread id and the marker's ordinal among those with that id. */
export interface ThreadRef {
  id: string;
  ordinal: number;
}

export interface EditorChange {
  text: string;
  canUndo: boolean;
  canRedo: boolean;
}

export interface EditorSelection {
  from: number;
  to: number;
  /** Viewport position just after the end of a non-empty selection (for the comment button). */
  x: number;
  y: number;
}

export interface EditorHandle {
  undo(): void;
  redo(): void;
  /** Applies a toolbar format to the selection as ordinary editor changes. */
  format(format: Format, url?: string): void;
  /**
   * Replaces the document text (comment-thread operations) as one undoable change; only the differing middle is touched.
   * `caret` then places the caret: after that thread's marker, or at a document offset (a deleted thread's marker position).
   */
  setText(next: string, caret?: ThreadRef | number): void;
  /**
   * The one way every comment action ends: puts the caret directly after the marker of the thread, scrolling the minimum needed
   * (nothing when the marker is visible) and focusing the editor unless `focusOnCommentAction` is false. Returns whether the marker exists.
   */
  placeCaretAfterMarker(thread: ThreadRef): boolean;
  /**
   * Replaces the document with `next` (a reload from the source) as one change touching only the differing middle, so caret and scroll
   * stay put. Editable tabs get an undo entry; a read-only tab (which the facet does not guard here) is updated without history.
   */
  replaceText(next: string): void;
  /** Brings the text at `offset` into view: not at all when it is visible, else by the smallest scroll; `select` also puts the caret there and aligns it to the top. */
  reveal(offset: number, select?: boolean): void;
  /**
   * Opens a thread on the selection `{from, to}` or at a caret offset: the marker goes where `safeMarkerPosition`
   * puts it and the block (with the agent note, once per file) at the end, as one undoable change.
   * Returns the new document text, or throws (e.g. an author name the format cannot hold).
   */
  createThread(target: { from: number; to: number } | number, author: string, body: string): string;
  /** Inserts `![alt](src)` at the caret (replacing the selection) as one undoable change. */
  insertImage(src: string, alt: string): void;
  /** Inserts a table of contents at the caret, or rebuilds the existing one; one undoable change. Returns whether it refreshed one. */
  insertToc(): 'inserted' | 'refreshed';
  /** Copies the selection to the clipboard (throws a clear error when the browser refuses). */
  copy(): Promise<void>;
  /** Copies the selection to the clipboard and deletes it. */
  cut(): Promise<void>;
  /** Replaces the selection with the clipboard text. */
  paste(): Promise<void>;
  selectAll(): void;
  /** Collapses the selection to its end. */
  collapse(): void;
  focus(): void;
  /** Scrolls the caret into view if it is hidden (the visible area shrank, e.g. a virtual keyboard opened); does nothing without focus. */
  scrollCaretIntoView(): void;
  /** Runs a table toolbar action on the focused table cell. */
  tableAction(op: TableOp): void;
  /** Puts the focus back in the table cell the toolbar acts on. */
  focusTableCell(): void;
  /** The toolbar lost focus for good: the caret is no longer in a table. */
  releaseTable(): void;
}

interface Props {
  /** The active tab; each tab keeps its own editor state (text, caret, undo history) and scroll. */
  tabId: number;
  /** The tab's text, used only to create its editor state the first time it is shown. */
  text: string;
  raw: boolean;
  /** The active tab cannot be changed (a pull request is open for its branch): see readOnlyExtension. */
  readOnly: boolean;
  /** Ids of every open tab; the state of a closed tab is dropped. */
  tabIds: number[];
  onChange: (id: number, change: EditorChange) => void;
  onSelection: (selection: EditorSelection | null, head: number) => void;
  /** Path of the document in the active tab; relative images are read from beside it. */
  docPath: string | null;
  resolveImage?: (src: string, docPath: string | null) => Promise<string>;
  /** A 💬 / ✅ marker was clicked. */
  onOpenThread: (id: string, ordinal: number) => void;
  /** The focused table cell changed: null when the caret is not in a table. */
  onTable: (target: TableTarget | null) => void;
  /** Right-click in the text; the caret has already moved there unless it hit the selection. */
  onContextMenu: (x: number, y: number) => void;
  /** Leave the browser's own context menu / long-press selection alone: no preventDefault, no caret move, no onContextMenu call (the phone app). Default false: the desktop right-click menu. */
  nativeContextMenu?: boolean;
  /** `threadKey(id, ordinal)` of the thread shown in detail in the Comments panel, or null/absent: that marker looks active. The app decides; the editor never clears it. */
  activeThreadKey?: string | null;
  /** A tab switch (or closing the active tab) focuses the editor after restoring the tab's scroll. Default true (desktop); false (the phone app) restores the scroll only, so no soft keyboard opens and nothing jumps to the old caret. */
  focusOnTabSwitch?: boolean;
  /** A comment action (create, edit, reply, resolve) focuses the editor after placing the caret. Default true (desktop); false (the phone app) places the caret only, so the soft keyboard stays closed. */
  focusOnCommentAction?: boolean;
}

/** Said when a text-changing operation reaches a read-only tab (the facet only guards user input, not dispatches). */
const READ_ONLY_MESSAGE = 'This document is read-only.';

interface Saved {
  state: EditorState;
  scroll: StateEffect<unknown>;
}

const summary = (state: EditorState): EditorChange => ({
  text: state.doc.toString(),
  canUndo: undoDepth(state) > 0,
  canRedo: redoDepth(state) > 0,
});

async function writeClipboard(text: string): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error('This browser does not allow writing the clipboard; use Ctrl+C.');
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    throw new Error('Clipboard access was denied; use Ctrl+C.');
  }
}

/**
 * The one editor for the document: a single CodeMirror view whose state is swapped when the active tab
 * changes. Everything about editing text is CodeMirror's; this component only hosts it.
 */
export const MarkdownEditor = forwardRef<EditorHandle, Props>(function MarkdownEditor(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const saved = useRef(new Map<number, Saved>());
  const current = useRef<number | null>(null);
  const latest = useRef(props);
  latest.current = props;

  // One listener, part of every tab's state, reports changes of whichever tab is shown.
  const listener = useRef<Extension | null>(null);
  listener.current ??= EditorView.updateListener.of((u) => {
    const id = current.current;
    if (id === null) return;
    if (u.docChanged || u.transactions.some((t) => undoDepth(t.startState) !== undoDepth(t.state) || redoDepth(t.startState) !== redoDepth(t.state))) {
      latest.current.onChange(id, summary(u.state));
    }
    if (u.docChanged || u.selectionSet) {
      const r = u.state.selection.main;
      let sel: EditorSelection | null = null;
      if (!r.empty) {
        const box = u.view.coordsAtPos(r.to);
        sel = { from: r.from, to: r.to, x: (box?.right ?? 0) + 4, y: Math.max(0, (box?.top ?? 0) - 30) };
      }
      latest.current.onSelection(sel, r.head);
    }
  });

  const hostExt = useRef<Extension | null>(null);
  hostExt.current ??= editorHost.of({
    docPath: () => latest.current.docPath,
    openThread: (id, ordinal) => latest.current.onOpenThread(id, ordinal),
    get resolveImage() { return latest.current.resolveImage; },
  });
  const tableExt = useRef<Extension | null>(null);
  tableExt.current ??= tableTargetListener.of((t) => latest.current.onTable(t));
  const extras = () => [listener.current!, hostExt.current!, tableExt.current!];

  useLayoutEffect(() => {
    const { tabId, text, raw, readOnly } = latest.current;
    const v = new EditorView({ state: createEditorState(text, raw, extras(), readOnly), parent: host.current! });
    view.current = v;
    current.current = tabId;
    v.focus();
    return () => {
      v.destroy();
      view.current = null;
    };
  }, []);

  // Switching tabs: park the current state and scroll position, bring the other tab's back.
  useLayoutEffect(() => {
    const v = view.current;
    if (!v || current.current === props.tabId) return;
    if (current.current !== null) saved.current.set(current.current, { state: v.state, scroll: v.scrollSnapshot() });
    current.current = props.tabId;
    // A parked state whose text differs from the tab's (the tab was reloaded while another was shown) is stale: start fresh.
    const parked = saved.current.get(props.tabId);
    const back = parked !== undefined && parked.state.doc.toString() === props.text ? parked : undefined;
    v.setState(back?.state ?? createEditorState(props.text, props.raw, extras(), props.readOnly));
    if (back) v.dispatch({ effects: back.scroll });
    else v.scrollDOM.scrollTop = 0;
    saved.current.delete(props.tabId);
    if (latest.current.focusOnTabSwitch !== false) v.focus();
    else if (v.hasFocus) v.contentDOM.blur();
  }, [props.tabId, props.text, props.raw]);

  // The active thread's marker. After the tab swap: a restored state carries the value it was parked with.
  useLayoutEffect(() => {
    const v = view.current;
    const want = props.activeThreadKey ?? null;
    if (v && v.state.field(activeThread) !== want) v.dispatch({ effects: setActiveThread.of(want) });
  }, [props.activeThreadKey, props.tabId]);

  // Formatted / Raw: the same state, a different mode extension.
  useLayoutEffect(() => {
    const v = view.current;
    if (!v) return;
    const want = modeExtension(props.raw);
    if (modeCompartment.get(v.state) === want) return;
    const before = caretOffset(v);
    v.dispatch({ effects: [modeCompartment.reconfigure(want), keepCaretVisible(v, before, !props.raw)] });
    // The switch button took focus with its click; give it back so the caret shows and keys edit.
    v.focus();
    // Line heights changed: the scroll effect above keeps the caret where it was on screen (centred if it
    // was off-screen; a table in full when the caret is in one); in Formatted, enter the table cell the caret was in.
    if (!props.raw) focusCaretCell(v);
  }, [props.raw, props.tabId]);

  // A tab becomes read-only or editable again: its own state gets the facets through the compartment.
  useLayoutEffect(() => {
    const v = view.current;
    if (!v) return;
    const want = readOnlyExtension(props.readOnly);
    if (readOnlyCompartment.get(v.state) === want) return;
    v.dispatch({ effects: readOnlyCompartment.reconfigure(want) });
  }, [props.readOnly, props.tabId]);

  // Closed tabs release their state.
  useEffect(() => {
    for (const id of saved.current.keys()) if (!props.tabIds.includes(id)) saved.current.delete(id);
  }, [props.tabIds]);

  const placeCaretAfterMarker = ({ id, ordinal }: ThreadRef) => {
    const v = view.current;
    const marker = v && parseCommentMarkers(v.state.doc.toString()).get(id)?.[ordinal];
    if (!v || !marker) return false;
    v.dispatch({ selection: { anchor: marker.to }, effects: EditorView.scrollIntoView(marker.to, { y: 'nearest', yMargin: 20 }) });
    if (latest.current.focusOnCommentAction !== false) v.focus();
    return true;
  };

  useImperativeHandle(
    ref,
    () => ({
      placeCaretAfterMarker,
      tableAction: (op) => view.current && !view.current.state.readOnly && runTableOp(view.current, op),
      focusTableCell: () => view.current && focusTableCell(view.current),
      releaseTable: () => view.current && releaseTable(view.current),
      undo: () => view.current && (undo(view.current), view.current.focus()),
      redo: () => view.current && (redo(view.current), view.current.focus()),
      format(format, url = '') {
        const v = view.current;
        if (!v || v.state.readOnly) return;
        formatView(v, format, url);
        v.focus();
      },
      setText(next, caret) {
        const v = view.current;
        if (!v || v.state.readOnly) return;
        const change = diff(v.state.doc.toString(), next);
        if (change.from === change.to && change.insert === '') return;
        v.dispatch({ changes: change, userEvent: 'input.replace', annotations: threadEdit.of(true) });
        if (typeof caret === 'number') {
          const at = Math.min(caret, v.state.doc.length);
          v.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'nearest', yMargin: 20 }) });
          if (latest.current.focusOnCommentAction !== false) v.focus();
        } else if (caret) placeCaretAfterMarker(caret);
      },
      replaceText(next) {
        const v = view.current;
        if (!v) return;
        const change = diff(v.state.doc.toString(), next);
        if (change.from === change.to && change.insert === '') return;
        v.dispatch({ changes: change, userEvent: 'input.replace', annotations: Transaction.addToHistory.of(!v.state.readOnly) });
      },
      reveal(offset, select = false) {
        const v = view.current;
        if (!v) return;
        const at = Math.min(Math.max(offset, 0), v.state.doc.length);
        v.dispatch({
          ...(select ? { selection: { anchor: at } } : {}),
          effects: EditorView.scrollIntoView(at, { y: select ? 'start' : 'nearest', yMargin: 20 }),
        });
      },
      createThread(target, author, body) {
        const v = view.current;
        if (!v) throw new Error('No document is open.');
        if (v.state.readOnly) throw new Error(READ_ONLY_MESSAGE);
        const selected = typeof target === 'number' ? '' : v.state.sliceDoc(target.from, target.to);
        const thread = createCommentThread(author, body, normalizeAnchor(selected));
        const position =
          typeof target === 'number'
            ? target
            : effectiveCommentCreationPosition({ empty: target.from === target.to, head: target.from, to: target.to }, selected);
        // The note for agents goes just ahead of the first block, once per file.
        const block = `${hasAgentGuidance(v.state.doc.toString()) ? '' : `${AGENT_GUIDANCE}\n\n`}${serializeCommentThread(thread)}\n`;
        v.dispatch({
          changes: commentThreadCreationChanges(v.state, position, formatCommentMarker(thread.id), block),
          userEvent: 'input.thread',
          annotations: threadEdit.of(true),
        });
        placeCaretAfterMarker({ id: thread.id, ordinal: 0 });
        return v.state.doc.toString();
      },
      insertImage(src, alt) {
        const v = view.current;
        if (!v) throw new Error('No document is open.');
        if (v.state.readOnly) throw new Error(READ_ONLY_MESSAGE);
        v.dispatch(v.state.replaceSelection(`![${alt}](${src})`), { userEvent: 'input.image', scrollIntoView: true });
        v.focus();
      },
      insertToc() {
        const v = view.current;
        if (!v) throw new Error('No document is open.');
        if (v.state.readOnly) throw new Error(READ_ONLY_MESSAGE);
        const text = v.state.doc.toString();
        if (refreshToc(v)) {
          v.focus();
          return 'refreshed';
        }
        const { insert, from, to } = tocChange(text, v.state.selection.main.head);
        v.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.toc', scrollIntoView: true });
        v.focus();
        return 'inserted';
      },
      async copy() {
        const v = view.current;
        if (!v) return;
        const { from, to } = v.state.selection.main;
        if (from === to) return;
        await writeClipboard(v.state.sliceDoc(from, to));
        v.focus();
      },
      async cut() {
        const v = view.current;
        if (!v || v.state.readOnly) return;
        const { from, to } = v.state.selection.main;
        if (from === to) return;
        await writeClipboard(v.state.sliceDoc(from, to));
        v.dispatch({ changes: { from, to }, userEvent: 'delete.cut', scrollIntoView: true });
        v.focus();
      },
      async paste() {
        const v = view.current;
        if (!v || v.state.readOnly) return;
        if (!navigator.clipboard?.readText) throw new Error('This browser does not allow reading the clipboard; use Ctrl+V.');
        let clip: string;
        try {
          clip = await navigator.clipboard.readText();
        } catch {
          throw new Error('Clipboard access was denied; use Ctrl+V to paste.');
        }
        v.dispatch(v.state.replaceSelection(clip.replace(/\r\n?/g, '\n')), { userEvent: 'input.paste', scrollIntoView: true });
        v.focus();
      },
      selectAll() {
        const v = view.current;
        if (!v) return;
        selectAll(v);
        v.focus();
      },
      collapse() {
        const v = view.current;
        if (v) v.dispatch({ selection: { anchor: v.state.selection.main.head } });
      },
      focus: () => view.current?.focus(),
      scrollCaretIntoView() {
        const v = view.current;
        if (v?.hasFocus) v.dispatch({ effects: EditorView.scrollIntoView(v.state.selection.main.head, { y: 'nearest', yMargin: 16 }) });
      },
    }),
    [],
  );

  // A click anywhere on the canvas outside the text, below the last line included, puts the caret in the editor.
  const onMouseDown = (e: React.MouseEvent) => {
    const v = view.current;
    if (!v || (e.target instanceof Node && v.contentDOM.contains(e.target))) return;
    e.preventDefault();
    let at = v.state.doc.length;
    if (e.clientY < v.contentDOM.getBoundingClientRect().bottom) {
      try {
        at = v.posAtCoords({ x: e.clientX, y: e.clientY }, false);
      } catch {
        /* no layout: end of the document */
      }
    }
    v.focus();
    v.dispatch({ selection: { anchor: at }, scrollIntoView: true });
  };

  const onContextMenu = (e: React.MouseEvent) => {
    const v = view.current;
    if (latest.current.nativeContextMenu) return;
    if (!v || !(e.target instanceof Node) || !v.contentDOM.contains(e.target)) return;
    e.preventDefault();
    let at: number | null = null;
    try {
      at = v.posAtCoords({ x: e.clientX, y: e.clientY }, false);
    } catch {
      /* no layout: leave the selection as it is */
    }
    const { from, to } = v.state.selection.main;
    if (at !== null && (at < from || at > to || from === to)) v.dispatch({ selection: { anchor: at } });
    v.focus();
    latest.current.onContextMenu(e.clientX, e.clientY);
  };

  return <div ref={host} data-testid="editor" onMouseDown={onMouseDown} onContextMenu={onContextMenu} className="gonq-editor min-h-0 flex-1" />;
});
