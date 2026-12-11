import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { canonicalBytes } from './canonical';
import { compareHlc } from './hlc';
import type {
  Conflict,
  ConflictVersion,
  Device,
  Item,
  SettingConflict,
  SettingConflictVersion,
  SettingValue,
  VaultState,
} from './types';
import { normalizeState } from './validate';
import { vvecCovers, vvecDominates, vvecMerge } from './vvec';

export class MergeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MergeError';
  }
}

/** Hash of an item version. The UI-only `conflictId` marker is excluded. */
export function itemVersionHash(item: Item): string {
  const copy: Record<string, unknown> = { ...item };
  delete copy.conflictId;
  return bytesToHex(sha256(canonicalBytes(copy)));
}

function cleanItem(item: Item): Item {
  const copy = { ...item };
  delete copy.conflictId;
  return { ...copy, vvec: { ...copy.vvec } };
}

function settingVersionHash(setting: SettingValue): string {
  return bytesToHex(sha256(canonicalBytes(setting)));
}

function conflictId(scope: string, hashes: string[]): string {
  // AC-MERGE-004: sha256(itemId + sorted(versionHashes)).
  const material = new TextEncoder().encode(scope + [...hashes].sort().join(''));
  return bytesToHex(sha256(material));
}

interface ItemMerge {
  item: Item;
  conflict: Conflict | null;
}

function mergeItemVersions(input: Item[]): ItemMerge {
  const byHash = new Map<string, Item>();
  for (const item of input) {
    byHash.set(itemVersionHash(item), item);
  }
  const versions = [...byHash.values()];

  const maximal = versions.filter(
    (candidate) => !versions.some((other) => vvecDominates(other.vvec, candidate.vvec)),
  );

  if (maximal.length === 1) {
    return { item: cleanItem(maximal[0]!), conflict: null };
  }

  // Only maximal (concurrent) versions belong to the conflict. Causally
  // dominated versions are obsolete and must not change the conflict identity.
  const conflictVersions: ConflictVersion[] = maximal
    .map((version) => ({ hash: itemVersionHash(version), item: cleanItem(version) }))
    .sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0));

  // The displayed version must be one of the maximal (concurrent) versions.
  // A causally dominated version can be newer by wall clock but is still obsolete.
  const display = [...maximal]
    .sort((a, b) => {
      const byHlc = compareHlc(b.updatedAt, a.updatedAt);
      return byHlc !== 0 ? byHlc : itemVersionHash(a) < itemVersionHash(b) ? -1 : 1;
    })[0]!;
  const id = conflictId(display.id, conflictVersions.map((version) => version.hash));
  const createdAt = conflictVersions
    .map((version) => version.item.updatedAt)
    .sort(compareHlc)[0]!;

  return {
    item: { ...cleanItem(display), conflictId: id },
    conflict: {
      id,
      itemId: display.id,
      versions: conflictVersions,
      createdAt,
      resolvedAt: null,
    },
  };
}

interface SettingMerge {
  setting: SettingValue;
  conflict: SettingConflict | null;
}

function mergeSettingVersions(key: string, input: SettingValue[]): SettingMerge {
  const byHash = new Map<string, SettingValue>();
  for (const setting of input) {
    byHash.set(settingVersionHash(setting), setting);
  }
  const versions = [...byHash.values()];

  const maximal = versions.filter(
    (candidate) => !versions.some((other) => vvecDominates(other.vvec, candidate.vvec)),
  );

  if (maximal.length === 1) {
    return { setting: maximal[0]!, conflict: null };
  }

  const conflictVersions: SettingConflictVersion[] = maximal
    .map((setting) => ({ hash: settingVersionHash(setting), setting }))
    .sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0));

  const displaySetting = [...maximal]
    .sort((a, b) => {
      const byHlc = compareHlc(b.updatedAt, a.updatedAt);
      if (byHlc !== 0) return byHlc;
      return settingVersionHash(a) < settingVersionHash(b) ? -1 : 1;
    })[0]!;
  const display = {
    hash: settingVersionHash(displaySetting),
    setting: displaySetting,
  };

  return {
    setting: display.setting,
    conflict: {
      id: conflictId(`setting:${key}`, conflictVersions.map((version) => version.hash)),
      key,
      versions: conflictVersions,
      createdAt: conflictVersions
        .map((version) => version.setting.updatedAt)
        .sort(compareHlc)[0]!,
    },
  };
}

function mergeDevice(a: Device, b: Device): Device {
  const aTime = Date.parse(a.lastSeen);
  const bTime = Date.parse(b.lastSeen);
  let newer: Device;
  if (aTime !== bTime) newer = aTime > bTime ? a : b;
  else newer = a.name >= b.name ? a : b;
  return {
    deviceId: a.deviceId,
    name: newer.name,
    lastSeen: newer.lastSeen,
    lastVvec: vvecMerge(a.lastVvec, b.lastVvec),
  };
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function assertCompatible(a: VaultState, b: VaultState): void {
  if (a.format !== b.format || a.version !== b.version) {
    throw new MergeError('incompatible vault format');
  }
  if (a.vaultId !== b.vaultId) {
    throw new MergeError('vaultId mismatch: refusing to merge different vaults');
  }
  if (a.keyId !== b.keyId) {
    throw new MergeError('keyId mismatch: different vault key');
  }
}

/**
 * Deterministic full-state merge (SPEC §4.5).
 *
 * Concurrent item versions are never dropped: they form a first-class Conflict
 * with a deterministic id. Tombstones participate in the same dominance rules.
 */
export function mergeVaults(left: VaultState, right: VaultState): VaultState {
  const a = normalizeState(left);
  const b = normalizeState(right);
  assertCompatible(a, b);

  const itemVersions = new Map<string, Item[]>();
  const addItem = (item: Item): void => {
    const bucket = itemVersions.get(item.id);
    if (bucket) bucket.push(item);
    else itemVersions.set(item.id, [item]);
  };

  const settingVersions = new Map<string, SettingValue[]>();
  const addSetting = (key: string, setting: SettingValue): void => {
    const bucket = settingVersions.get(key);
    if (bucket) bucket.push(setting);
    else settingVersions.set(key, [setting]);
  };

  for (const state of [a, b]) {
    for (const item of state.items) addItem(item);
    for (const conflict of state.conflicts) {
      for (const version of conflict.versions) addItem(version.item);
    }
    for (const [key, setting] of Object.entries(state.settings)) addSetting(key, setting);
    for (const conflict of Object.values(state.settingsConflicts)) {
      for (const version of conflict.versions) addSetting(conflict.key, version.setting);
    }
  }

  const items: Item[] = [];
  const conflicts: Conflict[] = [];
  for (const [id, versions] of itemVersions) {
    const merged = mergeItemVersions(versions);
    items.push(merged.item);
    if (merged.conflict) conflicts.push(merged.conflict);
    else if (merged.item.id !== id) throw new MergeError('item id changed during merge');
  }

  const settings: Record<string, SettingValue> = {};
  const settingsConflicts: Record<string, SettingConflict> = {};
  for (const [key, versions] of settingVersions) {
    const merged = mergeSettingVersions(key, versions);
    settings[key] = {
      value: cloneJson(merged.setting.value),
      vvec: { ...merged.setting.vvec },
      updatedAt: merged.setting.updatedAt,
    };
    if (merged.conflict) settingsConflicts[key] = merged.conflict;
  }

  const devices = new Map<string, Device>();
  for (const device of [...a.devices, ...b.devices]) {
    const current = devices.get(device.deviceId);
    devices.set(device.deviceId, current ? mergeDevice(current, device) : { ...device, lastVvec: { ...device.lastVvec } });
  }

  return {
    format: 'qrvault',
    version: 2,
    vaultId: a.vaultId,
    keyId: a.keyId,
    createdAt: a.createdAt <= b.createdAt ? a.createdAt : b.createdAt,
    items: items.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)),
    conflicts: conflicts.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)),
    settings: Object.fromEntries(Object.entries(settings).sort(([left], [right]) => (left < right ? -1 : 1))),
    settingsConflicts: Object.fromEntries(
      Object.entries(settingsConflicts).sort(([left], [right]) => (left < right ? -1 : 1)),
    ),
    devices: [...devices.values()].sort((left, right) =>
      left.deviceId < right.deviceId ? -1 : left.deviceId > right.deviceId ? 1 : 0,
    ),
  };
}

export function mergeMany(states: VaultState[]): VaultState {
  if (states.length === 0) throw new MergeError('mergeMany: no states');
  return states.slice(1).reduce((accumulator, state) => mergeVaults(accumulator, state), states[0]!);
}

/**
 * Removes tombstones that every known device has already observed.
 * A device is considered to have observed a version when its lastVvec covers it.
 */
export function collectTombstones(state: VaultState): VaultState {
  const normalized = normalizeState(state);
  if (normalized.devices.length === 0) return normalized;

  const removable = new Set<string>();
  for (const item of normalized.items) {
    if (item.deletedAt === null) continue;
    const seenByAll = normalized.devices.every((device) => vvecCovers(device.lastVvec, item.vvec));
    if (seenByAll) removable.add(item.id);
  }
  if (removable.size === 0) return normalized;

  return {
    ...normalized,
    items: normalized.items.filter((item) => !removable.has(item.id)),
    conflicts: normalized.conflicts.filter((conflict) => !removable.has(conflict.itemId)),
  };
}

/**
 * Forgets a device. Its old versions can no longer be distinguished from
 * already-collected tombstones, so the caller must warn the user.
 */
export function forgetDevice(state: VaultState, deviceId: string): VaultState {
  const normalized = normalizeState(state);
  return collectTombstones({
    ...normalized,
    devices: normalized.devices.filter((device) => device.deviceId !== deviceId),
  });
}
