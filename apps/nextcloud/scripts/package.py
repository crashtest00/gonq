"""Produce or verify the canonical Gonq development archive against the current build."""
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import xml.etree.ElementTree as ET


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def manifest():
    info = 'appinfo/info.xml'
    subprocess.run(['xmllint', '--nonet', '--noout', '--schema', 'scripts/info.xsd', info], check=True)
    root = ET.parse(info)
    require(root.findtext('id') == 'gonq' and root.findtext('licence') == 'agpl', 'unexpected app or license')
    for tag, version in [('php', '8.3.30'), ('nextcloud', '35.0.4')]:
        dep = root.find('dependencies/' + tag)
        require(dep is not None and dep.get('min-version') == dep.get('max-version') == version,
                'unexpected dependency: ' + tag)
    for package in ['package.json', '../../package.json']:
        require(json.loads(Path(package).read_text())['version'] == root.findtext('version') == '0.3.0',
                'version mismatch: ' + package)

    names = [info, 'appinfo/routes.php', 'templates/main.php', 'img/app.svg', 'img/app-dark.svg',
             'LICENSE', 'CHANGELOG.md', 'l10n/de.js', 'l10n/de.json', 'js/gonq-files-action.js',
             'dist/assets/gonq-editor.js', 'dist/assets/gonq-editor.css',
             'lib/AppInfo/Application.php', 'lib/Controller/DocumentController.php',
             'lib/Controller/PageController.php', 'lib/Dav/FreshIfMatchPlugin.php',
             'lib/Listener/AddDavPluginListener.php', 'lib/Listener/LoadFilesScriptsListener.php',
             'lib/Service/DocumentException.php', 'lib/Service/DocumentService.php']
    files = {name: Path(name) for name in names}
    css = files['dist/assets/gonq-editor.css']
    for url in re.findall(r'url\(([^)]+)\)', css.read_text()):
        url = url.strip(" '\"")
        if url.startswith('data:'):
            continue
        require(re.fullmatch(r'\./[\w-]+\.woff2?', url), 'unexpected asset: ' + url)
        font = css.parent / url
        files[str(font)] = font
    for family in ['jetbrains-mono', 'public-sans']:
        files['licenses/' + family + '.txt'] = Path('../../node_modules/@fontsource') / family / 'LICENSE'
    return files


def archive():
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode='w', format=tarfile.USTAR_FORMAT) as tar:
        for name, path in sorted(manifest().items()):
            require(path.is_file() and path.resolve() == Path(os.path.abspath(path)), 'missing or linked: ' + name)
            data = path.read_bytes()
            require(data, 'empty: ' + name)
            if name.endswith(('.js', '.css')):
                require(b'sourceMappingURL=' not in data, 'source map: ' + name)
            entry = tarfile.TarInfo('gonq/' + name)
            entry.size = len(data)
            tar.addfile(entry, io.BytesIO(data))
    with io.BytesIO() as result:
        with gzip.GzipFile(fileobj=result, mode='wb', mtime=0) as stream:
            stream.write(output.getvalue())
        return result.getvalue()


if __name__ == '__main__':
    path = Path('artifacts/gonq-nextcloud-0.3.0.tar.gz')
    checksum = path.with_suffix('.gz.sha256')
    data = archive()
    digest = f'{hashlib.sha256(data).hexdigest()}  {path.name}\n'
    if sys.argv[1:] == ['build']:
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(data)
        checksum.write_text(digest)
    elif sys.argv[1:] == ['verify']:
        require(path.read_bytes() == data, 'archive differs from canonical build')
        require(checksum.read_text() == digest, 'checksum mismatch')
    else:
        raise SystemExit('expected build or verify')
    print(digest.strip())
