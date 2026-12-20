/** Applies Nextcloud read-only policy and supplies localized CodeMirror interface phrases. */
import { t } from '../l10n';
import { EditorState, type Extension } from '@codemirror/state';
import { createEditorState as createSharedEditorState } from '@gonq/editor/editor/extensions';

export {
  modeCompartment, modeExtension, readOnlyCompartment, readOnlyExtension,
} from '@gonq/editor/editor/extensions';

let loadingSource = false;

/** The document controller may load an authoritative server copy after editing access is lost. */
export function replaceFromSource(replace: () => void): void {
  loadingSource = true;
  try {
    replace();
  } finally {
    loadingSource = false;
  }
}

const readOnlyGuard = EditorState.changeFilter.of((transaction) => (
  !transaction.startState.readOnly || loadingSource
));

export function createEditorState(text: string, raw: boolean, extra: Extension, readOnly: boolean): EditorState {
  const phrases = EditorState.phrases.of({
    Find: t('Find'),
    Replace: t('Replace'),
    next: t('next'),
    previous: t('previous'),
    all: t('all'),
    'match case': t('match case'),
    regexp: t('regexp'),
    'by word': t('by word'),
    replace: t('replace'),
    'replace all': t('replace all'),
    close: t('close'),
    'current match': t('current match'),
    'on line': t('on line'),
    'replaced match on line $': t('replaced match on line $'),
    'replaced $ matches': t('replaced $ matches'),
    'Go to line': t('Go to line'),
    go: t('go'),
    'Control character': t('Control character'),
  });
  return createSharedEditorState(text, raw, [extra, readOnlyGuard, phrases], readOnly);
}
