import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addItem,
  deleteItem,
  resolveConflict,
  resolveSettingConflict,
  restoreItem,
  setSetting,
  touchDevice,
  updateItem,
  type ItemInput,
} from '../core/items';
import { mergeVaults } from '../core/merge';
import { formatHlc, nextHlc } from '../core/hlc';
import { createEmptyState } from '../core/state';
import type { VaultState } from '../core/types';
import {
  changePassword,
  createVault,
  lockSession,
  saveVault,
  unlockVaultWithKey,
  VaultError,
  type VaultSession,
} from '../crypto/vault';
import { buildSyncPackage, openSyncPackage, SyncKeyMismatchError } from '../sync/package';
import { toBase64 } from '../crypto/encoding';
import { translate } from '../i18n';
import * as storage from '../storage';

export type AppStatus = 'loading' | 'setup' | 'recovery' | 'locked' | 'unlocked';
export type ImportMode = 'merge' | 'replace';

export interface VaultApi {
  status: AppStatus;
  state: VaultState | null;
  error: string | null;
  deviceId: string;
  deviceName: string;
  clearError(): void;
  create(password: string): Promise<void>;
  unlock(password: string): Promise<void>;
  lock(): void;
  addItem(input: ItemInput): void;
  updateItem(id: string, patch: Partial<ItemInput>): void;
  deleteItem(id: string): void;
  restoreItem(id: string): void;
  resolveConflict(conflictId: string, hash: string): void;
  resolveSettingConflict(key: string, hash: string): void;
  setSetting(key: string, value: string | number | boolean): void;
  changePassword(oldPassword: string, newPassword: string): Promise<void>;
  exportVault(): Promise<void>;
  exportBackup(): Promise<void>;
  importVault(file: File, password: string, mode: ImportMode): Promise<void>;
  makePackage(): Promise<{ bytes: Uint8Array; fingerprint: string }>;
  makeVaultPackage(): Promise<{ bytes: Uint8Array; fingerprint: string }>;
  applyPackage(bytes: Uint8Array): Promise<{ conflicts: number }>;
  importVaultBytes(bytes: Uint8Array, password: string, mode: ImportMode): Promise<void>;
  exportSync(): Promise<void>;
  importSync(file: File): Promise<{ conflicts: number }>;
  deleteAll(): Promise<void>;
}

export function messageForError(error: unknown): string {
  if (error instanceof SyncKeyMismatchError) {
    return translate(
      'Это пакет синхронизации (.qrvs) от другого vault. Пакет .qrvs подходит только для устройств с тем же ключом. Для переноса хранилища используйте «Настройки» → «Импорт vault.qrv» (режим «Заменить текущее») или выберите файл vault.qrv — приложение предложит пароль.',
    );
  }
  if (error instanceof VaultError) {
    switch (error.code) {
      case 'bad_password':
        return translate('Неверный мастер-пароль или файл повреждён.');
      case 'unsupported_version':
        return translate('Этот файл создан несовместимой версией приложения.');
      case 'bad_magic':
        return translate('Это не файл qr-vault.');
      case 'invalid_state':
        return translate('Хранилище повреждено или имеет неверный формат.');
      default:
        return translate('Файл хранилища повреждён.');
    }
  }
  if (error instanceof Error) return error.message;
  return translate('Неизвестная ошибка');
}

export function downloadBytes(bytes: Uint8Array, filename: string, type: string): Promise<void> {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    return (async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('save_export_file', {
        suggestedName: filename,
        data: toBase64(bytes),
      });
    })();
  }

  const blob = new Blob([bytes as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return Promise.resolve();
}

export function useVault(): VaultApi {
  const [status, setStatus] = useState<AppStatus>('loading');
  const [state, setState] = useState<VaultState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const sessionRef = useRef<VaultSession | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    let settled = false;

    const watchdog = window.setTimeout(() => {
      if (cancelled || settled) return;
      settled = true;
      setError(
        translate(
          'Хранилище не открылось за 10 секунд. Обычно это значит, что IndexedDB занят другой вкладкой qr-vault. Закройте другие вкладки/окна приложения и нажмите «Перезагрузить». Данные при этом не удаляются.',
        ),
      );
      setStatus('recovery');
    }, 10_000);

    void (async () => {
      try {
        const [bytes, installed, id, name] = await Promise.all([
          storage.loadVaultBytes(),
          storage.isInstalled(),
          storage.getDeviceId(),
          storage.getDeviceName(),
        ]);
        if (cancelled || settled) return;
        settled = true;
        window.clearTimeout(watchdog);
        setDeviceId(id);
        setDeviceName(name);
        if (bytes) setStatus('locked');
        else if (installed) setStatus('recovery');
        else setStatus('setup');
      } catch (cause) {
        if (cancelled || settled) return;
        settled = true;
        window.clearTimeout(watchdog);
        setError(messageForError(cause));
        // Never fall through to "create a new vault" when existing data
        // could not be read: that could hide or overwrite the user's data.
        setStatus('recovery');
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(watchdog);
    };
  }, []);

  const persist = useCallback(
    (next: VaultState): void => {
      const session = sessionRef.current;
      if (!session) return;
      try {
        const nextState = touchDevice(next, deviceId, deviceName);
        session.state = nextState;
        const bytes = saveVault(session, nextState);
        setState(nextState);
        saveQueue.current = saveQueue.current
          .then(() => storage.saveVaultBytes(bytes))
          .catch((cause) => setError(messageForError(cause)));
      } catch (cause) {
        setError(messageForError(cause));
      }
    },
    [deviceId, deviceName],
  );

  const create = useCallback(
    async (password: string): Promise<void> => {
      if (password.length < 12) {
        throw new Error(translate('Мастер-пароль должен быть не короче 12 символов.'));
      }
      const initial = touchDevice(createEmptyState(), deviceId, deviceName);
      const bytes = await createVault(password, initial);
      await storage.saveVaultBytes(bytes);
      await storage.markInstalled();
      const session = await unlockVaultWithKey(password, bytes);
      sessionRef.current = session;
      setState(session.state);
      setStatus('unlocked');
      void navigator.storage?.persist?.();
    },
    [deviceId, deviceName],
  );

  const unlock = useCallback(
    async (password: string): Promise<void> => {
      const bytes = await storage.loadVaultBytes();
      if (!bytes) throw new Error(translate('Хранилище не найдено.'));
      const session = await unlockVaultWithKey(password, bytes);
      sessionRef.current = session;
      setState(session.state);
      setStatus('unlocked');
      setError(null);
      void navigator.storage?.persist?.();
    },
    [],
  );

  const lock = useCallback((): void => {
    if (sessionRef.current) lockSession(sessionRef.current);
    sessionRef.current = null;
    setState(null);
    setStatus('locked');
  }, []);

  const add = useCallback(
    (input: ItemInput): void => {
      if (!state) return;
      persist(addItem(state, deviceId, input).state);
    },
    [state, deviceId, persist],
  );

  const update = useCallback(
    (id: string, patch: Partial<ItemInput>): void => {
      if (!state) return;
      try {
        persist(updateItem(state, deviceId, id, patch));
      } catch (cause) {
        setError(messageForError(cause));
      }
    },
    [state, deviceId, persist],
  );

  const remove = useCallback(
    (id: string): void => {
      if (!state) return;
      persist(deleteItem(state, deviceId, id));
    },
    [state, deviceId, persist],
  );

  const restore = useCallback(
    (id: string): void => {
      if (!state) return;
      persist(restoreItem(state, deviceId, id));
    },
    [state, deviceId, persist],
  );

  const resolve = useCallback(
    (conflictId: string, hash: string): void => {
      if (!state) return;
      persist(resolveConflict(state, deviceId, conflictId, hash));
    },
    [state, deviceId, persist],
  );

  const resolveSetting = useCallback(
    (key: string, hash: string): void => {
      if (!state) return;
      persist(resolveSettingConflict(state, deviceId, key, hash));
    },
    [state, deviceId, persist],
  );

  const updateSetting = useCallback(
    (key: string, value: string | number | boolean): void => {
      if (!state) return;
      persist(setSetting(state, deviceId, key, value));
    },
    [state, deviceId, persist],
  );

  const changeMasterPassword = useCallback(
    async (oldPassword: string, newPassword: string): Promise<void> => {
      const session = sessionRef.current;
      if (!session || !state) throw new Error(translate('Хранилище заблокировано.'));
      if (newPassword.length < 12) {
        throw new Error(translate('Новый пароль должен быть не короче 12 символов.'));
      }

      const current = saveVault(session, touchDevice(state, deviceId, deviceName));
      const rotated = await changePassword(current, oldPassword, newPassword);
      const next = await unlockVaultWithKey(newPassword, rotated);
      lockSession(session);
      sessionRef.current = next;
      await storage.saveVaultBytes(rotated);
      setState(next.state);
    },
    [state, deviceId, deviceName],
  );

  const exportVault = useCallback(async (): Promise<void> => {
    const session = sessionRef.current;
    if (!session || !state) return;
    const bytes = saveVault(session, state);
    await downloadBytes(bytes, 'vault.qrv', 'application/octet-stream');
  }, [state]);

  const exportBackup = useCallback(async (): Promise<void> => {
    const bytes = await storage.loadVaultBytes();
    if (!bytes) return;
    await storage.saveBackupBytes(bytes);
    await downloadBytes(bytes, `vault-backup-${Date.now()}.qrv`, 'application/octet-stream');
  }, []);

  const importVaultBytes = useCallback(
    async (bytes: Uint8Array, password: string, mode: ImportMode): Promise<void> => {
      if (bytes.length > 0 && bytes[0] === 0x7b) {
        let isSyncPackage = false;
        try {
          const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { format?: string };
          isSyncPackage = parsed.format === 'qrvs';
        } catch {
          // Not JSON: let the vault parser produce the normal error.
        }
        if (isSyncPackage) {
          throw new Error(
            translate(
              'Это пакет синхронизации .qrvs, а не vault.qrv. .qrvs подходит только для устройств с тем же vault. Для переноса хранилища экспортируйте vault.qrv в старом приложении и импортируйте его здесь.',
            ),
          );
        }
      }

      const incoming = await unlockVaultWithKey(password, bytes);
      const session = sessionRef.current;

      if (mode === 'replace' || !session || !state) {
        if (session) lockSession(session);
        sessionRef.current = incoming;
        await storage.saveVaultBytes(bytes);
        await storage.markInstalled();
        setState(incoming.state);
        setStatus('unlocked');
        return;
      }

      const merged = mergeVaults(touchDevice(state, deviceId, deviceName), incoming.state);
      lockSession(incoming);
      persist(merged);
    },
    [state, deviceId, deviceName, persist],
  );

  const importVault = useCallback(
    async (file: File, password: string, mode: ImportMode): Promise<void> => {
      await importVaultBytes(new Uint8Array(await file.arrayBuffer()), password, mode);
    },
    [importVaultBytes],
  );

  const makePackage = useCallback(async (): Promise<{ bytes: Uint8Array; fingerprint: string }> => {
    const session = sessionRef.current;
    if (!session || !state) throw new Error(translate('Хранилище заблокировано.'));
    const hlc = formatHlc(nextHlc(null, deviceId));
    const current = touchDevice(state, deviceId, deviceName);
    const peer = current.devices
      .filter((device) => device.deviceId !== deviceId)
      .sort((left, right) => Date.parse(right.lastSeen) - Date.parse(left.lastSeen))[0];
    return buildSyncPackage(current, session.dek, deviceId, hlc, {
      peerDeviceId: peer?.deviceId,
    });
  }, [state, deviceId, deviceName]);

  /** The encrypted vault file itself, for onboarding a new device via QR. */
  const makeVaultPackage = useCallback(async (): Promise<{ bytes: Uint8Array; fingerprint: string }> => {
    const session = sessionRef.current;
    if (!session || !state) throw new Error(translate('Хранилище заблокировано.'));
    return { bytes: saveVault(session, state), fingerprint: 'vault' };
  }, [state]);

  const applyPackage = useCallback(
    async (bytes: Uint8Array): Promise<{ conflicts: number }> => {
      const session = sessionRef.current;
      if (!session || !state) throw new Error(translate('Хранилище заблокировано.'));
      const currentBytes = saveVault(session, state);
      await storage.saveBackupBytes(currentBytes);

      const incoming = openSyncPackage(session.dek, bytes, state.keyId);
      const merged = mergeVaults(touchDevice(state, deviceId, deviceName), incoming.state);
      persist(merged);
      return { conflicts: merged.conflicts.length + Object.keys(merged.settingsConflicts).length };
    },
    [state, deviceId, deviceName, persist],
  );

  const exportSync = useCallback(async (): Promise<void> => {
    const pkg = await makePackage();
    await downloadBytes(pkg.bytes, `sync-${pkg.fingerprint}.qrvs`, 'application/octet-stream');
  }, [makePackage]);

  const importSync = useCallback(
    async (file: File): Promise<{ conflicts: number }> => {
      return applyPackage(new Uint8Array(await file.arrayBuffer()));
    },
    [applyPackage],
  );

  const deleteAll = useCallback(async (): Promise<void> => {
    if (sessionRef.current) lockSession(sessionRef.current);
    sessionRef.current = null;
    await storage.resetVault();
    setState(null);
    setStatus('setup');
  }, []);

  return {
    status,
    state,
    error,
    deviceId,
    deviceName,
    clearError: () => setError(null),
    create,
    unlock,
    lock,
    addItem: add,
    updateItem: update,
    deleteItem: remove,
    restoreItem: restore,
    resolveConflict: resolve,
    resolveSettingConflict: resolveSetting,
    setSetting: updateSetting,
    changePassword: changeMasterPassword,
    exportVault,
    exportBackup,
    importVault,
    importVaultBytes,
    makePackage,
    makeVaultPackage,
    applyPackage,
    exportSync,
    importSync,
    deleteAll,
  };
}
