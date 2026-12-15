import { useEffect, useState } from 'react';
import type { VaultState } from '../core/types';
import { useI18n } from '../i18n';
import { APP_VERSION } from '../version';
import { getVaultPath, isTauriRuntime, pickImportFile } from './tauriFiles';
import { LanguageSwitch } from './LanguageSwitch';
import { loadLegacyIndexedDbVault } from '../storage/idb';
import type { ImportMode } from './useVault';
import { messageForError } from './useVault';

interface SettingsPanelProps {
  state: VaultState;
  deviceName: string;
  onSetSetting(key: string, value: string | number | boolean): void;
  onChangePassword(oldPassword: string, newPassword: string): Promise<void>;
  onExport(): Promise<void>;
  onExportBackup(): Promise<void>;
  onImport(file: File, password: string, mode: ImportMode): Promise<void>;
  onDeleteAll(): Promise<void>;
  onToast(message: string): void;
  onClose(): void;
}

export function SettingsPanel({
  state,
  deviceName,
  onSetSetting,
  onChangePassword,
  onExport,
  onExportBackup,
  onImport,
  onDeleteAll,
  onToast,
  onClose,
}: SettingsPanelProps) {
  const { t } = useI18n();
  const autolock = typeof state.settings.autolock?.value === 'number' ? state.settings.autolock.value : 5;
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [importMode, setImportMode] = useState<ImportMode>('replace');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [vaultPath, setVaultPath] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getVaultPath()
      .then((value) => {
        if (alive) setVaultPath(value);
      })
      .catch(() => {
        if (alive) setVaultPath(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void navigator.storage
      ?.persisted?.()
      .then((value) => {
        if (alive) setPersisted(value);
      })
      .catch(() => {
        if (alive) setPersisted(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(messageForError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>{t('Настройки')}</h2>
          <div className="modal-head-tools">
            <LanguageSwitch />
            <button type="button" className="icon" onClick={onClose} aria-label={t('Закрыть')}>
              ✕
            </button>
          </div>
        </div>

        {error && <div className="notice error">{error}</div>}

        <div className="settings-grid">
          <section className="settings-block">
            <h3>{t('Безопасность')}</h3>
            <label className="field">
              <span>{t('Автоблокировка')}</span>
              <select
                value={autolock}
                onChange={(event) => onSetSetting('autolock', Number(event.target.value))}
              >
                {[1, 5, 15, 30].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {t('{count} мин', { count: minutes })}
                  </option>
                ))}
              </select>
            </label>

            <h4>{t('Смена мастер-пароля')}</h4>
            <div className="stack tight">
              <input
                type="password"
                placeholder={t('Текущий пароль')}
                autoComplete="current-password"
                value={oldPassword}
                onChange={(event) => setOldPassword(event.target.value)}
              />
              <input
                type="password"
                placeholder={t('Новый пароль (мин. 12)')}
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
              <input
                type="password"
                placeholder={t('Повторите новый')}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (newPassword !== confirmPassword) {
                    setError(t('Новые пароли не совпадают.'));
                    return;
                  }
                  void run(async () => {
                    await onChangePassword(oldPassword, newPassword);
                    setOldPassword('');
                    setNewPassword('');
                    setConfirmPassword('');
                    onToast(t('Мастер-пароль изменён. На других устройствах потребуется новый пароль.'));
                  });
                }}
              >
                {t('Изменить пароль')}
              </button>
              <p className="hint">
                {t(
                  'DEK не меняется, поэтому синхронизация продолжится. После применения нового пароля на другом устройстве старый перестанет приниматься.',
                )}
              </p>
            </div>
          </section>

          <section className="settings-block">
            <h3>{t('Данные')}</h3>
            <div className="stack tight">
              <button type="button" className="secondary" onClick={() => void onExport()}>
                {t('Экспортировать vault.qrv')}
              </button>
              <button type="button" className="secondary" onClick={() => void onExportBackup()}>
                {t('Скачать резервную копию')}
              </button>
            </div>
            <p className="hint">
              {t('Постоянное хранилище: {status}', {
                status:
                  persisted === null
                    ? t('проверяем…')
                    : persisted
                      ? t('включено')
                      : t('не гарантировано'),
              })}
            </p>
            {persisted === false && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  void navigator.storage?.persist?.().then((value) => setPersisted(value));
                }}
              >
                {t('Запросить постоянное хранилище')}
              </button>
            )}
            <p className="hint">
              {t(
                'Android может выгрузить PWA при нехватке памяти. Данные в IndexedDB при этом обычно сохраняются, но надёжнее периодически делать экспорт.',
              )}
            </p>

            <h4>{t('Импорт vault.qrv')}</h4>
            <div className="stack tight">
              <input
                type="file"
                accept=".qrv,application/octet-stream"
                onChange={(event) => setImportFile(event.target.files?.[0] ?? null)}
              />
              {isTauriRuntime() && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    void (async () => {
                      try {
                        const file = await pickImportFile();
                        if (file) setImportFile(file);
                      } catch (cause) {
                        setError(messageForError(cause));
                      }
                    })();
                  }}
                >
                  {t('Выбрать файл через систему…')}
                </button>
              )}
              {isTauriRuntime() && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    void (async () => {
                      try {
                        const bytes = await loadLegacyIndexedDbVault();
                        if (!bytes) {
                          onToast(t('Данные старой версии в IndexedDB не найдены.'));
                          return;
                        }
                        setImportFile(
                          new File([bytes as BlobPart], 'legacy-indexeddb.qrv', {
                            type: 'application/octet-stream',
                          }),
                        );
                        onToast(
                          t(
                            'Найдены данные старой версии. Введите старый мастер-пароль и нажмите «Импортировать».',
                          ),
                        );
                      } catch (cause) {
                        setError(messageForError(cause));
                      }
                    })();
                  }}
                >
                  {t('Найти данные старой версии (IndexedDB)')}
                </button>
              )}
              <input
                type="password"
                placeholder={t('Пароль импортируемого vault')}
                value={importPassword}
                onChange={(event) => setImportPassword(event.target.value)}
              />
              <select value={importMode} onChange={(event) => setImportMode(event.target.value as ImportMode)}>
                <option value="replace">{t('Заменить текущее (vault с другого адреса/устройства)')}</option>
                <option value="merge">{t('Слить (только копии одного и того же vault)')}</option>
              </select>
              <button
                type="button"
                className="secondary"
                disabled={busy || !importFile}
                onClick={() =>
                  void run(async () => {
                    if (!importFile) return;
                    await onImport(importFile, importPassword, importMode);
                    setImportFile(null);
                    setImportPassword('');
                    onToast(t('Импорт завершён.'));
                  })
                }
              >
                {t('Импортировать')}
              </button>
              <p className="hint">
                {t(
                  '«Слить» работает только для копий одного и того же vault (одинаковый keyId). Vault, созданный отдельно в другом origin/на другом устройстве, так не сольётся — используйте «Заменить». Перед импортом автоматически создаётся резервная копия.',
                )}
              </p>
            </div>
          </section>

          <section className="settings-block">
            <h3>{t('Устройство')}</h3>
            <dl className="kv">
              <div>
                <dt>{t('Имя')}</dt>
                <dd>{deviceName}</dd>
              </div>
              <div>
                <dt>{t('Устройств')}</dt>
                <dd>{state.devices.length}</dd>
              </div>
              <div>
                <dt>{t('Записей')}</dt>
                <dd>{state.items.filter((item) => item.deletedAt === null).length}</dd>
              </div>
              <div>
                <dt>{t('Конфликтов')}</dt>
                <dd>{state.conflicts.length + Object.keys(state.settingsConflicts).length}</dd>
              </div>
              <div>
                <dt>Vault ID</dt>
                <dd className="mono">{state.vaultId.slice(0, 8)}</dd>
              </div>
              <div>
                <dt>{t('Версия')}</dt>
                <dd>{APP_VERSION}</dd>
              </div>
              <div>
                <dt>{t('Адрес')}</dt>
                <dd className="mono">{window.location.origin}</dd>
              </div>
              {vaultPath && (
                <div>
                  <dt>{t('Файл vault')}</dt>
                  <dd className="mono">{vaultPath}</dd>
                </div>
              )}
            </dl>
            <p className="hint">
              {t(
                'Хранилище привязано к адресу. При смене IP или порта откройте vault в старом адресе, экспортируйте `vault.qrv` и импортируйте в новом.',
              )}
            </p>
          </section>

          <section className="settings-block danger-zone">
            <h3>{t('Опасная зона')}</h3>
            <p className="hint">
              {t(
                'Удаляет зашифрованное хранилище, резервную копию и отметку установки на этом устройстве. Другие устройства не затрагиваются.',
              )}
            </p>
            <button
              type="button"
              className="danger"
              onClick={() => {
                const first = confirm(t('Удалить хранилище на этом устройстве?'));
                if (!first) return;
                const second = confirm(t('Точно? Без экспортированной копии данные не восстановить.'));
                if (!second) return;
                void run(async () => {
                  await onDeleteAll();
                  onClose();
                });
              }}
            >
              {t('Удалить данные на устройстве')}
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
