#!/usr/bin/env python3
"""Build vault.json (encrypted) for the PhD opportunities site.

python3 tools/build_vault.py --opps opps.json --packs packs.json --qs qs.json --costs tools/costs.json \
    --keys keys.json --out vault.json [--drive-ids drive_ids.json]

opps.json  : output of build_opps.py (open + watch from the newest Still Open tracker)
packs.json : {"<pack folder name>": ["file", ...]} for every "University - Topic" folder in H:\\My Drive\\PhD
drive_ids  : optional {"<pack folder name>": "<Google Drive folder id>"} for direct folder links
No password is needed: the data is sealed to the public key in keys.json.
"""
import argparse, json, re, sys, os, datetime, unicodedata
sys.path.insert(0, os.path.dirname(__file__))
from vaultcrypto import seal
from match_folders import match as match_folder
from urllib.parse import quote

def fold(s):
    s = unicodedata.normalize('NFD', str(s or ''))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower().replace('&', ' and ')
    s = re.sub(r"[’'`.]", '', s)
    s = re.sub(r'[^a-z0-9]+', ' ', s)
    s = re.sub(r'\bthe\b', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()

CTRY = {'USA': 'United States', 'United States of America': 'United States', 'UK': 'United Kingdom',
        'Hong Kong': 'Hong Kong SAR China', 'Turkey': 'Türkiye', 'Czech Republic': 'Czechia'}
ALIAS = {'ntnu': 'norwegian university of science and technology', 'tu delft': 'delft university of technology',
         'university of adelaide': 'adelaide university', 'university of seville': 'universidad de sevilla',
         'toulouse inp': 'institut national polytechnique de toulouse', 'kit': 'kit karlsruhe institute of technology',
         'epfl': 'epfl ecole polytechnique federale de lausanne'}

def qs_keys(n):
    k = {fold(re.sub(r'\(.*?\)', ' ', n))}
    k |= {fold(p) for p in re.findall(r'\((.*?)\)', n)}
    k |= {fold(re.sub(r'\(.*?\)', ' ', p)) for p in re.split(r',| \| | - | – ', n)}
    return [x for x in k if len(x) > 2]

def opp_keys(n):
    k = set()
    for part in str(n).split('/'):
        b = fold(re.sub(r'\(.*?\)', ' ', part)); k.add(ALIAS.get(b, b))
        for p in re.findall(r'\((.*?)\)', part):
            f = fold(p)
            if len(f.split()) <= 3: k.add(ALIAS.get(f, f))
    return [x for x in k if len(x) > 2]

def make_qs_matcher(rows):
    by = {}
    for i, r in enumerate(rows):
        by.setdefault(r[2], []).append((i, qs_keys(r[1])))
    def m(name, country):
        pool = by.get(CTRY.get(country, country), []); ok = opp_keys(name)
        for i, ks in pool:
            if any(o in ks for o in ok): return i
        best = None
        for i, ks in pool:
            for o in ok:
                for q in ks:
                    if len(o) >= 10 and (q.startswith(o + ' ') or q.endswith(' ' + o) or (' ' + o + ' ') in q or (o in q and len(q) >= 10) or (q in o and len(q) >= 10)):
                        s = abs(len(q) - len(o))
                        if best is None or s < best[1]: best = (i, s)
        return best[0] if best else -1
    return m

def rkey(r):
    m = re.findall(r'\d+', str(r)); return int(m[0]) if m else 99999

def referees(docs):
    d = (docs or '').lower()
    if re.search(r'no letters', d): return 'names'
    if re.search(r'reference letters?|letters? of (reference|recommendation)|recommendation letters?|reference reports?', d):
        return 'optional' if 'if available' in d else 'letters'
    if re.search(r'referee|contact details of', d): return 'names'
    if re.search(r'\breferences?\b', d): return 'check'
    return 'none'

def referee_code(refx, docs):
    """Map the tracker's 'Referee letters needed at application?' answer to a code; fall back to the documents text."""
    t = (refx or '').strip().lower()
    if t.startswith('yes'): return 'letters'
    if t.startswith('optional'): return 'optional'
    if t.startswith('no'):
        if re.search(r'name|contact|email|referee', t): return 'contacts'
        return 'none'
    r = referees(docs)
    return {'letters': 'letters', 'optional': 'optional', 'names': 'contacts', 'none': 'none'}.get(r, 'check')

def supervisor_first(o):
    t = (o.get('docs', '') + ' ' + o.get('a', '')).lower()
    if re.search(r"do not contact (faculty|supervisor)", t): return False
    return bool(re.search(r"(contact|email|secure|e-mail)[^.;]{0,25}supervisor|supervisor support required|eoi form to supervisor|align[^.;]{0,30}supervisor|contact prof|email prof|email dr|contact dr", t))

def topic_score(o):
    """0-15: closeness of the project to the lab work (pyrolysis) and the strongest study evidence."""
    t = (o.get('p', '') + ' ' + o.get('u', '')).lower()
    if re.search(r'pyroly|plastic|polyolefin|catalytic (upgrading|conversion|cracking)|upcycl', t): return 15, 'Pyrolysis, plastics or catalytic conversion: your lab work'
    if re.search(r'hydrothermal|htl|biocrude|biochar|bio-oil|carbonis|carboniz|torrefaction|biocarbon|biocoke', t): return 12, 'Hydrothermal, biochar or bio-oil: close to your lab work'
    if re.search(r'process heat|heat pump|electrif|decarbonis|decarboniz|reactor', t): return 11, 'Industrial heat and electrification: your Manchester dissertation'
    if re.search(r'gasif|chemical.looping|syngas|reforming|hydrogen|carbon capture|ccs|beccs', t): return 9, 'Gasification, hydrogen or capture: related, not your lab work'
    if re.search(r'grid|power system|network|electricity|storage|flexib|vehicle.to.grid|state estimation|energy system', t): return 8, 'Grid and power systems: your Manchester coursework'
    return 6, 'Related to your waste and energy background'

def funding_score(o, stip):
    """0-20: how certain the money is."""
    t = (o.get('docs', '') + ' ' + o.get('a', '')).lower()
    salaried = bool(re.search(r'salar|employment|e13|tv-l|collective agreement|doctoral scale|vacancy|jobbnorge|varbi', t))
    if stip.get('stated') and salaried: return 20, 'Salaried post with stated pay'
    if stip.get('stated'): return 17, 'Funded, stipend stated'
    if salaried: return 15, 'Salaried post; pay set by the institution scale'
    if re.search(r'fully funded|full phd scholarship|scholarship|stipend|award|funded', t): return 11, 'Funding route stated, amount not given'
    if re.search(r'secure supervisor|ra/ta|assistantship|ra first|supervisor-held', t): return 7, 'Funding depends on a supervisor or RA place'
    return 8, 'Funding route to confirm'

def stipend(stp, cost, costs):
    """Monthly stipend in USD and a comparison with local living + rent (Numbeo indices x New York baseline)."""
    try: amt = float(stp.get('a')) if stp and stp.get('a') not in (None, '') else None
    except (TypeError, ValueError): amt = None
    if amt is None: return dict(stated=False, src=(stp or {}).get('src') or 'Not stated')
    cur = (stp.get('cur') or 'EUR').upper(); per = stp.get('per') or 'year'
    fx = costs['fx']['per_eur']
    if cur not in fx: return dict(stated=True, amt=amt, cur=cur, per=per, basis=stp.get('basis'), src=stp.get('src'), usd=None)
    monthly_local = amt / 12 if per.startswith('y') else amt
    usd = monthly_local / fx[cur] * fx['USD']
    out = dict(stated=True, amt=amt, cur=cur, per=per, basis=stp.get('basis') or 'Stipend', src=stp.get('src'), mlocal=round(monthly_local), usd=round(usd))
    if cost:
        b = costs['baseline']
        need = cost['col'] / 100 * b['living_usd'] + cost['rent'] / 100 * b['rent_1br_outside_usd']
        out.update(need_usd=round(need), need_local=round(need / fx['USD'] * fx[cur]), ratio=round(usd / need, 2))
        r = out['ratio']; gross = 'gross' in (out['basis'] or '').lower()
        out['band'] = 'comfortable' if r >= 1.25 else 'tight' if r >= 1.0 else 'short'
        out['gross'] = gross
    return out

def main():
    ap = argparse.ArgumentParser()
    for a in ('opps', 'packs', 'qs', 'costs', 'keys', 'out'): ap.add_argument('--' + a, required=True)
    ap.add_argument('--drive-ids')
    ap.add_argument('--progress', help='00_Application_Progress.xlsx (staged copy); optional')
    ap.add_argument('--packcheck', help='pack_check.json from tools/pack_check.py; optional')
    a = ap.parse_args()
    opps = json.load(open(a.opps, encoding='utf-8'))
    packs = {k: [f[0] if isinstance(f, list) else f for f in v] for k, v in json.load(open(a.packs, encoding='utf-8')).items()}
    qs = json.load(open(a.qs, encoding='utf-8'))
    costs = json.load(open(a.costs, encoding='utf-8'))
    keys = json.load(open(a.keys))
    ids = json.load(open(a.drive_ids, encoding='utf-8')) if a.drive_ids and os.path.exists(a.drive_ids) else {}
    qm = make_qs_matcher(qs); folders = sorted(packs)
    from progress import read_progress, key as pkey
    prog = read_progress(a.progress) if a.progress else {}
    pchk = json.load(open(a.packcheck, encoding='utf-8')) if a.packcheck and os.path.exists(a.packcheck) else {}

    def place_cost(o, qi):
        key = None
        if qi >= 0: key = costs['place'].get(qs[qi][3] + ', ' + qs[qi][2])
        if key:
            approx = key.startswith('~'); k = key.lstrip('~'); v = costs['city'][k]
            return dict(place=k.split(',')[0] + (' area' if approx else ''), basis='city', col=v[0], rent=v[1], plus=v[2])
        c = CTRY.get(o['c'], o['c']); cn = costs['country_alias'].get(c, c); v = costs['country'].get(cn)
        return dict(place=c + ' average', basis='country', col=v[0], rent=v[1], plus=v[2]) if v else None

    def folder_info(o):
        f = match_folder(o, folders)
        if not f: return dict(folder=None, furl=None, files=[])
        files = [x for x in packs[f] if not re.match(r'(\.~lock|~\$)', os.path.basename(x)) and not x.endswith('#')]
        url = ('https://drive.google.com/drive/folders/' + ids[f]) if f in ids else ('https://drive.google.com/drive/search?q=' + quote('"' + f + '"'))
        return dict(folder=f, furl=url, fdirect=f in ids, files=sorted(files))

    def qsinfo(i):
        return None if i < 0 else dict(r=qs[i][0], n=qs[i][1], k=rkey(qs[i][0]), city=qs[i][3])

    out_open, out_watch, unlinked = [], [], []
    for o in opps['open']:
        qi = qm(o['u'], o['c'])
        if qi < 0: unlinked.append(o['u'])
        cst = place_cost(o, qi)
        x = dict(o); x.update(qs=qsinfo(qi), cost=cst, ref=referee_code(o.get('refx'), o.get('docs')), stip=stipend(o.get('stp'), cst, costs), prog=prog.get(pkey(o), {}), pchk=pchk.get(pkey(o)), supfirst=supervisor_first(o), **folder_info(o))
        tp, tn = topic_score(o); fs, fn = funding_score(o, x['stip']); x.update(sc_topic=tp, sc_topic_n=tn, sc_fund=fs, sc_fund_n=fn)
        out_open.append(x)
    for o in opps.get('watch', []):
        qi = qm(o['u'], o['c'])
        x = dict(o); x.update(qs=qsinfo(qi), cost=place_cost(o, qi), **folder_info(dict(o, w=o.get('s', ''))))
        out_watch.append(x)
    built = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    payload = dict(built=built, source=opps.get('source'), source_date=opps.get('source_date'), open=out_open, watch=out_watch,
                   basis=dict(baseline=costs['baseline'], fx=costs['fx']['source']))
    json.dump(seal(keys, payload, built), open(a.out, 'w'))
    print(f"open={len(out_open)} watch={len(out_watch)} folders_linked={sum(1 for x in out_open if x['folder'])} "
          f"direct_drive_links={sum(1 for x in out_open if x.get('fdirect'))} not_in_QS={len(unlinked)}")
    for u in unlinked: print('NOT_IN_QS:', u)
    for x in out_open:
        if not x['folder']: print('NO_FOLDER:', x['u'])

if __name__ == '__main__':
    main()
