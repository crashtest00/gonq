"""Exercise NC-12 rejection and redaction without starting a server or browser."""
import contextlib
import io
from pathlib import Path
import runpy
import subprocess
from unittest.mock import patch

gate = runpy.run_path(str(Path(__file__).with_name('check-installed.py')))
secret = 'private-fixture-marker'


def incomplete(args, **kwargs):
    if '--log-junit' in args:
        tests = ''.join(f'<testcase name="{name}"/>' for name in gate['required'] if 'Csrf' not in name)
        Path(args[-1]).write_text(f'<testsuite>{tests}<system-out>{secret}</system-out></testsuite>')
    return subprocess.CompletedProcess(args, 0, secret)


for suite in ('integration', 'browser'):
    output = io.StringIO()
    with patch('subprocess.run', incomplete), contextlib.redirect_stdout(output):
        try:
            gate[suite]()
        except SystemExit as exc:
            assert exc.code == 1
        else:
            raise AssertionError(f'{suite} accepted incomplete results')
    assert 'FAIL' in output.getvalue() and secret not in output.getvalue()
    print('PASS incomplete', suite, 'blocked and redacted')

# A browser run from a different archive cannot satisfy the gate.
matrix = 'Text 1.0\nSQLite 3.0\nNextcloud 35.0.4; PHP 8.3.30; Playwright 1.64.0; Chromium 1.0'
identity = 'SHA ' + 'a' * 40 + '; archive app.tar.gz SHA256 '
for digest, reason in [('0', 'browser source or archive mismatch'), ('1', 'browser did not complete')]:
    result = subprocess.CompletedProcess([], 0, f'{matrix}\n{identity}{digest * 64}\n{secret}')
    output = io.StringIO()
    with patch.dict('os.environ', GONQ_ARCHIVE='app.tar.gz', GONQ_ARCHIVE_SHA256='1' * 64,
                    GONQ_SOURCE_SHA='a' * 40), patch('subprocess.run', return_value=result), \
            contextlib.redirect_stdout(output):
        try:
            gate['browser']()
        except SystemExit as exc:
            assert exc.code == 1
        else:
            raise AssertionError('accepted invalid browser evidence')
    assert reason in output.getvalue() and secret not in output.getvalue()
    print('PASS rejected:', reason)
