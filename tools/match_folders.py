"""Match each tracker opportunity to its application-pack folder in the PhD Drive folder."""
import re, unicodedata

STOP = {'the', 'of', 'and', 'for', 'in', 'on', 'to', 'a', 'with', 'from', 'phd', 'project', 'university', 'position', 'doctoral'}
UNI_ALIAS = {  # common short names for universities
    'penn state university': 'pennsylvania state university', 'penn state': 'pennsylvania state university',
    'dtu': 'technical university of denmark', 'kth': 'kth royal institute of technology', 'epfl': 'ecole polytechnique federale de lausanne',
    'ucl': 'university college london', 'lse': 'london school of economics', 'mit': 'massachusetts institute of technology',
    'tum': 'technical university of munich', 'kit': 'karlsruhe institute of technology', 'uqam': 'universite du quebec a montreal',
    'uqar': 'universite du quebec a rimouski', 'uqac': 'universite du quebec a chicoutimi', 'unsw': 'unsw sydney', 'ubc': 'university of british columbia'}

def fold(s):
    s = unicodedata.normalize('NFD', s or '')
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower().replace('&', ' and ')
    s = re.sub(r"[’'`.]", '', s)
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9]+', ' ', s)).strip()

def uni_core(s):
    s = fold(re.sub(r'\(.*?\)', ' ', s))
    s = re.sub(r'^the ', '', s)
    return UNI_ALIAS.get(s, s)

def stem(w):
    for suf in ('isation', 'ization', 'ation', 'ing', 'ies', 'es', 's'):
        if len(w) > len(suf) + 3 and w.endswith(suf):
            return w[:-len(suf)]
    return w

def toks(s):
    return {stem(w) for w in fold(s).split() if w not in STOP and len(w) > 2}

def match(opp, folders):
    """opp: dict with u, p, w. folders: list of folder names 'University - Topic'. Returns best folder or None."""
    ou = uni_core(opp['u'])
    paren = [fold(x) for x in re.findall(r'\((.*?)\)', opp['u'])]
    cands = []
    for f in folders:
        if ' - ' not in f:
            continue
        fu, topic = f.split(' - ', 1)
        fc = uni_core(fu)
        if fc == ou or fc in paren or (len(fc) > 6 and (fc in ou or ou in fc)):
            cands.append((f, topic))
    if not cands:
        return None
    if len(cands) == 1:
        return cands[0][0]
    t = toks(opp.get('p', '') + ' ' + opp.get('w', '') + ' ' + opp['u'])
    best = max(cands, key=lambda c: len(toks(c[1]) & t) / (len(toks(c[1])) or 1))
    return best[0]
