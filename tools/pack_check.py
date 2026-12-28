#!/usr/bin/env python3
"""Check each application pack against its advert.

python3 tools/pack_check.py opps.json packs.json "<staged PhD folder root>" pack_check.json
<staged PhD folder root> holds "<pack folder>/01_Motivation_Statement.docx" copies (staged with device_stage_files).
Writes {key: {"issues": [...], "ok": [...]}} where key = university|project[:60]. Never writes in the PhD folder."""
import sys, os, re, json, zipfile, unicodedata
sys.path.insert(0, os.path.dirname(__file__))
from match_folders import match

def fold(s): return ''.join(c for c in unicodedata.normalize('NFD', s or '') if unicodedata.category(c) != 'Mn').lower()

def docx_text(p):
    try:
        x = zipfile.ZipFile(p).read('word/document.xml').decode('utf8', 'ignore')
        return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', x))
    except Exception:
        return None

NAME = re.compile(r"(?:Prof(?:essor)?\.?|Dr\.?|Assoc\.? Prof\.?)\s+((?:[A-Z]\.\s?)*(?:[A-Z][a-zA-Z'\-]+)(?:\s+(?:[A-Z][a-zA-Z'\-]+))?)")
def supervisors(o):
    t = o.get('p', '') + ' ; ' + o.get('a', '')
    out = []
    for m in NAME.finditer(t):
        parts = [w for w in re.split(r'\s+', m.group(1).strip()) if not re.fullmatch(r'[A-Z]\.', w)]
        if parts: out.append(parts[-1].strip('.,;'))
    return sorted(set(out))

def main(opps_p, packs_p, root, out_p):
    opps = json.load(open(opps_p, encoding='utf-8'))
    packs = {k: [f[0] if isinstance(f, list) else f for f in v] for k, v in json.load(open(packs_p, encoding='utf-8')).items()}
    folders = sorted(packs); res = {}
    for o in opps['open']:
        k = o['u'].strip() + '|' + o['p'].strip()[:60]
        f = match(o, folders); issues, ok = [], []
        if not f:
            res[k] = dict(issues=['No application folder yet'], ok=[]); continue
        files = [os.path.basename(x).lower() for x in packs[f] if not re.match(r'(\.~lock|~\$)', os.path.basename(x))]
        has = lambda pat: any(re.search(pat, x) for x in files)
        for label, pat in (('motivation statement', r'motivation|personal.statement|statement.of.purpose|personal.letter'), ('cover letter', r'cover'),
                           ('CV', r'(^|_)cv|curriculum'), ('reference letters', r'reference|referee')):
            (ok if has(pat) else issues).append(('Has ' if has(pat) else 'Missing ') + label)
        refs = sum(1 for x in files if re.search(r'reference|referee', x) and x.endswith('.docx'))
        if 0 < refs < 2: issues.append('Only one reference letter draft')
        d = (o.get('docs', '') + ' ' + o.get('a', '')).lower()
        if re.search(r'research proposal|project description|proposal', d) and not has(r'proposal|project.description|research.plan|research.statement'):
            issues.append('Advert asks for a research proposal or project description: none in the folder')
        if 'questionnaire' in d and not has('questionnaire'): issues.append('Advert asks for a questionnaire: none in the folder')
        if re.search(r'application form only|online form', d) and not has(r'form'): issues.append('Advert uses an online form: no drafted form answers in the folder')
        if re.search(r'master.?s thes[ie]s|thesis', d) and not has(r'thesis|dissertation'): ok.append('Attach your MSc thesis from Seed Documents')
        mp = os.path.join(root, f, '01_Motivation_Statement.docx'); txt = docx_text(mp) if os.path.exists(mp) else None
        if txt is None:
            if has('motivation'): ok.append('Motivation statement not checked this week')
        else:
            n = len(txt.split()); ft = fold(txt)
            if n > 1250: issues.append(f'Motivation statement is {n} words: may run past two pages')
            elif n < 450: issues.append(f'Motivation statement is only {n} words')
            sup = supervisors(o)
            miss = [s for s in sup if fold(s) not in ft]
            if sup and miss: issues.append('Motivation statement does not name ' + ', '.join(miss) + ' from the advert')
            elif sup: ok.append('Names ' + ', '.join(sup))
        res[k] = dict(issues=issues, ok=ok, folder=f)
    json.dump(res, open(out_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    bad = sum(1 for v in res.values() if v['issues'])
    print(f'pack check: {len(res)} positions, {bad} with issues')

if __name__ == '__main__':
    main(*sys.argv[1:5])
