#!/usr/bin/env python3
import sys, json, re, datetime, openpyxl

xlsx, coords_path, out_path = sys.argv[1:4]
mtime = int(sys.argv[4]) if len(sys.argv) > 4 else None
coords = json.load(open(coords_path, encoding='utf-8'))

def norm(s):
    s = (s or '').lower()
    for a, b in (('å','a'),('ä','a'),('ö','o'),('é','e'),('è','e'),('ü','u'),('ó','o'),('í','i')):
        s = s.replace(a, b)
    return re.sub(r'\s+', ' ', s)

def find(name):
    n = norm(name)
    hits = [k for k in coords if k in n]
    return coords[max(hits, key=len)] if hits else None

def links(s):
    out = []
    for part in re.split(r'\s;\s|;\s', s or ''):
        p = part.strip()
        if not p: continue
        m = re.match(r'^([a-z0-9.-]+\.[a-z]{2,})(/\S*)?', p, re.I)
        out.append({'t': p, 'u': ('https://' + m.group(0)) if m else None})
    return out

def sheet(wb, start):
    for ws in wb.worksheets:
        if ws.title.lower().startswith(start): return ws
    return None

wb = openpyxl.load_workbook(xlsx, data_only=False)
ws_open = sheet(wb, 'still open') or wb.worksheets[0]
hdr = [str(c.value or '').strip().lower() for c in ws_open[1]]
def col(*names):
    for nm in names:
        for i, h in enumerate(hdr):
            if h.startswith(nm): return i
    return None
ci = dict(u=col('university'), c=col('country'), p=col('project'), w=col('why'), f=col('fit'),
          a=col('deadline / next', 'deadline'), d=col('next deadline'), t=col('date type'),
          l=col('advert'), docs=col('required'), pk=col('pack'),
          rx=col('referee letters'), rn=col('referee details'), sa=col('stipend amount'), sc=col('stipend currency'),
          sp=col('stipend per'), sb=col('stipend basis'), ss=col('stipend source'))
missing, opp = set(), []
for r in ws_open.iter_rows(min_row=2, values_only=True):
    g = lambda k: (r[ci[k]] if ci[k] is not None and ci[k] < len(r) else None)
    if not g('u'): continue
    d = g('d')
    if isinstance(d, datetime.datetime): d = d.date().isoformat()
    elif isinstance(d, datetime.date): d = d.isoformat()
    else: d = None
    ll = find(g('u'))
    if ll is None: missing.add(g('u'))
    opp.append(dict(u=str(g('u')).strip(), c=str(g('c') or '').strip(), p=str(g('p') or '').strip(),
                    w=str(g('w') or '').strip(), f=str(g('f') or '').strip(), a=str(g('a') or '').strip(),
                    d=d, t=str(g('t') or ('Rolling' if d is None else 'Fixed')).strip(),
                    l=links(str(g('l') or '')), docs=str(g('docs') or '').strip(), pk=str(g('pk') or '').strip(),
                    ll=ll, refx=str(g('rx') or '').strip(), refn=str(g('rn') or '').strip(),
                    stp=dict(a=g('sa'), cur=str(g('sc') or '').strip().upper(), per=str(g('sp') or '').strip().lower(),
                             basis=str(g('sb') or '').strip(), src=str(g('ss') or '').strip())))
watch = []
ws_w = sheet(wb, 'closed')
if ws_w is not None:
    for r in ws_w.iter_rows(min_row=2, values_only=True):
        if not r or not r[0]: continue
        ll = find(r[0])
        if ll is None: missing.add(r[0])
        watch.append(dict(u=str(r[0]).strip(), c=str(r[1] or '').strip(), p=str(r[2] or '').strip(),
                          s=str(r[3] or '').strip(), ll=ll))
m = re.search(r'(\d{4}-\d{2}-\d{2})', xlsx.replace('\\', '/').split('/')[-1])
data = dict(source=xlsx.replace('\\', '/').split('/')[-1], source_date=m.group(1) if m else None,
            source_mtime=mtime, built=datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
            open=opp, watch=watch, coords=coords)
json.dump(data, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'open={len(opp)} watch={len(watch)}')
if missing:
    for x in sorted(missing): print('MISSING:', x)
    sys.exit(3)
