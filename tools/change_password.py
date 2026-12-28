#!/usr/bin/env python3
"""Change the unlock password. Re-wraps the private key; vault.json does not need rebuilding.
Usage: python3 tools/change_password.py keys.json   (prompts for old and new password)"""
import getpass, json, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from vaultcrypto import rewrap
path = sys.argv[1] if len(sys.argv) > 1 else 'keys.json'
keys = json.load(open(path))
old = getpass.getpass('Current password: ')
new = getpass.getpass('New password: ')
if len(new) < 12 or new != getpass.getpass('Repeat new password: '):
    sys.exit('Passwords differ or are shorter than 12 characters.')
json.dump(rewrap(keys, old, new), open(path, 'w'), indent=1)
print('Password changed. Commit keys.json.')
