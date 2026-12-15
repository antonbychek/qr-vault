import { randomUuid } from '../core/ids';
import { translate } from '../i18n';

const DB_NAME = 'qr-vault';
const DB_VERSION = 1;
const STORE = 'kv';

export const STORAGE_KEYS = {
  vault: 'vault',
  backup: 'backup',
  installed: 'installed',
  deviceId: 'deviceId',
  deviceName: 'deviceName',
  lastVaultId: 'lastVaultId',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      dbPromise = null;
      reject(
        new Error(
          translate(
            'IndexedDB не открылся за 8 секунд. Закройте другие вкладки qr-vault и перезагрузите приложение.',
          ),
        ),
      );
    }, 8_000);

    const fail = (cause: unknown): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      dbPromise = null;
      reject(cause);
    };

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      clearTimeout(timer);
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => fail(request.error ?? new Error('failed to open IndexedDB'));
    request.onblocked = () =>
      fail(
        new Error(
          translate('IndexedDB заблокирован другой вкладкой qr-vault. Закройте её и повторите.'),
        ),
      );
  });
  return dbPromise;
}

async function get<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function set(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function remove(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function asBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

export async function loadVaultBytes(): Promise<Uint8Array | null> {
  return asBytes(await get<unknown>(STORAGE_KEYS.vault));
}

/** Reads the vault from the pre-Rust Tauri version (same WebView origin). */
export const loadLegacyIndexedDbVault = loadVaultBytes;

export async function saveVaultBytes(bytes: Uint8Array): Promise<void> {
  await set(STORAGE_KEYS.vault, bytes);
}

export async function loadBackupBytes(): Promise<Uint8Array | null> {
  return asBytes(await get<unknown>(STORAGE_KEYS.backup));
}

export async function saveBackupBytes(bytes: Uint8Array): Promise<void> {
  await set(STORAGE_KEYS.backup, bytes);
}

export async function clearVault(): Promise<void> {
  await remove(STORAGE_KEYS.vault);
}

export async function resetVault(): Promise<void> {
  await remove(STORAGE_KEYS.vault);
  await remove(STORAGE_KEYS.backup);
  await remove(STORAGE_KEYS.installed);
}

export async function isInstalled(): Promise<boolean> {
  return (await get<boolean>(STORAGE_KEYS.installed)) === true;
}

export async function markInstalled(): Promise<void> {
  await set(STORAGE_KEYS.installed, true);
}

export async function getDeviceId(): Promise<string> {
  const existing = await get<string>(STORAGE_KEYS.deviceId);
  if (existing) return existing;
  const id = randomUuid();
  await set(STORAGE_KEYS.deviceId, id);
  return id;
}

export async function getDeviceName(): Promise<string> {
  const existing = await get<string>(STORAGE_KEYS.deviceName);
  if (existing) return existing;
  const platform = navigator.userAgent.includes('Android') ? 'Android' : 'Desktop';
  const name = `${platform} ${randomUuid().slice(0, 4)}`;
  await set(STORAGE_KEYS.deviceName, name);
  return name;
}

export async function setDeviceName(name: string): Promise<void> {
  await set(STORAGE_KEYS.deviceName, name);
}
