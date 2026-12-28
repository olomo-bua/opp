#!/usr/bin/env python3
"""Start coords.json for build_opps.py from the public QS table, so only universities that QS does
not rank need a campus looked up. Usage: python3 tools/seed_coords.py "<tracker.xlsx>" qs.json coords.json
Keeps any entries already in coords.json. Writes outside the repository; never commit coords.json."""
import sys, json, os, re, openpyxl
sys.path.insert(0, os.path.dirname(__file__))
from build_vault import make_qs_matcher

def norm(s):  # same normalisation as build_opps.py
    s = (s or '').lower()
    for a, b in (('å','a'),('ä','a'),('ö','o'),('é','e'),('è','e'),('ü','u'),('ó','o'),('í','i')):
        s = s.replace(a, b)
    return re.sub(r'\s+', ' ', s)

xlsx, qs_path, out = sys.argv[1:4]
qs = json.load(open(qs_path, encoding='utf-8')); m = make_qs_matcher(qs)
coords = json.load(open(out, encoding='utf-8')) if os.path.exists(out) else {}
wb = openpyxl.load_workbook(xlsx, read_only=True)
added = unmatched = 0
for ws in wb.worksheets:
    t = ws.title.lower()
    if not (t.startswith('still open') or t.startswith('closed')): continue
    rows = ws.iter_rows(values_only=True); hdr = [str(c or '').strip().lower() for c in next(rows)]
    iu = next((i for i, h in enumerate(hdr) if h.startswith('university')), 0)
    ic = next((i for i, h in enumerate(hdr) if h.startswith('country')), 1)
    for r in rows:
        if not r or iu >= len(r) or not r[iu]: continue
        name, country = str(r[iu]).strip(), str(r[ic] or '').strip()
        key = norm(name).strip()
        if any(k in key for k in coords): continue
        i = m(name, country)
        if i >= 0: coords[key] = [qs[i][8], qs[i][9]]; added += 1
        else: unmatched += 1
json.dump(coords, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(f'coords: {added} added from QS, {unmatched} universities left for build_opps.py to report as MISSING')
