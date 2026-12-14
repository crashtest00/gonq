/**
 * The mobile GitHub session: <GithubProvider/> runs the shared useGithubController (repository and branch the navigator
 * shows, session branches, change-branch warning, Open Repo, refresh signal) and useGithub() hands it to screens,
 * together with `finishPick` for the repository picker screen. The sign-in dialog is the sign-in screen (useSignInPrompt);
 * the picker is a pushed screen whose result resolves the controller's pickRepo; the change-branch warning is a bottom
 * sheet ("Change branch?"). The commit conflict is the shared choice sheet (shell/dialogs.tsx, Cancel or Overwrite, both leave the tab unsaved). Create branch is a bottom sheet (screens/CreateBranchSheet.tsx, opened by the controller's createBranch dialog). Commit is a bottom sheet (screens/CommitSheet.tsx). Open PR is a pushed screen (screens/OpenPrScreen.tsx) whose promise resolves when it leaves the stack, by Cancel, Close or Back. Choosing a repository opens the navigator sheet (shell/folder's openSheet) on it, back on the screen the picker was opened from.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigatorFollow, type RevealTarget } from '@gonq/editor/controllers/navigatorFollow';
import { useGithubController, type CommitChoice, type CreateBranchDone, type GithubDialogs, type RepoPick } from '@gonq/editor/controllers/github';
import { useSignInPrompt } from '../screens/GitHubSignIn';
import { CommitSheet } from '../screens/CommitSheet';
import { CreateBranchSheet } from '../screens/CreateBranchSheet';
import { OPEN_PR_SCREEN_KEY, openPrScreen, type OpenPrArgs } from '../screens/OpenPrScreen';
import { repoPickerScreen } from '../screens/RepoPicker';
import { BottomSheet } from './BottomSheet';
import { useDialogs } from './dialogs';
import { useCommitGithubRef, useDocuments } from './documents';
import { useNotices } from './notices';
import { useFolder } from './folder';
import { useNavigator } from './StackNavigator';

export type Github = ReturnType<typeof useGithubController> & {
  /** Resolves the picker's promise (and closes the picker screen); called by the picker screen. */
  finishPick(result: RepoPick): void;
  /** The folders to expand above the file the navigator follows to (shared follow rule), for the repo and folder trees. */
  reveal: RevealTarget | null;
};

const GithubContext = createContext<Github | null>(null);

export function useGithub(): Github {
  const ctx = useContext(GithubContext);
  if (!ctx) throw new Error('useGithub needs a <GithubProvider>');
  return ctx;
}

export function GithubProvider({ children }: { children: ReactNode }) {
  const { session } = useDocuments();
  const commitRef = useCommitGithubRef();
  const { setError, setNotice } = useNotices();
  const { confirmConflict } = useDialogs();
  const nav = useNavigator();
  const navRef = useRef(nav);
  navRef.current = nav;
  const signIn = useSignInPrompt();
  const folder = useFolder();
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const prDone = useRef<(() => void) | null>(null);
  const picking = useRef<((r: RepoPick) => void) | null>(null);
  const [creating, setCreating] = useState<{ args: Parameters<GithubDialogs['createBranch']>[0]; done: (r: CreateBranchDone | null) => void } | null>(null);
  const [committing, setCommitting] = useState<{ target: Parameters<GithubDialogs['chooseCommit']>[0]; answer: (c: CommitChoice) => void } | null>(null);
  const [warning, setWarning] = useState<{ name: string; answer: (ok: boolean) => void } | null>(null);

  const finishPick = useCallback((result: RepoPick) => {
    const resolve = picking.current;
    picking.current = null;
    resolve?.(result);
    navRef.current.pop();
  }, []);

  const gh = useGithubController({
    session,
    dialogs: {
      signIn,
      pickRepo: () =>
        new Promise<RepoPick>((resolve) => {
          picking.current = resolve;
          navRef.current.push(repoPickerScreen);
        }),
      confirmBranchChange: (name) => new Promise<boolean>((answer) => setWarning({ name, answer })),
      chooseCommit: (target) => new Promise<CommitChoice>((answer) => setCommitting({ target, answer })),
      showConflict: (conflict) => confirmConflict(conflict),
      createBranch: (args) => new Promise<CreateBranchDone | null>((done) => setCreating({ args, done })),
      openPr: (args: OpenPrArgs) =>
        new Promise<void>((resolve) => {
          prDone.current = resolve;
          navRef.current.push(openPrScreen(args));
        }),
    },
    onError: setError,
    onNotice: setNotice,
    // The picker returns to the screen it was opened from; the navigator sheet opens on the chosen repository.
    onRepoChosen: () => folderRef.current.openSheet(),
  });

  // The navigator follows the active tab (local, GitHub), also while the sheet is closed.
  const reveal = useNavigatorFollow({
    session,
    folder: folder.folder,
    repo: gh.repo,
    showFolder: (f) => {
      folder.showFolder(f);
      gh.setRepo(null);
    },
    showRepo: gh.setRepo,
  });

  // Save and Commit… on a GitHub tab commit through the controller.
  commitRef.current = gh.commitGithub;

  // Leaving the picker with Back closes it.
  const pickerOpen = nav.stack.some((s) => s.key === repoPickerScreen.key);
  useEffect(() => {
    if (!pickerOpen && picking.current !== null) {
      const resolve = picking.current;
      picking.current = null;
      resolve({ kind: 'closed' });
    }
  }, [pickerOpen]);

  // Leaving the Open PR screen (Cancel, Close or Back) ends the controller's openPr.
  const prOpen = nav.stack.some((s) => s.key === OPEN_PR_SCREEN_KEY);
  useEffect(() => {
    if (!prOpen && prDone.current !== null) {
      const resolve = prDone.current;
      prDone.current = null;
      resolve();
    }
  }, [prOpen]);

  // Cancel is focused when the warning opens, as on desktop.
  const cancelRef = useRef<HTMLButtonElement>(null);
  const warned = warning !== null;
  useEffect(() => {
    if (warned) cancelRef.current?.focus();
  }, [warned]);
  const answer = (ok: boolean) => {
    warning?.answer(ok);
    setWarning(null);
  };
  return (
    <GithubContext.Provider value={{ ...gh, finishPick, reveal }}>
      {children}
      {committing !== null && (
        <CommitSheet
          {...committing.target}
          onChoose={(choice) => {
            // The sheet closes before the commit runs.
            setCommitting(null);
            committing.answer(choice);
          }}
        />
      )}
      {creating !== null && (
        <CreateBranchSheet
          {...creating.args}
          onClose={(result) => {
            creating.done(result);
            setCreating(null);
          }}
        />
      )}
      <BottomSheet open={warning !== null} title="Change branch?" onClose={() => answer(false)}>
        <p style={{ margin: 0 }}>
          Changing branches will close {warning?.name}, and any uncommitted changes will be permanently lost.
        </p>
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <button type="button" ref={cancelRef} className="m-tap" style={{ border: '1px solid var(--border)', flex: 1 }} onClick={() => answer(false)}>
            Cancel
          </button>
          <button type="button" className="m-tap" style={{ background: 'var(--destructive)', color: 'var(--destructive-foreground)', flex: 1 }} onClick={() => answer(true)}>
            Close document
          </button>
        </div>
      </BottomSheet>
    </GithubContext.Provider>
  );
}
