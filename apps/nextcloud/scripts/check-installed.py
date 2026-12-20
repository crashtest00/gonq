"""Require installed NC-12 suites and emit only allowlisted diagnostics for CI."""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET

# A green PHPUnit exit alone can also mean an older checkout or partial discovery.
required = {
    'testAppIsRegisteredAtVersionAndTargetsOnlyThisNextcloud',
    'testEmptyMarkdownCreationAndOpen',
    'testRealSaveWritesFileAndVersionMatchesDav',
    'testDeletedFileIsNotFoundAndDraftCanBeRetried',
    'testMovedFileIsRejectedWithoutWriting',
    'testReplacedFileAtSamePathIsRejected',
    'testDocumentAndAssetAccessAreIndependentAndRevocable',
    'testUnsafeReferencesAndUnsupportedResponsesFailClosed',
    'testOverlappingGonqSavesFromTwoClientsNeverBothWin',
    'testGateDavPutPausedAfterPreconditionVersusGonqSave',
    'testGateDavPutVersusGonqSaveNeverBothSucceed',
    'testGateTwoDavPutsSameIfMatchNeverBothSucceed',
    'testPermissionRevokedToReadOnlyIsForbiddenAndFileUntouched',
    'testInaccessibleIdAndMismatchedPathCannotWriteOrDiscloseFiles',
    'testBrowserSaveRequiresLiveSessionAndValidCsrfToken',
    'testFailedStorageWriteReturnsSafeErrorAndReleasesLocks',
}


def fail(reason):
    print('FAIL', reason)
    raise SystemExit(1)


def integration():
    with tempfile.TemporaryDirectory() as directory:
        report = Path(directory) / 'results.xml'
        print('scripts/run-tests.sh --fail-on-skipped --fail-on-incomplete --log-junit <private>', flush=True)
        result = subprocess.run(['scripts/run-tests.sh', '--fail-on-skipped', '--fail-on-incomplete',
                                 '--log-junit', report], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not report.exists():
            fail('server setup or missing PHPUnit report')
        try:
            cases = ET.parse(report).findall('.//testcase')
        except ET.ParseError:
            fail('invalid PHPUnit report')
        passed = {case.get('name') for case in cases if not len(case)}
        print(f'PHPUnit cases: {len(cases)}')
        for name in sorted(required):
            print('PASS' if name in passed else 'FAILED OR MISSING', name)
        if result.returncode or not required <= passed:
            fail('installed integration')


def browser():
    print('scripts/run-tests.sh --installed-browser', flush=True)
    result = subprocess.run(['scripts/run-tests.sh', '--installed-browser'],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
    lines = result.stdout.splitlines()
    for pattern in (r'Text [0-9.]+', r'SQLite [0-9.]+',
                    r'Nextcloud 35\.0\.4; PHP 8\.3\.30; Playwright 1\.64\.0; Chromium [0-9.]+'):
        version = next((line for line in lines if re.fullmatch(pattern, line)), None)
        if not version:
            fail('browser setup or unsupported matrix')
        print(version)
    archive = Path(os.environ["GONQ_ARCHIVE"])
    digest = os.environ["GONQ_ARCHIVE_SHA256"]
    sha = os.environ["GONQ_SOURCE_SHA"]
    if f"SHA {sha}; archive {archive.name} SHA256 {digest}" not in lines:
        fail("browser source or archive mismatch")
    for stage in (
        'configuration', 'matrix and login', 'Markdown creation', 'Files launch, save and reopen',
        'Text opens Markdown alongside Gonq', 'account share setup', 'read-only and writable account shares',
        'two independent sessions conflict without losing edits', 'stale draft restore and discard',
        'embedded comment creation', 'relative media and safe rendering', 'live theme changes',
        # The final keyboard, viewport and unsaved-return stage emits this completion marker.
        'all installed browser stages',
    ):
        if 'PASS ' + stage not in lines:
            fail('browser did not complete ' + stage)
        print('PASS', stage)
    if result.returncode:
        fail('browser process')


if __name__ == '__main__':
    if not Path(os.environ['GONQ_ARCHIVE']).is_file():
        fail('missing archive')
    digest = hashlib.sha256(Path(os.environ["GONQ_ARCHIVE"]).read_bytes()).hexdigest()
    os.environ["GONQ_ARCHIVE_SHA256"] = digest
    print("Installed archive SHA256", digest)
    integration()
    browser()
