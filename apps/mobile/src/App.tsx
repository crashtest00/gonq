/**
 * The mobile app root: notices (LinkErrors routes openLink failures to the error banner), the Back stack (shell/back.tsx, the Android system Back key; BackNavigation is the navigator's default) and navigator providers around the phone shell. It starts on the splash and
 * replaces it with the Documents home after `splashMs` (default 800 ms). ThemeProvider runs the saved theme. DocumentProvider holds the shared document session. GithubProvider runs the shared GitHub controller (Open Repo, the repo screen, and ensureSignedIn opening the sign-in screen). CommentsProvider holds the Comments sheet state and the new-comment draft. CommandHostProvider builds the registry CommandContext the ⋯ menu and the AddCommentBar run against (inside CommentsProvider: Add Comment starts the draft). DialogsProvider shows the unsaved-changes and conflict sheets. FolderProvider holds the opened local folder, whether the navigator sheet is open and the Save as name prompt; FolderSheet (the navigator sheet: repo tree or local folder) is rendered inside GithubProvider. OutlineProvider holds the Outline drawer state. EditorBridge opens the editor screen when a document opens.
 */
import { useEffect } from 'react';
import { setLinkErrorHandler } from '@gonq/editor/editor/openLink';
import { NoticesProvider, useNotices } from './shell/notices';
import { BackProvider } from './shell/back';
import { BackNavigation } from './shell/BackNavigation';
import { DialogsProvider } from './shell/dialogs';
import { OutlineProvider } from './shell/outline';
import { DocumentProvider } from './shell/documents';
import { ThemeProvider } from './shell/theme';
import { NavigatorProvider, StackNavigator, useNavigator } from './shell/StackNavigator';
import { PhoneShell } from './shell/PhoneShell';
import { GithubProvider } from './shell/github';
import { FolderProvider } from './shell/folder';
import { CommandHostProvider } from './shell/commandContext';
import { CommentsProvider } from './shell/comments';
import { FolderSheet } from './screens/FolderSheet';
import { EditorBridge } from './screens/EditorScreen';
import { documentsScreen, splashScreen } from './screens/screens';

function SplashTimer({ ms }: { ms: number }) {
  const { top, replace } = useNavigator();
  useEffect(() => {
    if (top.key !== splashScreen.key) return;
    const t = setTimeout(() => replace(documentsScreen), ms);
    return () => clearTimeout(t);
  }, [top.key, ms, replace]);
  return null;
}

/** Sends a link openLink refused or failed to open to the notices banner. */
function LinkErrors() {
  const { setError } = useNotices();
  useEffect(() => setLinkErrorHandler(setError), [setError]);
  return null;
}

export default function App({ splashMs = 800 }: { splashMs?: number }) {
  return (
    <NoticesProvider>
      <LinkErrors />
      <BackProvider>
      <ThemeProvider>
        <DialogsProvider>
        <DocumentProvider>
          <NavigatorProvider initial={splashScreen}>
            <SplashTimer ms={splashMs} />
            <BackNavigation />
            <FolderProvider>
              <GithubProvider>
                <EditorBridge />
                <FolderSheet />
                <CommentsProvider>
                  <CommandHostProvider>
                    <OutlineProvider>
                      <PhoneShell>
                        <StackNavigator />
                      </PhoneShell>
                    </OutlineProvider>
                  </CommandHostProvider>
                </CommentsProvider>
              </GithubProvider>
            </FolderProvider>
          </NavigatorProvider>
        </DocumentProvider>
        </DialogsProvider>
      </ThemeProvider>
      </BackProvider>
    </NoticesProvider>
  );
}
