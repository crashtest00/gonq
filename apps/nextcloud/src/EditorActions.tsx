/** Nextcloud controls for shared formatting, history, adding comments and contextual table actions, including HTTPS link insertion. */
import { externalUrl } from './platform/external';
import { t } from './l10n';
import { useRef, type RefObject } from 'react';
import type { EditorHandle } from '@gonq/editor/editor/MarkdownEditor';
import { FORMATS } from '@gonq/editor/editor/formatTools';
import { TOOLS } from '@gonq/editor/editor/tableTools';
import type { TableTarget } from '@gonq/editor/editor/tables';

interface EditorActionsProps {
  editor: RefObject<EditorHandle>;
  readOnly: boolean;
  raw: boolean;
  onRawChange(raw: boolean): void;
  onAddComment(trigger: HTMLButtonElement): void;
}

export function EditorActions({ editor, readOnly, raw, onRawChange, onAddComment }: EditorActionsProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <div className="nc-controls" role="group" aria-label={t("Editor controls")}>
      <label className="nc-mode">
        <input type="checkbox" role="switch" checked={raw} onChange={(event) => onRawChange(event.target.checked)} />
        {t("Raw Markdown")}
      </label>
      <button type="button" className="nc-btn" disabled={readOnly} onClick={() => editor.current?.undo()}>{t("Undo")}</button>
      <button type="button" className="nc-btn" disabled={readOnly} onClick={() => editor.current?.redo()}>{t("Redo")}</button>
      <button type="button" className="nc-btn" disabled={readOnly} onClick={(event) => onAddComment(event.currentTarget)}>{t("Add comment")}</button>
      {FORMATS.map(({ format, label, icon: Icon }) => (
        <button
          key={format}
          type="button"
          className="nc-btn nc-icon"
          title={t(label)}
          aria-label={t(label)}
          disabled={readOnly}
          onClick={() => {
            if (format === 'link') dialog.current?.showModal();
            else editor.current?.format(format);
          }}
        >
          <Icon size={20} aria-hidden="true" />
        </button>
      ))}
      <dialog
        ref={dialog}
        className="nc-dialog"
        aria-labelledby="gonq-link-title"
        onClose={(event) => {
          const form = event.currentTarget.querySelector('form');
          form?.reset();
          (form?.elements.namedItem('url') as HTMLInputElement | null)?.setCustomValidity('');
        }}
      >
        <form onSubmit={(event) => {
          event.preventDefault();
          if (readOnly) return;
          const url = String(new FormData(event.currentTarget).get('url'));
          const href = externalUrl(url);
          const input = event.currentTarget.elements.namedItem('url') as HTMLInputElement;
          if (!href) {
            input.setCustomValidity(t("Enter an HTTPS URL without credentials."));
            input.reportValidity();
            return;
          }
          dialog.current?.close();
          editor.current?.format('link', href.replace(/[(]/g, '%28').replace(/[)]/g, '%29'));
        }}>
          <h2 id="gonq-link-title">{t("Insert link")}</h2>
          <label className="nc-url">{t("URL")} <input name="url" type="url" required onInput={(event) => event.currentTarget.setCustomValidity('')} /></label>
          <div className="nc-actions">
            <button type="button" className="nc-btn" onClick={() => dialog.current?.close()}>{t("Cancel")}</button>
            <button type="submit" className="nc-btn nc-btn-primary" disabled={readOnly}>{t("Insert")}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

export function TableActions({ editor, target }: { editor: RefObject<EditorHandle>; target: TableTarget }) {
  return (
    <div
      className="nc-controls"
      role="group"
      aria-label={t("Table actions")}
      data-table-toolbar
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Element) || (!event.currentTarget.contains(next) && !next.closest('.cm-editor'))) {
          editor.current?.releaseTable();
        }
      }}
    >
      {TOOLS.map(({ op, label, icon }) => (
        <button
          key={op}
          className="nc-btn nc-icon"
          type="button"
          aria-label={t(label)}
          title={t(label)}
          aria-pressed={op === 'left' || op === 'center' || op === 'right' ? target.align === op : undefined}
          disabled={target.disabled.includes(op)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => editor.current?.tableAction(op)}
        >
          {icon}
        </button>
      ))}
    </div>
  );
}
