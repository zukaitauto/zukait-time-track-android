"""Compare fresh Supabase get_edge_function JSON exports with the reviewed V433 source."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PREFIX = 'supabase/functions/workshop-api/'
BASE = 'e512804889f92e19781516cd940ca06ad5f44d7a'
CANDIDATE = '3ff82206e5054726325e6268a9173720eabc1e26'


def require(ok, message):
    if not ok:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def check_export(export, record, ref, project):
    require(export['slug'] == record['function'] and export['version'] == record['version'],
            'Unexpected function or version')
    require(export['status'] == 'ACTIVE' and export['verify_jwt'] is False
            and export['import_map'] is True, 'Unexpected function configuration')
    for field, filename in [('entrypoint_path', 'index.ts'), ('import_map_path', 'deno.json')]:
        path = export[field]
        require('/user_fn_' + project + '_' in path and path.endswith('/source/' + filename),
                'Unexpected project or runtime configuration path')
    require(export['ezbr_sha256'] == record['bundleSha256'], 'Bundle digest drift')
    files = {}
    for entry in export['files']:
        name = entry['name']
        require(name not in files and all(p not in ('', '.', '..') for p in name.split('/')),
                'Invalid or duplicate function file')
        content = entry['content'].encode('utf-8')
        require(content == git('show', ref + ':' + PREFIX + name), 'Source mismatch in ' + name)
        files[name] = hashlib.sha256(content).digest()
    require(len(files) == record['fileCount'] and {'index.ts', 'deno.json'} <= files.keys(),
            'Incomplete function export')
    return files


def verify(production, qa):
    evidence = json.loads((ROOT / 'docs/v433-backend-release-evidence.json').read_text())
    require(evidence['candidate'] == CANDIDATE, 'Unexpected candidate')
    before = check_export(production, evidence['productionBaseline'], BASE, 'pjknotnjkufadqavcmii')
    after = check_export(qa, evidence['qa'], CANDIDATE, 'omqgkqknbdcnotabffek')
    require(before.keys() == after.keys(), 'Deployed file inventory changed')
    changed = sorted(name for name in before if before[name] != after[name])
    expected = sorted(evidence['changedBackendFiles'])
    require(changed == expected and len(expected) == 4, 'Unexpected deployed changes')
    paths = git('diff', '--no-renames', '--name-only', '-z', BASE, CANDIDATE, '--', 'supabase/')
    require(sorted(paths.decode().rstrip('\0').split('\0')) == sorted(PREFIX + p for p in expected),
            'Unexpected repository backend changes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('production', type=Path)
    parser.add_argument('qa', type=Path)
    args = parser.parse_args()
    verify(json.loads(args.production.read_bytes()), json.loads(args.qa.read_bytes()))
    print('Verified production v162 and the isolated V433 QA bundle against Git.')
