import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { describe, expect, it } from 'vitest';
import { canonicalBytes, canonicalize } from '../src/core/canonical';
import { open, seal } from '../src/crypto/aead';
import { deriveKek } from '../src/crypto/kdf';
import vectors from './vectors.json';

describe('fixed test vectors', () => {
  it('canonical JSON and its SHA-256', () => {
    expect(canonicalize(vectors.canonical.input)).toBe(vectors.canonical.text);
    expect(bytesToHex(sha256(canonicalBytes(vectors.canonical.input)))).toBe(
      vectors.canonical.sha256,
    );
  });

  it('XChaCha20-Poly1305', () => {
    const key = hexToBytes(vectors.xchacha20poly1305.key);
    const nonce = hexToBytes(vectors.xchacha20poly1305.nonce);
    const aad = hexToBytes(vectors.xchacha20poly1305.aad);
    const plaintext = hexToBytes(vectors.xchacha20poly1305.plaintext);
    const expected = hexToBytes(vectors.xchacha20poly1305.ciphertext);

    expect(bytesToHex(seal(key, nonce, plaintext, aad))).toBe(bytesToHex(expected));
    expect(bytesToHex(open(key, nonce, expected, aad))).toBe(bytesToHex(plaintext));
  });

  it('Argon2id', async () => {
    const derived = await deriveKek(
      vectors.argon2id.password,
      hexToBytes(vectors.argon2id.salt),
      { m: vectors.argon2id.m, t: vectors.argon2id.t, p: vectors.argon2id.p },
    );
    expect(bytesToHex(derived)).toBe(vectors.argon2id.hash);
  });
});
