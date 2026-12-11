import { canonicalBytes, canonicalize } from './canonical';
import { parseHlc } from './hlc';
import { LIMITS, assertLimit } from './limits';
import type {
  Conflict,
  ConflictVersion,
  Device,
  Item,
  ItemType,
  SettingConflict,
  SettingValue,
  VaultState,
  VVec,
} from './types';

export class StateValidationError extends Error {
  readonly code = 'invalid_state';

  constructor(message: string) {
    super(message);
    this.name = 'StateValidationError';
  }
}

const ITEM_TYPES: readonly ItemType[] = ['login', 'note', 'card', 'identity'];

function fail(message: string): never {
  throw new StateValidationError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, name: string, max?: number): string {
  if (typeof value !== 'string') fail(`${name} must be a string`);
  if (max !== undefined) assertLimit(max === LIMITS.maxTitleChars ? 'maxTitleChars' : 'maxFieldChars', value.length);
  return value;
}

function requireHlc(value: unknown, name: string): string {
  if (typeof value !== 'string') fail(`${name} must be an HLC string`);
  try {
    parseHlc(value);
  } catch {
    fail(`${name} is not a valid HLC`);
  }
  return value;
}

function requireIso(value: unknown, name: string): string {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) fail(`${name} must be an ISO date`);
  return value;
}

export function normalizeVvec(raw: unknown, name = 'vvec'): VVec {
  if (!isRecord(raw)) fail(`${name} must be an object`);
  const output: VVec = {};
  for (const [deviceId, counter] of Object.entries(raw)) {
    if (!deviceId) fail(`${name} has an empty device id`);
    if (typeof counter !== 'number' || !Number.isSafeInteger(counter) || counter < 0) {
      fail(`${name} counter must be a non-negative integer`);
    }
    if (counter > 0) output[deviceId] = counter;
  }
  return output;
}

function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) fail('tags must be an array');
  if (raw.length > LIMITS.maxTagsPerItem) assertLimit('maxTagsPerItem', raw.length);
  const tags = new Set<string>();
  for (const tag of raw) {
    if (typeof tag !== 'string') fail('tag must be a string');
    assertLimit('maxTagChars', tag.length);
    if (tag.trim()) tags.add(tag.trim());
  }
  return [...tags].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function normalizeFields(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) fail('fields must be an object');
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string') fail(`field ${key} must be a string`);
    assertLimit('maxFieldChars', value.length);
    fields[key] = value;
  }
  return fields;
}

export function normalizeItem(raw: unknown): Item {
  if (!isRecord(raw)) fail('item must be an object');
  const type = raw.type;
  if (typeof type !== 'string' || !ITEM_TYPES.includes(type as ItemType)) fail('invalid item type');

  const item: Item = {
    id: requireString(raw.id, 'item.id'),
    type: type as ItemType,
    title: requireString(raw.title, 'item.title', LIMITS.maxTitleChars),
    fields: normalizeFields(raw.fields),
    tags: normalizeTags(raw.tags),
    createdAt: requireIso(raw.createdAt, 'item.createdAt'),
    updatedAt: requireHlc(raw.updatedAt, 'item.updatedAt'),
    deletedAt: raw.deletedAt === null ? null : requireHlc(raw.deletedAt, 'item.deletedAt'),
    vvec: normalizeVvec(raw.vvec, 'item.vvec'),
    lastDevice: requireString(raw.lastDevice, 'item.lastDevice'),
  };
  if (raw.conflictId !== undefined) {
    if (typeof raw.conflictId !== 'string') fail('item.conflictId must be a string');
    item.conflictId = raw.conflictId;
  }

  assertLimit('maxItemBytes', canonicalBytes(item).length);
  return item;
}

function normalizeConflictVersion(raw: unknown): ConflictVersion {
  if (!isRecord(raw)) fail('conflict version must be an object');
  return {
    hash: requireString(raw.hash, 'conflict.version.hash'),
    item: normalizeItem(raw.item),
  };
}

function normalizeConflict(raw: unknown): Conflict {
  if (!isRecord(raw)) fail('conflict must be an object');
  if (!Array.isArray(raw.versions) || raw.versions.length < 2) fail('conflict must have at least two versions');
  return {
    id: requireString(raw.id, 'conflict.id'),
    itemId: requireString(raw.itemId, 'conflict.itemId'),
    versions: raw.versions.map(normalizeConflictVersion),
    createdAt: requireHlc(raw.createdAt, 'conflict.createdAt'),
    resolvedAt: raw.resolvedAt === null ? null : requireHlc(raw.resolvedAt, 'conflict.resolvedAt'),
  };
}

function normalizeSetting(raw: unknown): SettingValue {
  if (!isRecord(raw)) fail('setting must be an object');
  try {
    canonicalize(raw.value);
  } catch {
    fail('setting value is not canonicalizable');
  }
  return {
    value: raw.value as SettingValue['value'],
    vvec: normalizeVvec(raw.vvec, 'setting.vvec'),
    updatedAt: requireHlc(raw.updatedAt, 'setting.updatedAt'),
  };
}

function normalizeDevice(raw: unknown): Device {
  if (!isRecord(raw)) fail('device must be an object');
  return {
    deviceId: requireString(raw.deviceId, 'device.deviceId'),
    name: requireString(raw.name, 'device.name'),
    lastSeen: requireIso(raw.lastSeen, 'device.lastSeen'),
    lastVvec: normalizeVvec(raw.lastVvec, 'device.lastVvec'),
  };
}

/**
 * Validates untrusted state (decrypted vault or sync package) and returns a
 * normalized deep copy: tags sorted, zero vvec components removed.
 */
export function normalizeState(raw: unknown): VaultState {
  if (!isRecord(raw)) fail('state must be an object');
  if (raw.format !== 'qrvault' || raw.version !== 2) fail('unsupported vault state');
  if (!Array.isArray(raw.items)) fail('items must be an array');
  if (!Array.isArray(raw.conflicts)) fail('conflicts must be an array');
  if (!Array.isArray(raw.devices)) fail('devices must be an array');
  if (!isRecord(raw.settings)) fail('settings must be an object');
  if (!isRecord(raw.settingsConflicts)) fail('settingsConflicts must be an object');

  assertLimit('maxItems', raw.items.length);

  const items = raw.items.map(normalizeItem);
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) fail(`duplicate item id ${item.id}`);
    ids.add(item.id);
  }

  const conflicts = raw.conflicts.map(normalizeConflict);
  const conflictIds = new Set<string>();
  for (const conflict of conflicts) {
    if (conflictIds.has(conflict.id)) fail(`duplicate conflict id ${conflict.id}`);
    conflictIds.add(conflict.id);
  }

  const settings: Record<string, SettingValue> = {};
  for (const [key, value] of Object.entries(raw.settings)) {
    settings[key] = normalizeSetting(value);
  }

  const settingsConflicts: Record<string, SettingConflict> = {};
  for (const [key, value] of Object.entries(raw.settingsConflicts)) {
    if (!isRecord(value) || !Array.isArray(value.versions) || value.versions.length < 2) {
      fail('invalid setting conflict');
    }
    settingsConflicts[key] = {
      id: requireString(value.id, 'settingConflict.id'),
      key: requireString(value.key, 'settingConflict.key'),
      createdAt: requireHlc(value.createdAt, 'settingConflict.createdAt'),
      versions: value.versions.map((version) => {
        if (!isRecord(version)) fail('invalid setting conflict version');
        return {
          hash: requireString(version.hash, 'settingConflict.version.hash'),
          setting: normalizeSetting(version.setting),
        };
      }),
    };
  }

  const devices = raw.devices.map(normalizeDevice);

  return {
    format: 'qrvault',
    version: 2,
    vaultId: requireString(raw.vaultId, 'vaultId'),
    keyId: requireString(raw.keyId, 'keyId'),
    createdAt: requireIso(raw.createdAt, 'createdAt'),
    items,
    conflicts,
    settings,
    settingsConflicts,
    devices,
  };
}
