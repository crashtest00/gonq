/** MarkdownEditor's focusOnTabSwitch: a tab switch focuses the editor by default (desktop) and leaves it unfocused when false (phone), keeping each tab's caret. */
import { render } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { createRef } from 'react';
import { expect, it } from 'vitest';
import { MarkdownEditor, type EditorHandle } from './MarkdownEditor';

function mount(focusOnTabSwitch?: boolean) {
  const el = (tabId: number) => (
    <MarkdownEditor ref={createRef<EditorHandle>()} tabId={tabId} text={`tab ${tabId} text`} raw={false} readOnly={false} tabIds={[1, 2]} onChange={() => {}} onSelection={() => {}} docPath={null} onOpenThread={() => {}} onTable={() => {}} onContextMenu={() => {}} focusOnTabSwitch={focusOnTabSwitch} />
  );
  const r = render(el(1));
  return { go: (id: number) => r.rerender(el(id)), view: () => EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)! };
}

it('focuses the editor after a tab switch by default', () => {
  const e = mount();
  e.view().contentDOM.blur();
  e.go(2);
  expect(e.view().hasFocus).toBe(true);
});

it('with focusOnTabSwitch=false a switch leaves the editor unfocused, even if it had focus, and keeps the caret per tab', () => {
  const e = mount(false);
  e.view().focus();
  e.view().dispatch({ selection: { anchor: 3 } });
  e.go(2);
  expect(e.view().hasFocus).toBe(false);
  e.go(1);
  expect(e.view().hasFocus).toBe(false);
  expect(e.view().state.selection.main.head).toBe(3);
});
