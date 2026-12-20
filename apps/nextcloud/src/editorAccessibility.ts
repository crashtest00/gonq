/** Gives shared editor widgets localized names and keyboard activation in the Nextcloud host. */
import { useEffect, type RefObject } from 'react';
import { t } from './l10n';

export function useEditorAccessibility(root: RefObject<HTMLDivElement>, ready: boolean, readOnly: boolean): void {
  useEffect(() => {
    const host = root.current;
    if (!ready || !host) return;

    const sync = () => {
      host.querySelector('.cm-content')?.setAttribute('aria-label', t('Markdown editor'));
      host.querySelectorAll<HTMLElement>('.cm-thread-marker').forEach((marker) => {
        marker.tabIndex = 0;
        marker.setAttribute('aria-label', marker.classList.contains('cm-thread-open')
          ? t('Open comment thread') : t('Resolved comment thread'));
      });
      host.querySelectorAll<HTMLElement>('.cm-task-box').forEach((box) => {
        box.tabIndex = readOnly ? -1 : 0;
        box.setAttribute('aria-label', t('Task'));
        box.setAttribute('aria-disabled', String(readOnly));
      });
      host.querySelectorAll<HTMLButtonElement>('.cm-toc-refresh').forEach((button) => {
        const label = button.previousElementSibling;
        const contents = t('Contents');
        const refresh = t('Refresh');
        if (label && label.textContent !== contents) label.textContent = contents;
        if (button.textContent !== refresh) button.textContent = refresh;
        button.title = t('Rebuild the contents from the current headings');
        button.setAttribute('aria-label', t('Refresh table of contents'));
        button.disabled = readOnly;
      });
    };
    const activate = (event: KeyboardEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.matches('.cm-thread-marker, .cm-task-box')) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (target.matches('.cm-thread-marker')) target.click();
      else if (!readOnly) {
        target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        // Toggling a task recreates its widget, so restore a stable focus target.
        host.querySelector<HTMLElement>('.cm-content')?.focus();
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(host, { childList: true, subtree: true });
    host.addEventListener('keydown', activate, true);
    return () => {
      observer.disconnect();
      host.removeEventListener('keydown', activate, true);
    };
  }, [root, ready, readOnly]);
}
