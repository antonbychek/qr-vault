import * as idb from './idb';
import * as tauri from './tauri';

export const isTauriStorage =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const loadVaultBytes = isTauriStorage ? tauri.loadVaultBytes : idb.loadVaultBytes;
export const saveVaultBytes = isTauriStorage ? tauri.saveVaultBytes : idb.saveVaultBytes;
export const loadBackupBytes = isTauriStorage ? tauri.loadBackupBytes : idb.loadBackupBytes;
export const saveBackupBytes = isTauriStorage ? tauri.saveBackupBytes : idb.saveBackupBytes;
export const clearVault = isTauriStorage ? tauri.clearVault : idb.clearVault;
export const resetVault = isTauriStorage ? tauri.resetVault : idb.resetVault;
export const isInstalled = isTauriStorage ? tauri.isInstalled : idb.isInstalled;
export const markInstalled = isTauriStorage ? tauri.markInstalled : idb.markInstalled;
export const getDeviceId = isTauriStorage ? tauri.getDeviceId : idb.getDeviceId;
export const getDeviceName = isTauriStorage ? tauri.getDeviceName : idb.getDeviceName;
export const setDeviceName = isTauriStorage ? tauri.setDeviceName : idb.setDeviceName;
