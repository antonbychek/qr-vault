import { randomUuid } from '../core/ids';
import { fromBase64, toBase64 } from '../crypto/encoding';

const META = {
  installed: 'qv.installed',
  deviceId: 'qv.deviceId',
  deviceName: 'qv.deviceName',
} as const;

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const api = await import('@tauri-apps/api/core');
  return api.invoke<T>(command, args);
}

function readMeta(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeMeta(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // localStorage may be unavailable; the vault file still works.
  }
}

export async function loadVaultBytes(): Promise<Uint8Array | null> {
  const data = await invoke<string | null>('load_vault');
  return data ? fromBase64(data) : null;
}

export async function saveVaultBytes(bytes: Uint8Array): Promise<void> {
  await invoke('save_vault', { data: toBase64(bytes) });
}

export async function loadBackupBytes(): Promise<Uint8Array | null> {
  const data = await invoke<string | null>('load_backup');
  return data ? fromBase64(data) : null;
}

export async function saveBackupBytes(bytes: Uint8Array): Promise<void> {
  await invoke('save_backup', { data: toBase64(bytes) });
}

export async function clearVault(): Promise<void> {
  await invoke('delete_vault');
}

export async function resetVault(): Promise<void> {
  await invoke('delete_vault');
  try {
    localStorage.removeItem(META.installed);
    localStorage.removeItem(META.deviceId);
    localStorage.removeItem(META.deviceName);
  } catch {
    // ignore
  }
}

export async function isInstalled(): Promise<boolean> {
  return readMeta(META.installed) === 'true';
}

export async function markInstalled(): Promise<void> {
  writeMeta(META.installed, 'true');
}

export async function getDeviceId(): Promise<string> {
  const existing = readMeta(META.deviceId);
  if (existing) return existing;
  const id = randomUuid();
  writeMeta(META.deviceId, id);
  return id;
}

export async function getDeviceName(): Promise<string> {
  const existing = readMeta(META.deviceName);
  if (existing) return existing;
  const name = `Desktop ${randomUuid().slice(0, 4)}`;
  writeMeta(META.deviceName, name);
  return name;
}

export async function setDeviceName(name: string): Promise<void> {
  writeMeta(META.deviceName, name);
}

export async function describeVaultPath(): Promise<string> {
  return invoke<string>('vault_path');
}
