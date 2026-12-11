import { describe, expect, it } from 'vitest';
import { canonicalize } from '../src/core/canonical';
import { formatHlc } from '../src/core/hlc';
import { createEmptyState } from '../src/core/state';
import type { VaultState } from '../src/core/types';
import { utf8 } from '../src/crypto/encoding';
import {
  changePassword,
  createVault,
  readVaultHeader,
  unlockVault,
  VaultError,
} from '../src/crypto/vault';

const TEST_KDF = { m: 1024, t: 1, p: 1 };
const PASSWORD = 'correct horse battery staple';
const SECRET = 'secret-password-123';

function sampleState(): VaultState {
  const state = createEmptyState();
  state.items.push({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    type: 'login',
    title: 'Example',
    fields: { username: 'user@example.com', password: SECRET },
    tags: ['test'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: formatHlc({ ms: 1000, counter: 0, deviceId: 'dev-a' }),
    deletedAt: null,
    vvec: { 'dev-a': 1 },
    lastDevice: 'dev-a',
  });
  return state;
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

async function expectVaultError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code });
}

describe('vault crypto', () => {
  it('round-trips state with the correct password', async () => {
    const state = sampleState();
    const blob = await createVault(PASSWORD, state, { kdf: TEST_KDF, allowInsecureKdf: true });

    const unlocked = await unlockVault(PASSWORD, blob);
    expect(canonicalize(unlocked)).toBe(canonicalize(state));
  });

  it('exposes keyId before KDF', async () => {
    const state = sampleState();
    const blob = await createVault(PASSWORD, state, { kdf: TEST_KDF, allowInsecureKdf: true });
    const parsed = readVaultHeader(blob);
    expect(parsed.header.keyId).toBe(state.keyId);
  });

  it('rejects a wrong password', async () => {
    const blob = await createVault(PASSWORD, sampleState(), { kdf: TEST_KDF, allowInsecureKdf: true });
    await expectVaultError(unlockVault('wrong password', blob), 'bad_password');
  });

  it('does not store plaintext secrets', async () => {
    const blob = await createVault(PASSWORD, sampleState(), { kdf: TEST_KDF, allowInsecureKdf: true });
    expect(indexOfBytes(blob, utf8(SECRET))).toBe(-1);
    expect(indexOfBytes(blob, utf8('user@example.com'))).toBe(-1);
    expect(indexOfBytes(blob, utf8('Example'))).toBe(-1);
  });

  it('keeps DEK and keyId when the password changes', async () => {
    const state = sampleState();
    const blob = await createVault(PASSWORD, state, { kdf: TEST_KDF, allowInsecureKdf: true });
    const rotated = await changePassword(blob, PASSWORD, 'new master password', { kdf: TEST_KDF, allowInsecureKdf: true });

    expect(readVaultHeader(rotated).header.keyId).toBe(state.keyId);
    await expectVaultError(unlockVault(PASSWORD, rotated), 'bad_password');

    const unlocked = await unlockVault('new master password', rotated);
    expect(canonicalize(unlocked)).toBe(canonicalize(state));
  });

  it('rejects an unknown format version before KDF', async () => {
    const blob = await createVault(PASSWORD, sampleState(), { kdf: TEST_KDF, allowInsecureKdf: true });
    const tampered = blob.slice();
    tampered[4] = 3;
    await expectVaultError(unlockVault(PASSWORD, tampered), 'unsupported_version');
  });

  it('rejects a tampered header', async () => {
    const blob = await createVault(PASSWORD, sampleState(), { kdf: TEST_KDF, allowInsecureKdf: true });
    const tampered = blob.slice();
    tampered[12] = tampered[12]! ^ 0xff;

    await expect(unlockVault(PASSWORD, tampered)).rejects.toBeInstanceOf(VaultError);
    await expect(unlockVault(PASSWORD, tampered)).rejects.toMatchObject({
      code: expect.stringMatching(/corrupt|bad_password/),
    });
  });

  it('rejects a non-vault file', async () => {
    await expectVaultError(unlockVault(PASSWORD, utf8('not a vault')), 'bad_magic');
  });
});
