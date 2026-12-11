export type ItemType = 'login' | 'note' | 'card' | 'identity';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

/** Version vector: deviceId -> monotonic counter. */
export type VVec = Record<string, number>;

export interface Item {
  id: string;
  type: ItemType;
  title: string;
  fields: Record<string, string>;
  tags: string[];
  createdAt: string;
  /** HLC string: "<physicalMs>:<logical>:<deviceId>". */
  updatedAt: string;
  /** HLC string or null for a live item. */
  deletedAt: string | null;
  vvec: VVec;
  lastDevice: string;
  /** UI marker set by merge when concurrent versions exist. Never hashed. */
  conflictId?: string;
}

export interface SettingValue {
  value: JsonValue;
  vvec: VVec;
  updatedAt: string;
}

export interface Device {
  deviceId: string;
  name: string;
  lastSeen: string;
  lastVvec: VVec;
}

export interface ConflictVersion {
  hash: string;
  item: Item;
}

export interface Conflict {
  id: string;
  itemId: string;
  versions: ConflictVersion[];
  createdAt: string;
  resolvedAt: string | null;
}

export interface SettingConflictVersion {
  hash: string;
  setting: SettingValue;
}

export interface SettingConflict {
  id: string;
  key: string;
  versions: SettingConflictVersion[];
  createdAt: string;
}

export interface VaultState {
  format: 'qrvault';
  version: 2;
  vaultId: string;
  keyId: string;
  createdAt: string;
  items: Item[];
  conflicts: Conflict[];
  settings: Record<string, SettingValue>;
  settingsConflicts: Record<string, SettingConflict>;
  devices: Device[];
}
