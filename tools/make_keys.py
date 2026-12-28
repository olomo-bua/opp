#!/usr/bin/env python3
"""One-off: create keys.json from a password typed at the prompt (never stored)."""
import getpass, json, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from vaultcrypto import make_keys
out = sys.argv[1] if len(sys.argv) > 1 else 'keys.json'
pw = os.environ.get('VAULT_PASSWORD') or getpass.getpass('New password: ')
if len(pw) < 12:
    sys.exit('Use at least 12 characters.')
json.dump(make_keys(pw), open(out, 'w'), indent=1)
print('wrote', out)
