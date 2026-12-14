/** Warning shown before File > Reload replaces a document that has unsaved changes with what is on disk. */
import { useEffect, useRef } from 'react';

const button =
  'h-8 rounded-control border px-3 text-[13px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** `onChoose(true)` discards the unsaved changes and reloads; `onChoose(false)` cancels. */
export function ReloadDialog({ name, onChoose }: { name: string; onChoose: (discard: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reload-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onChoose(false);
        }}
        className="w-[380px] rounded-container border border-border bg-surface p-5 [box-shadow:var(--shadow-dialog)]"
      >
        <h2 id="reload-title" className="m-0 mb-2 text-[15px] font-semibold">
          Reload {name}?
        </h2>
        <p className="m-0 mb-5 text-[13px] text-muted-foreground">Your unsaved changes will be discarded and the file read again from its source.</p>
        <div className="flex justify-end gap-2">
          <button type="button" ref={cancelRef} onClick={() => onChoose(false)} className={`${button} border-border bg-transparent`}>
            Cancel
          </button>
          <button type="button" onClick={() => onChoose(true)} className={`${button} border-destructive bg-transparent text-destructive`}>
            Discard and reload
          </button>
        </div>
      </div>
    </div>
  );
}
