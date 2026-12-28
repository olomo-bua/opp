#!/usr/bin/env python3
"""Create or update 00_Application_Progress.xlsx, the workbook you fill in by hand.

python3 tools/progress.py opps.json "<progress.xlsx>" "<out.xlsx>"
- Adds a row for every open position that is not in the workbook yet (matched by the hidden Key column).
- Never changes anything you typed. Positions that leave the tracker are kept and marked "No longer open".
Also importable: read_progress(path) -> {key: {...}} for build_vault.py."""
import sys, os, json, openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter as L

COLS = ['Key', 'University', 'Project', 'Deadline', 'Referees at application', 'Status', 'Status date',
        'Supervisor contacted on', 'Supervisor reply', 'Referees asked on', 'Letters confirmed', 'Notes', 'In tracker']
WIDTH = [4, 30, 46, 12, 24, 18, 12, 14, 14, 14, 14, 40, 14]
STATUS = ['Not started', 'Drafting', 'Supervisor emailed', 'Ready to submit', 'Submitted', 'Interview', 'Offer', 'Rejected', 'Withdrawn', 'Not applying']
REPLY = ['Waiting', 'Positive', 'Negative', 'No reply']
LETTERS = ['Not needed', 'Asked', 'Confirmed', 'Submitted']
USER = {'Status', 'Status date', 'Supervisor contacted on', 'Supervisor reply', 'Referees asked on', 'Letters confirmed', 'Notes'}

def key(o): return (o['u'].strip() + '|' + o['p'].strip()[:60])

def ref_label(o):
    t = (o.get('refx') or '').lower()
    return 'Letters needed' if t.startswith('yes') else 'Letters optional' if t.startswith('optional') else 'No letters needed' if t.startswith('no') else 'Check advert'

def read_progress(path):
    if not path or not os.path.exists(path): return {}
    wb = openpyxl.load_workbook(path, data_only=True); ws = wb['Progress']
    hdr = [c.value for c in ws[1]]; out = {}
    for r in ws.iter_rows(min_row=2, values_only=True):
        d = dict(zip(hdr, r))
        if not d.get('Key'): continue
        rec = {}
        for k in USER:
            v = d.get(k)
            if v is None or v == '': continue
            rec[k] = v.date().isoformat() if hasattr(v, 'date') and not isinstance(v, str) else str(v).strip()
        out[d['Key']] = rec
    return out

def build(opps_path, prog_path, out_path):
    opps = json.load(open(opps_path, encoding='utf-8'))
    if prog_path and os.path.exists(prog_path):
        wb = openpyxl.load_workbook(prog_path); ws = wb['Progress']
    else:
        wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Progress'
        for j, h in enumerate(COLS, 1):
            c = ws.cell(1, j, h); c.font = Font(bold=True, color='FFFFFF'); c.fill = PatternFill('solid', fgColor='0D2438')
            c.alignment = Alignment(wrap_text=True, vertical='center'); ws.column_dimensions[L(j)].width = WIDTH[j - 1]
        ws.column_dimensions['A'].hidden = True; ws.freeze_panes = 'C2'; ws.row_dimensions[1].height = 32
        for col, opts in (('F', STATUS), ('I', REPLY), ('K', LETTERS)):
            dv = DataValidation(type='list', formula1='"' + ','.join(opts) + '"', allow_blank=True); ws.add_data_validation(dv); dv.add(f'{col}2:{col}1000')
        dv = DataValidation(type='date', operator='greaterThan', formula1='DATE(2020,1,1)', allow_blank=True); ws.add_data_validation(dv)
        for col in 'GHJ': dv.add(f'{col}2:{col}1000')
        g = wb.create_sheet('How to use')
        for i, t in enumerate([
            'Fill in the white columns: Status, Status date, Supervisor contacted on, Supervisor reply, Referees asked on, Letters confirmed, Notes.',
            'The grey columns are copied from the tracker each week. Do not edit them; the weekly run refreshes them.',
            'The weekly run adds a row for each new position and marks rows "No longer open" when a position leaves the tracker. It never changes what you typed.',
            'Your private site shows a pipeline built from this sheet after the next weekly update (or when you ask Claude to update the site).',
            'Status options: ' + ', '.join(STATUS) + '.'], 1):
            g.cell(i, 1, t).alignment = Alignment(wrap_text=True)
        g.column_dimensions['A'].width = 120
    hdr = [c.value for c in ws[1]]; idx = {h: i + 1 for i, h in enumerate(hdr)}
    rows = {ws.cell(r, 1).value: r for r in range(2, ws.max_row + 1) if ws.cell(r, 1).value}
    grey = PatternFill('solid', fgColor='EEF2F5'); live = set(); added = 0
    for o in opps['open']:
        k = key(o); live.add(k)
        r = rows.get(k)
        if r is None:
            r = ws.max_row + 1; rows[k] = r; added += 1
            ws.cell(r, idx['Key'], k)
            if ref_label(o) == 'No letters needed': ws.cell(r, idx['Letters confirmed'], 'Not needed')
        for h, v in (('University', o['u']), ('Project', o['p']), ('Deadline', o.get('d') or 'Rolling'), ('Referees at application', ref_label(o)), ('In tracker', 'Open')):
            c = ws.cell(r, idx[h], v); c.fill = grey; c.alignment = Alignment(wrap_text=True, vertical='top')
    gone = 0
    for k, r in rows.items():
        if k not in live and ws.cell(r, idx['In tracker']).value != 'No longer open':
            ws.cell(r, idx['In tracker'], 'No longer open'); gone += 1
    wb.save(out_path)
    print(f'progress: {added} rows added, {gone} marked no longer open, {len(rows)} rows in total')

if __name__ == '__main__':
    build(*sys.argv[1:4])
