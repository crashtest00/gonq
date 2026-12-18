/** FileAccess contracts for picker-based shells and hosts that open a versioned document. */
import type { GithubDocument } from '../platform/github';
import type { LocalStat } from '../platform/local';
import type { RemoteStat } from '../platform/remote';

export interface OpenedDocument {
  name: string;
  /** Absolute path on disk; null when opened through the browser fallback. */
  path: string | null;
  /** The file's text exactly as read: the source of truth, never normalised. */
  text: string;
  /** ssh:// documents only: the server's version when it was read. */
  remote?: RemoteStat;
  /** github:// documents only: where the text came from, as GitHub reported it. */
  github?: GithubDocument;
  /** local:// documents only: the file's size and modified time when it was read, sent back as `expected` on save. */
  local?: LocalStat;
}

/** What a document is called and where it lives after it has been written. */
export interface SavedDocument {
  name: string;
  path: string | null;
  /** ssh:// documents only: the server's version just written. */
  remote?: RemoteStat;
  /** local:// documents only: the stat just written. */
  local?: LocalStat;
  /** Set on the first in-place (non-atomic) save to a host: the host to tell the user about. */
  inPlaceHost?: string;
}

export interface SaveOptions {
  /** Overwrite a copy that changed on the server (the user chose Overwrite). */
  force?: boolean;
}

/** Returns true for a path that must not be written (another open tab already holds it). */
export type PathTaken = (path: string) => boolean;

interface PickerFileAccess {
  /** Resolves null when the user cancels. Rejects (NotUtf8Error, ...) when the file cannot be opened. */
  pickDocument(): Promise<OpenedDocument | null>;
  /**
   * Writes the text to the document's own path, or asks where to put it when it has none.
   * Resolves null when the user cancels. Rejects when the file cannot be written.
   */
  saveDocument(
    doc: { name: string; path: string | null; text: string; remote?: RemoteStat; local?: LocalStat },
    taken?: PathTaken,
    options?: SaveOptions,
  ): Promise<SavedDocument | null>;
  /**
   * Before a plain file (desktop path or content://) is overwritten: reads it again and rejects with RemoteConflictError
   * (the one conflict type of every source) when it differs from `original`, the text as last read or saved, or is gone.
   * Does nothing for ssh://, local:// and github:// (they compare versions inside their own write) and in the browser.
   */
  assertUnchanged?(path: string, name: string, original: string): Promise<void>;
  /** Always asks where to put the file. Resolves null when the user cancels. */
  saveDocumentAs(doc: { name: string; text: string }, taken?: PathTaken): Promise<SavedDocument | null>;
  /** Reads a known file (desktop only; absent in the browser). Rejects when it cannot be opened. */
  openPath?(path: string): Promise<OpenedDocument>;
}

interface VersionedFileAccess<Document> {
  read(): Promise<Document>;
  save(content: string, expectedVersion: string): Promise<{ version: string }>;
}

/** Picker-based access by default, or access to the single versioned file selected by the host. */
export type FileAccess<Mode extends 'picker' | 'versioned' = 'picker', Document = never> =
  Mode extends 'versioned' ? VersionedFileAccess<Document> : PickerFileAccess;
