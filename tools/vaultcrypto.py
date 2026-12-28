"""Encryption helpers shared by the site's build tools.

Design: the browser unlocks with a password. PBKDF2-SHA256 (600,000 iterations) turns the password
into an AES-256-GCM key that decrypts an ECDH P-256 private key stored in keys.json. Each weekly build
encrypts the data to the matching public key (ephemeral ECDH + HKDF-SHA256 + AES-256-GCM), so the
weekly build never needs the password and the repository never holds anything readable.
"""
import base64, json, os, gzip
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ITER = 600_000
INFO = b'phd-vault-v1'
b64 = lambda b: base64.b64encode(b).decode()
unb64 = base64.b64decode

def _pw_key(password, salt, iters=ITER):
    return PBKDF2HMAC(hashes.SHA256(), 32, salt, iters).derive(password.encode('utf-8'))

def make_keys(password):
    priv = ec.generate_private_key(ec.SECP256R1())
    pkcs8 = priv.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    pub = priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    salt, iv = os.urandom(16), os.urandom(12)
    ct = AESGCM(_pw_key(password, salt)).encrypt(iv, pkcs8, b'keys-v1')
    return dict(v=1, kdf=dict(name='PBKDF2', hash='SHA-256', iter=ITER, salt=b64(salt)), wrap=dict(iv=b64(iv), ct=b64(ct), aad='keys-v1'), pub=b64(pub))

def rewrap(keys, old_pw, new_pw):
    k = keys['kdf']
    pkcs8 = AESGCM(_pw_key(old_pw, unb64(k['salt']), k['iter'])).decrypt(unb64(keys['wrap']['iv']), unb64(keys['wrap']['ct']), b'keys-v1')
    salt, iv = os.urandom(16), os.urandom(12)
    ct = AESGCM(_pw_key(new_pw, salt)).encrypt(iv, pkcs8, b'keys-v1')
    return dict(keys, kdf=dict(name='PBKDF2', hash='SHA-256', iter=ITER, salt=b64(salt)), wrap=dict(iv=b64(iv), ct=b64(ct), aad='keys-v1'))

def seal(keys, payload, built):
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(keys['pub']))
    eph = ec.generate_private_key(ec.SECP256R1())
    shared = eph.exchange(ec.ECDH(), pub)
    salt, iv = os.urandom(16), os.urandom(12)
    key = HKDF(hashes.SHA256(), 32, salt, INFO).derive(shared)
    aad = ('vault-v1|' + built).encode()
    data = gzip.compress(json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode('utf-8'), mtime=0)
    ct = AESGCM(key).encrypt(iv, data, aad)
    epk = eph.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return dict(v=1, built=built, epk=b64(epk), salt=b64(salt), iv=b64(iv), ct=b64(ct))

def open_vault(keys, vault, password):
    """For testing: decrypt the vault the same way the browser does."""
    k = keys['kdf']
    pkcs8 = AESGCM(_pw_key(password, unb64(k['salt']), k['iter'])).decrypt(unb64(keys['wrap']['iv']), unb64(keys['wrap']['ct']), b'keys-v1')
    priv = serialization.load_der_private_key(pkcs8, None)
    epk = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(vault['epk']))
    key = HKDF(hashes.SHA256(), 32, unb64(vault['salt']), INFO).derive(priv.exchange(ec.ECDH(), epk))
    data = AESGCM(key).decrypt(unb64(vault['iv']), unb64(vault['ct']), ('vault-v1|' + vault['built']).encode())
    return json.loads(gzip.decompress(data))
