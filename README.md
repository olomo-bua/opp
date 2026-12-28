# PhD opportunities (private)

A password-protected page. Everything personal is in `vault.json`, encrypted; nothing in this repository is readable without the password.

## How it works
- `keys.json` holds a public key and a private key that is encrypted with the password (PBKDF2-SHA-256, 600,000 iterations, AES-256-GCM).
- Each weekly build seals the data to the public key (ephemeral ECDH P-256, HKDF-SHA-256, AES-256-GCM). The build never needs the password.
- The browser derives the key from the password, decrypts in memory, and wipes it on lock (manual, 15 minutes idle, or 5 minutes in a background tab).
- No outside scripts, fonts or trackers; a Content Security Policy allows only this site's own files. Search engines are asked not to index it.

## Weekly update (run by the scheduled task)
```
python3 tools/build_opps.py "<tracker.xlsx>" coords.json opps.json <mtimeMs>
python3 tools/build_vault.py --opps opps.json --packs packs.json --qs qs.json --costs tools/costs.json --keys keys.json --out vault.json [--drive-ids drive_ids.json]
python3 tools/check_public.py --opps opps.json --packs packs.json
git add vault.json && git commit -m "Weekly update" && git push
```
`opps.json`, `packs.json`, `coords.json` and `drive_ids.json` are build inputs and must never be committed (`.gitignore` and `check_public.py` enforce this).

## Change the password
`python3 tools/change_password.py keys.json`, then commit `keys.json`. The vault does not need rebuilding.

## Requirements
Python 3.10+ with `cryptography` and `openpyxl` (`pip install -r tools/requirements.txt`).
