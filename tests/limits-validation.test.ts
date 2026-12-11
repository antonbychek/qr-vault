import { describe, expect, it } from 'vitest';
import { canonicalize } from '../src/core/canonical';
import { LimitError, LIMITS, assertLimit } from '../src/core/limits';
import { formatHlc } from '../src/core/hlc';
import { normalizeState } from '../src/core/validate';
import { utf8 } from '../src/crypto/encoding';
import { unlockVault } from '../src/crypto/vault';

function headerBytes(overrides: Record<string, unknown> = {}): Uint8Array {
  const header = {
    v: 2,
    keyId: 'k',
    kdf: { alg: 'argon2id', v: 19, m: 1024, t: 1, p: 1, salt: 'AAAAAAAAAAAAAAAAAAAAAA==' },
    wrappedDek: 'AAAAAAAAAAAAAAAAAAAAAA==',
    wrappedDekNonce: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    payloadNonce: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    ...overrides,
  };
  const json = utf8(canonicalize(header));
  const output = new Uint8Array(4 + 1 + 4 + json.length + 8);
  output.set(utf8('QRV2'), 0);
  output[4] = 2;
  new DataView(output.buffer).setUint32(5, json.length);
  output.set(json, 9);
  return output;
}

describe('limits', () => {
  it('rejects NaN, Infinity and negative values', () => {
    expect(() => assertLimit('maxItems', Number.NaN)).toThrow(LimitError);
    expect(() => assertLimit('maxItems', Number.POSITIVE_INFINITY)).toThrow(LimitError);
    expect(() => assertLimit('maxItems', -1)).toThrow(LimitError);
  });

  it('rejects an oversized vault before KDF', async () => {
    const bytes = new Uint8Array(LIMITS.maxEncryptedVault + 1);
    await expect(unlockVault('password', bytes)).rejects.toMatchObject({ code: 'limit_exceeded' });
  });

  it('rejects KDF parameters outside safe bounds before hashing', async () => {
    const bytes = headerBytes({
      kdf: { alg: 'argon2id', v: 19, m: 10_000_000, t: 1, p: 1, salt: 'AAAAAAAAAAAAAAAAAAAAAA==' },
    });
    await expect(unlockVault('password', bytes)).rejects.toMatchObject({ code: 'corrupt' });
  });

  it('rejects an oversized header', async () => {
    const bytes = new Uint8Array(80 * 1024);
    bytes.set(utf8('QRV2'), 0);
    bytes[4] = 2;
    new DataView(bytes.buffer).setUint32(5, 70_000);
    await expect(unlockVault('password', bytes)).rejects.toMatchObject({ code: 'corrupt' });
  });
});

describe('state validation', () => {
  const base = {
    format: 'qrvault',
    version: 2,
    vaultId: 'vault',
    keyId: 'key',
    createdAt: '2026-01-01T00:00:00.000Z',
    items: [],
    conflicts: [],
    settings: {},
    settingsConflicts: {},
    devices: [],
  };

  it('normalizes tags order and removes zero vvec components', () => {
    const state = normalizeState({
      ...base,
      items: [
        {
          id: 'i1',
          type: 'login',
          title: 'x',
          fields: {},
          tags: ['b', 'a', 'b'],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: formatHlc({ ms: 1, counter: 0, deviceId: 'd' }),
          deletedAt: null,
          vvec: { d: 1, e: 0 },
          lastDevice: 'd',
        },
      ],
    });
    expect(state.items[0]!.tags).toEqual(['a', 'b']);
    expect(state.items[0]!.vvec).toEqual({ d: 1 });
  });

  it('rejects invalid HLC and duplicate ids', () => {
    const item = {
      id: 'i1',
      type: 'login',
      title: 'x',
      fields: {},
      tags: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: 'not-an-hlc',
      deletedAt: null,
      vvec: { d: 1 },
      lastDevice: 'd',
    };
    expect(() => normalizeState({ ...base, items: [item] })).toThrow(/HLC/);
    expect(() =>
      normalizeState({
        ...base,
        items: [
          { ...item, updatedAt: formatHlc({ ms: 1, counter: 0, deviceId: 'd' }) },
          { ...item, updatedAt: formatHlc({ ms: 2, counter: 0, deviceId: 'd' }) },
        ],
      }),
    ).toThrow(/duplicate/);
  });
});
