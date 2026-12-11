import { compareHlc, formatHlc, nextHlc } from './hlc';
import { randomUuid } from './ids';
import type { Device, Item, ItemType, SettingValue, VaultState } from './types';
import { vvecInc, vvecMerge } from './vvec';

export interface ItemInput {
  type: ItemType;
  title: string;
  fields: Record<string, string>;
  tags: string[];
}

export class ConflictedItemError extends Error {
  constructor(readonly itemId: string) {
    super('item has an unresolved conflict');
    this.name = 'ConflictedItemError';
  }
}

const iso = (now: number): string => new Date(now).toISOString();

function normalizeTags(tags: string[]): string[] {
  return [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
}

function withItem(state: VaultState, item: Item): VaultState {
  const items = state.items.some((entry) => entry.id === item.id)
    ? state.items.map((entry) => (entry.id === item.id ? item : entry))
    : [...state.items, item];
  return { ...state, items };
}

export function addItem(
  state: VaultState,
  deviceId: string,
  input: ItemInput,
  now = Date.now(),
): { state: VaultState; item: Item } {
  const item: Item = {
    id: randomUuid(),
    type: input.type,
    title: input.title,
    fields: { ...input.fields },
    tags: normalizeTags(input.tags),
    createdAt: iso(now),
    updatedAt: formatHlc(nextHlc(null, deviceId, now)),
    deletedAt: null,
    vvec: { [deviceId]: 1 },
    lastDevice: deviceId,
  };
  return { state: withItem(state, item), item };
}

export function updateItem(
  state: VaultState,
  deviceId: string,
  itemId: string,
  patch: Partial<ItemInput>,
  now = Date.now(),
): VaultState {
  const current = state.items.find((item) => item.id === itemId);
  if (!current) throw new Error(`item not found: ${itemId}`);
  if (current.conflictId) throw new ConflictedItemError(itemId);

  const updated: Item = {
    ...current,
    ...patch,
    fields: patch.fields ? { ...patch.fields } : current.fields,
    tags: patch.tags ? normalizeTags(patch.tags) : current.tags,
    vvec: vvecInc(current.vvec, deviceId),
    updatedAt: formatHlc(nextHlc(current.updatedAt, deviceId, now)),
    lastDevice: deviceId,
  };
  return withItem(state, updated);
}

export function deleteItem(
  state: VaultState,
  deviceId: string,
  itemId: string,
  now = Date.now(),
): VaultState {
  const current = state.items.find((item) => item.id === itemId);
  if (!current) throw new Error(`item not found: ${itemId}`);
  if (current.conflictId) throw new ConflictedItemError(itemId);

  const hlc = formatHlc(nextHlc(current.updatedAt, deviceId, now));
  return withItem(state, {
    ...current,
    deletedAt: hlc,
    updatedAt: hlc,
    vvec: vvecInc(current.vvec, deviceId),
    lastDevice: deviceId,
  });
}

export function restoreItem(
  state: VaultState,
  deviceId: string,
  itemId: string,
  now = Date.now(),
): VaultState {
  const current = state.items.find((item) => item.id === itemId);
  if (!current) throw new Error(`item not found: ${itemId}`);

  return withItem(state, {
    ...current,
    deletedAt: null,
    updatedAt: formatHlc(nextHlc(current.updatedAt, deviceId, now)),
    vvec: vvecInc(current.vvec, deviceId),
    lastDevice: deviceId,
  });
}

export function resolveConflict(
  state: VaultState,
  deviceId: string,
  conflictId: string,
  chosenHash: string,
  mergedFields?: Record<string, string>,
  now = Date.now(),
): VaultState {
  const conflict = state.conflicts.find((entry) => entry.id === conflictId);
  if (!conflict) throw new Error(`conflict not found: ${conflictId}`);

  const chosen = conflict.versions.find((version) => version.hash === chosenHash);
  if (!chosen) throw new Error(`version not found: ${chosenHash}`);

  const mergedVvec = conflict.versions.reduce(
    (accumulator, version) => vvecMerge(accumulator, version.item.vvec),
    {} as Record<string, number>,
  );
  const latest = conflict.versions
    .map((version) => version.item.updatedAt)
    .sort(compareHlc)
    .at(-1)!;

  const item: Item = {
    ...chosen.item,
    fields: mergedFields ? { ...mergedFields } : { ...chosen.item.fields },
    tags: normalizeTags(chosen.item.tags),
    vvec: vvecInc(mergedVvec, deviceId),
    updatedAt: formatHlc(nextHlc(latest, deviceId, now)),
    lastDevice: deviceId,
  };
  delete item.conflictId;

  return {
    ...withItem(state, item),
    conflicts: state.conflicts.filter((entry) => entry.id !== conflictId),
  };
}

export function setSetting(
  state: VaultState,
  deviceId: string,
  key: string,
  value: SettingValue['value'],
  now = Date.now(),
): VaultState {
  const current = state.settings[key];
  const setting: SettingValue = {
    value,
    vvec: current ? vvecInc(current.vvec, deviceId) : { [deviceId]: 1 },
    updatedAt: formatHlc(nextHlc(current?.updatedAt ?? null, deviceId, now)),
  };
  const settingsConflicts = { ...state.settingsConflicts };
  delete settingsConflicts[key];
  return { ...state, settings: { ...state.settings, [key]: setting }, settingsConflicts };
}

export function resolveSettingConflict(
  state: VaultState,
  deviceId: string,
  key: string,
  chosenHash: string,
  now = Date.now(),
): VaultState {
  const conflict = state.settingsConflicts[key];
  if (!conflict) throw new Error(`setting conflict not found: ${key}`);
  const chosen = conflict.versions.find((version) => version.hash === chosenHash);
  if (!chosen) throw new Error(`setting version not found: ${chosenHash}`);

  const mergedVvec = conflict.versions.reduce(
    (accumulator, version) => vvecMerge(accumulator, version.setting.vvec),
    {} as Record<string, number>,
  );
  const latest = conflict.versions
    .map((version) => version.setting.updatedAt)
    .sort(compareHlc)
    .at(-1)!;
  const settingsConflicts = { ...state.settingsConflicts };
  delete settingsConflicts[key];

  return {
    ...state,
    settings: {
      ...state.settings,
      [key]: {
        value: chosen.setting.value,
        vvec: vvecInc(mergedVvec, deviceId),
        updatedAt: formatHlc(nextHlc(latest, deviceId, now)),
      },
    },
    settingsConflicts,
  };
}

export function touchDevice(
  state: VaultState,
  deviceId: string,
  name: string,
  now = Date.now(),
): VaultState {
  const lastVvec = state.items.reduce(
    (accumulator, item) => vvecMerge(accumulator, item.vvec),
    {} as Record<string, number>,
  );
  const existing = state.devices.find((device) => device.deviceId === deviceId);
  const device: Device = {
    deviceId,
    name,
    lastSeen: iso(now),
    lastVvec: existing ? vvecMerge(existing.lastVvec, lastVvec) : lastVvec,
  };
  const devices = state.devices.some((entry) => entry.deviceId === deviceId)
    ? state.devices.map((entry) => (entry.deviceId === deviceId ? device : entry))
    : [...state.devices, device];
  return { ...state, devices };
}

export function activeItems(state: VaultState): Item[] {
  return state.items.filter((item) => item.deletedAt === null);
}

export function deletedItems(state: VaultState): Item[] {
  return state.items.filter((item) => item.deletedAt !== null);
}
