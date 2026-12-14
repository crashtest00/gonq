/** openLink: Ctrl/Cmd+click on a link opens it in the default browser (desktop) or a new tab (web); a failed native open goes to the handler set with setLinkErrorHandler (the app's error banner). */
import { openExternal, opensExternallyNatively } from '../platform/external';

let onLinkError: ((message: string) => void) | null = null;

/** Registers where openLink reports a link that could not be opened; returns the function that unregisters it. */
export function setLinkErrorHandler(handler: (message: string) => void): () => void {
  onLinkError = handler;
  return () => {
    if (onLinkError === handler) onLinkError = null;
  };
}

/** Ctrl/Cmd+click on a link: the default browser on desktop, a new tab on the web. */
export function openLink(href: string): void {
  if (opensExternallyNatively()) {
    openExternal(href).catch((e: unknown) => {
      const reason = e instanceof Error ? e.message : String(e);
      onLinkError?.(`Could not open ${href}: ${reason}`);
    });
  } else window.open(href, '_blank', 'noopener,noreferrer');
}
