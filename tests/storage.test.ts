import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  clearVault,
  getDeviceId,
  isInstalled,
  loadBackupBytes,
  loadVaultBytes,
  markInstalled,
  resetVault,
  saveBackupBytes,
  saveVaultBytes,
} from '../src/storage/idb';

describe('IndexedDB storage', () => {
  it('persists vault, backup, installation marker and device id', async () => {
    const vault = new Uint8Array([1, 2, 3, 4]);
    const backup = new Uint8Array([9, 8, 7]);

    await saveVaultBytes(vault);
    await saveBackupBytes(backup);
    await markInstalled();

    expect(await loadVaultBytes()).toEqual(vault);
    expect(await loadBackupBytes()).toEqual(backup);
    expect(await isInstalled()).toBe(true);

    const first = await getDeviceId();
    const second = await getDeviceId();
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);

    await clearVault();
    expect(await loadVaultBytes()).toBeNull();
    expect(await isInstalled()).toBe(true);

    await resetVault();
    expect(await loadVaultBytes()).toBeNull();
    expect(await loadBackupBytes()).toBeNull();
    expect(await isInstalled()).toBe(false);
  });
});
