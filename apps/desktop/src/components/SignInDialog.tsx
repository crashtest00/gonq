/**
 * The GitHub sign-in dialog: GitHubSignInPanel (the shared device-flow panel) in a dialog of its own, with no Author
 * name field and no Settings Save/Cancel. Opened by Settings > GitHub > Sign In, the GitHub menu and Open Repo / Open PR
 * while signed out. `onClose` says whether the user is signed in on the way out; closing it stops the polling.
 */
import { useEffect, useRef } from 'react';
import { GitHubSignInPanel } from './GitHubSignInPanel';

export function SignInDialog({ onClose }: { onClose: (signedIn: boolean) => void }) {
  /** Set once GitHub approved the sign-in, so Escape after approval still reports it. */
  const approved = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  // Focus inside the dialog so Escape reaches it; the panel's own buttons take focus from here.
  useEffect(() => box.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim">
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="github-signin-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose(approved.current);
        }}
        className="w-[380px] max-w-[90vw] rounded-container border border-border bg-surface p-5 outline-none [box-shadow:var(--shadow-dialog)] [&>section]:mb-0 [&>section]:border-0 [&>section]:p-0"
      >
        <GitHubSignInPanel
          onApproved={() => {
            approved.current = true;
          }}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
