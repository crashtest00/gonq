/** Applies the Nextcloud read-only policy at the shared editor's transaction boundary. */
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
  return createSharedEditorState(text, raw, [extra, readOnlyGuard], readOnly);
}
