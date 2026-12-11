import { describe, expect, it } from 'vitest';
import { canonicalize } from '../src/core/canonical';
import { formatHlc } from '../src/core/hlc';
import { collectTombstones, forgetDevice, itemVersionHash, mergeVaults } from '../src/core/merge';
import type { Item, SettingValue, VaultState, VVec } from '../src/core/types';

const VAULT_ID = '11111111-1111-4111-8111-111111111111';
const KEY_ID = '22222222-2222-4222-8222-222222222222';

function baseState(): VaultState {
  return {
    format: 'qrvault',
    version: 2,
    vaultId: VAULT_ID,
    keyId: KEY_ID,
    createdAt: '2026-01-01T00:00:00.000Z',
    items: [],
    conflicts: [],
    settings: {},
    settingsConflicts: {},
    devices: [],
  };
}

function makeItem(
  id: string,
  vvec: VVec,
  title: string,
  updatedMs: number,
  deleted = false,
): Item {
  return {
    id,
    type: 'login',
    title,
    fields: { password: `secret-${title}` },
    tags: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: formatHlc({ ms: updatedMs, counter: 0, deviceId: 'dev-a' }),
    deletedAt: deleted ? formatHlc({ ms: updatedMs + 1, counter: 0, deviceId: 'dev-a' }) : null,
    vvec,
    lastDevice: 'dev-a',
  };
}

function stateWith(items: Item[], settings: Record<string, SettingValue> = {}): VaultState {
  return { ...baseState(), items, settings };
}

function allVersionHashes(state: VaultState): Set<string> {
  const hashes = new Set<string>();
  for (const item of state.items) hashes.add(itemVersionHash(item));
  for (const conflict of state.conflicts) {
    for (const version of conflict.versions) hashes.add(version.hash);
  }
  return hashes;
}

describe('merge', () => {
  it('produces a deterministic conflict for concurrent edits', () => {
    const a = stateWith([makeItem('i1', { 'dev-a': 1 }, 'A', 100)]);
    const b = stateWith([makeItem('i1', { 'dev-b': 1 }, 'B', 200)]);

    const ab = mergeVaults(a, b);
    const ba = mergeVaults(b, a);

    expect(ab.conflicts).toHaveLength(1);
    expect(ab.conflicts[0]!.id).toBe(ba.conflicts[0]!.id);
    expect(canonicalize(ab)).toBe(canonicalize(ba));

    expect(ab.items[0]!.conflictId).toBe(ab.conflicts[0]!.id);
    expect(ab.conflicts[0]!.versions.map((version) => version.item.title).sort()).toEqual([
      'A',
      'B',
    ]);
    expect(ab.items[0]!.title).toBe('B');
  });

  it('lets a dominating version win without a conflict', () => {
    const a = stateWith([makeItem('i1', { 'dev-a': 2, 'dev-b': 1 }, 'newer', 200)]);
    const b = stateWith([makeItem('i1', { 'dev-a': 1 }, 'older', 100)]);

    const merged = mergeVaults(a, b);
    expect(merged.conflicts).toHaveLength(0);
    expect(merged.items[0]!.title).toBe('newer');
  });

  it('treats concurrent delete and edit as a conflict, not a silent resurrection', () => {
    const deleted = stateWith([makeItem('i1', { 'dev-a': 1 }, 'gone', 100, true)]);
    const edited = stateWith([makeItem('i1', { 'dev-b': 1 }, 'alive', 200)]);

    const merged = mergeVaults(deleted, edited);
    expect(merged.conflicts).toHaveLength(1);
    const versions = merged.conflicts[0]!.versions.map((version) => version.item);
    expect(versions.some((item) => item.deletedAt !== null)).toBe(true);
    expect(versions.some((item) => item.deletedAt === null)).toBe(true);
  });

  it('lets a dominating tombstone win and keeps the item deleted', () => {
    const deleted = stateWith([makeItem('i1', { 'dev-a': 2, 'dev-b': 1 }, 'gone', 300, true)]);
    const edited = stateWith([makeItem('i1', { 'dev-a': 1 }, 'alive', 100)]);

    const merged = mergeVaults(deleted, edited);
    expect(merged.conflicts).toHaveLength(0);
    expect(merged.items[0]!.deletedAt).not.toBeNull();
  });

  it('keeps all concurrent versions (no data loss)', () => {
    const a = stateWith([
      makeItem('i1', { 'dev-a': 1 }, 'A1', 100),
      makeItem('i2', { 'dev-a': 1 }, 'A2', 100),
    ]);
    const b = stateWith([
      makeItem('i1', { 'dev-b': 1 }, 'B1', 200),
      makeItem('i3', { 'dev-b': 1 }, 'B3', 200),
    ]);

    const merged = mergeVaults(a, b);
    const hashes = allVersionHashes(merged);
    const inputVersions = [...a.items, ...b.items];
    for (const version of inputVersions) {
      const dominated = inputVersions.some(
        (other) =>
          other.id === version.id &&
          other !== version &&
          Object.entries(version.vvec).every(([device, counter]) => (other.vvec[device] ?? 0) >= counter) &&
          canonicalize(other.vvec) !== canonicalize(version.vvec),
      );
      if (!dominated) expect(hashes.has(itemVersionHash(version))).toBe(true);
    }
  });

  it('merges settings and records concurrent setting conflicts', () => {
    const a = stateWith([], {
      autolock: {
        value: 5,
        vvec: { 'dev-a': 1 },
        updatedAt: formatHlc({ ms: 100, counter: 0, deviceId: 'dev-a' }),
      },
    });
    const b = stateWith([], {
      autolock: {
        value: 10,
        vvec: { 'dev-b': 1 },
        updatedAt: formatHlc({ ms: 200, counter: 0, deviceId: 'dev-b' }),
      },
    });

    const merged = mergeVaults(a, b);
    expect(merged.settingsConflicts.autolock).toBeDefined();
    expect(merged.settings.autolock!.value).toBe(10);
  });

  it('rejects merging another vault or key', () => {
    const a = baseState();
    const b = { ...baseState(), vaultId: 'other' };
    expect(() => mergeVaults(a, b)).toThrow(/vaultId/);

    const c = { ...baseState(), keyId: 'other' };
    expect(() => mergeVaults(a, c)).toThrow(/keyId/);
  });

  it('merges devices deterministically when lastSeen is equal', () => {
    const a = baseState();
    a.devices = [{ deviceId: 'd1', name: 'Alpha', lastSeen: '2026-01-01T00:00:00.000Z', lastVvec: { d1: 1 } }];
    const b = baseState();
    b.devices = [{ deviceId: 'd1', name: 'Beta', lastSeen: '2026-01-01T00:00:00.000Z', lastVvec: { d1: 2 } }];

    expect(canonicalize(mergeVaults(a, b))).toBe(canonicalize(mergeVaults(b, a)));
    expect(mergeVaults(a, b).devices[0]!.name).toBe('Beta');
    expect(mergeVaults(a, b).devices[0]!.lastVvec).toEqual({ d1: 2 });
  });

  it('collects tombstones only after every known device has seen them', () => {
    const state = baseState();
    state.items = [makeItem('i1', { d1: 1 }, 'gone', 100, true)];
    state.devices = [
      { deviceId: 'd1', name: 'A', lastSeen: '2026-01-01T00:00:00.000Z', lastVvec: { d1: 1 } },
      { deviceId: 'd2', name: 'B', lastSeen: '2026-01-01T00:00:00.000Z', lastVvec: {} },
    ];

    expect(collectTombstones(state).items).toHaveLength(1);
    state.devices[1]!.lastVvec = { d1: 1 };
    expect(collectTombstones(state).items).toHaveLength(0);

    const forgotten = forgetDevice(state, 'd1');
    expect(forgotten.items).toHaveLength(0);
    expect(forgotten.devices).toHaveLength(1);
  });
});

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEVICES = ['dev-a', 'dev-b', 'dev-c'];
const ITEM_IDS = ['i1', 'i2', 'i3', 'i4', 'i5'];

function randomStates(seed: number): { a: VaultState; b: VaultState; c: VaultState } {
  const rng = mulberry32(seed);
  const pool: Item[] = [];

  for (const id of ITEM_IDS) {
    const count = 1 + Math.floor(rng() * 3);
    for (let index = 0; index < count; index += 1) {
      const vvec: VVec = {};
      for (const device of DEVICES) {
        if (rng() < 0.6) vvec[device] = 1 + Math.floor(rng() * 3);
      }
      if (Object.keys(vvec).length === 0) vvec[DEVICES[0]!] = 1;
      pool.push(makeItem(id, vvec, `${id}-v${index}`, 1000 + Math.floor(rng() * 50), rng() < 0.25));
    }
  }

  const states = [baseState(), baseState(), baseState()];
  for (const state of states) {
    state.devices = DEVICES.map((deviceId) => ({
      deviceId,
      name: `device ${deviceId}`,
      lastSeen: '2026-01-01T00:00:00.000Z',
      lastVvec: {},
    }));
    state.settings.autolock = {
      value: 5 + Math.floor(rng() * 20),
      vvec: { [DEVICES[Math.floor(rng() * DEVICES.length)]!]: 1 },
      updatedAt: formatHlc({ ms: 1000 + Math.floor(rng() * 50), counter: 0, deviceId: 'dev-a' }),
    };
  }

  // Each state may contain at most one version of an item id.
  const byId = new Map<string, Item[]>();
  for (const item of pool) {
    const bucket = byId.get(item.id) ?? [];
    bucket.push(item);
    byId.set(item.id, bucket);
  }
  for (const versions of byId.values()) {
    const order = [0, 1, 2];
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    versions.forEach((item, index) => {
      if (rng() < 0.85) states[order[index % order.length]!]!.items.push(item);
    });
  }

  return { a: states[0]!, b: states[1]!, c: states[2]! };
}

describe('merge properties', () => {
  it('is commutative, associative and idempotent', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const { a, b, c } = randomStates(seed);
      const ab = mergeVaults(a, b);
      const ba = mergeVaults(b, a);
      expect(canonicalize(ab)).toBe(canonicalize(ba));

      const left = mergeVaults(ab, c);
      const right = mergeVaults(a, mergeVaults(b, c));
      expect(canonicalize(left)).toBe(canonicalize(right));

      expect(canonicalize(mergeVaults(ab, a))).toBe(canonicalize(ab));
      expect(canonicalize(mergeVaults(ab, b))).toBe(canonicalize(ab));
    }
  });
});
