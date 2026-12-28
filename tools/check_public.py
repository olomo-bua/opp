#!/usr/bin/env python3
"""Refuse to publish if anything readable about the applications would be pushed.

python3 tools/check_public.py --opps opps.json --packs packs.json   (run from the repository root)
Exits 1 and names the file if a project title, pack-folder name or private file is found."""
import argparse, json, os, sys, subprocess
ap = argparse.ArgumentParser(); ap.add_argument('--opps', required=True); ap.add_argument('--packs', required=True); a = ap.parse_args()
opps = json.load(open(a.opps, encoding='utf-8')); packs = json.load(open(a.packs, encoding='utf-8'))
needles = {o['p'][:40] for o in opps['open'] + opps.get('watch', []) if len(o.get('p', '')) >= 20}
needles |= {o['w'][:40] for o in opps['open'] if len(o.get('w', '')) >= 20}
needles |= {f for f in packs}
bad_names = ('opps.json', 'packs.json', 'drive_ids.json', 'coords.json')
bad_ext = ('.xlsx', '.docx', '.pdf', '.pptx')
files = subprocess.run(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], capture_output=True, text=True).stdout.split()
problems = []
for f in files:
    if os.path.basename(f) in bad_names or f.lower().endswith(bad_ext):
        problems.append(f + ': private file type'); continue
    try: text = open(f, encoding='utf-8', errors='ignore').read()
    except Exception: continue
    for n in needles:
        if n and n in text: problems.append(f + ': contains "' + n[:30] + '…"'); break
v = json.load(open('vault.json'))
if set(v) != {'v', 'built', 'epk', 'salt', 'iv', 'ct'}: problems.append('vault.json: unexpected fields')
if problems:
    print('NOT SAFE TO PUBLISH:'); [print(' -', p) for p in problems]; sys.exit(1)
print(f'OK: {len(files)} files checked, nothing readable about the applications.')
