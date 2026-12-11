import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { argon2id } from 'hash-wasm';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const key = Uint8Array.from({ length: 32 }, (_, index) => index);
const nonce = Uint8Array.from({ length: 24 }, (_, index) => index + 1);
const aad = new TextEncoder().encode('qr-vault-vector');
const plaintext = new TextEncoder().encode('hello qr-vault');
const ciphertext = xchacha20poly1305(key, nonce, aad).encrypt(plaintext);

const salt = Uint8Array.from({ length: 16 }, (_, index) => index + 2);
const hash = await argon2id({
  password: new TextEncoder().encode('correct horse battery staple'),
  salt,
  parallelism: 1,
  iterations: 1,
  memorySize: 1024,
  hashLength: 32,
  outputType: 'binary',
});

const canonicalInput = { b: 1, a: 'e\u0301' };
const canonicalText = '{"a":"\u00e9","b":1}';
const canonicalHash = createHash('sha256').update(canonicalText, 'utf8').digest('hex');

const hex = (bytes) => Buffer.from(bytes).toString('hex');

const vectors = {
  canonical: {
    input: canonicalInput,
    text: canonicalText,
    sha256: canonicalHash,
  },
  xchacha20poly1305: {
    key: hex(key),
    nonce: hex(nonce),
    aad: hex(aad),
    plaintext: hex(plaintext),
    ciphertext: hex(ciphertext),
  },
  argon2id: {
    password: 'correct horse battery staple',
    salt: hex(salt),
    m: 1024,
    t: 1,
    p: 1,
    hash: hex(hash),
  },
};

writeFileSync(join(root, 'tests', 'vectors.json'), `${JSON.stringify(vectors, null, 2)}\n`);
console.log('tests/vectors.json written');
