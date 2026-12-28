#!/usr/bin/env python3
"""Daily deadline alerts. python3 tools/alerts.py "<tracker.xlsx>" ["<progress.xlsx>"] [YYYY-MM-DD]
Prints one line per alert, most urgent first, or NO_ALERTS. Reads only; writes nothing."""
import sys, os, re, json, datetime, openpyxl
sys.path.insert(0, os.path.dirname(__file__))
from progress import read_progress

def main(xlsx, prog=None, today=None):
    t0 = datetime.date.fromisoformat(today) if today else datetime.date.today()
    wb = openpyxl.load_workbook(xlsx, data_only=True, read_only=True)
    ws = next(w for w in wb.worksheets if w.title.lower().startswith('still open'))
    rows = ws.iter_rows(values_only=True); hdr = [str(c or '').strip().lower() for c in next(rows)]
    col = lambda *n: next((i for i, h in enumerate(hdr) for x in n if h.startswith(x)), None)
    iu, ip, idl, ifit, ipk, iref, idocs, ia = col('university'), col('project'), col('next deadline'), col('fit'), col('pack'), col('referee letters'), col('required'), col('deadline / next')
    pr = read_progress(prog) if prog and prog != '-' else {}
    out = []
    for r in rows:
        if not r or not r[iu]: continue
        d = r[idl]
        if isinstance(d, datetime.datetime): d = d.date()
        if not isinstance(d, datetime.date): continue
        dd = (d - t0).days
        if dd < 0 or dd > 21: continue
        u = str(r[iu]).strip(); key = u + '|' + str(r[ip] or '').strip()[:60]; p = pr.get(key, {})
        st = p.get('Status', 'Not started')
        if st in ('Submitted', 'Interview', 'Offer', 'Rejected', 'Withdrawn', 'Not applying'): continue
        letters = str(r[iref] or '').lower().startswith('yes')
        ready = str(r[ipk] or '').lower().startswith('yes')
        text = (str(r[idocs] or '') + ' ' + str(r[ia] or '')).lower()
        supfirst = bool(re.search(r'(contact|email|secure)[^.;]{0,25}supervisor|eoi form to supervisor', text)) and 'do not contact' not in text
        why = []
        if letters and not p.get('Referees asked on'): why.append('needs referee letters and none requested')
        if supfirst and not p.get('Supervisor contacted on'): why.append('contact the supervisor first')
        if not ready: why.append('pack only partly ready')
        if dd <= 7 or why:
            pri = 0 if dd <= 3 else 1 if dd <= 7 else 2
            out.append((pri, dd, f"{u} - closes {d.strftime('%d %b')} ({dd} days), {r[ifit]} fit, status {st}" + (': ' + '; '.join(why) if why else '')))
    if not out: print('NO_ALERTS'); return
    for _, _, line in sorted(out): print(line)

if __name__ == '__main__':
    a = sys.argv[1:]; main(a[0], a[1] if len(a) > 1 else None, a[2] if len(a) > 2 else None)
