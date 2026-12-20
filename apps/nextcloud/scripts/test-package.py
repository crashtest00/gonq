"""Run negative verification cases against an isolated copy of the built app."""
from pathlib import Path
import shutil
import subprocess
import tempfile

verify = ['python3', 'scripts/package.py', 'verify']
archive = 'artifacts/gonq-nextcloud-0.3.0.tar.gz'
info = 'appinfo/info.xml'

with tempfile.TemporaryDirectory(dir='..') as directory:
    fixture = Path(directory)
    for name in ['appinfo', 'artifacts', 'dist', 'img', 'js', 'l10n', 'lib', 'templates', 'scripts']:
        shutil.copytree(name, fixture / name)
    for name in ['package.json', 'LICENSE', 'CHANGELOG.md']:
        shutil.copy(name, fixture)
    subprocess.run(verify, cwd=fixture, check=True)
    metadata = Path(info).read_bytes()
    for name, replacement, error in [
        (archive, Path(archive).read_bytes() + b'extra', 'archive differs'),
        (archive + '.sha256', b'wrong', 'checksum mismatch'),
        (info, b'<info/>', 'fails to validate'),
        (info, metadata.replace(b'<id>gonq', b'<id>other'), 'unexpected app'),
        (info, metadata.replace(b'8.3.30', b'8.3.29'), 'unexpected dependency'),
        (info, metadata.replace(b'35.0.4', b'35.0.3'), 'unexpected dependency'),
        (info, metadata.replace(b'0.3.0', b'0.3.1'), 'version mismatch'),
        ('lib/Service/DocumentService.php', b'', 'empty:'),
        ('dist/assets/gonq-editor.css', b'url(../secret)', 'unexpected asset'),
        ('js/gonq-files-action.js', b'//# sourceMappingURL=test.map', 'source map'),
    ]:
        path = fixture / name
        path.write_bytes(replacement)
        result = subprocess.run(verify, cwd=fixture, capture_output=True, text=True)
        if not result.returncode or error not in result.stderr:
            raise SystemExit(f'expected {error} for {name}, got {result.stderr}')
        shutil.copy(name, path)
        print('Rejected', error, name)
