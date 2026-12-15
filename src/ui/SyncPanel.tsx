import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { createFrameCollector, encodeFrames, type FrameCollector } from '../sync/frames';
import { QrScanner } from './QrScanner';
import { QrView } from './QrView';
import type { ImportMode } from './useVault';
import { messageForError } from './useVault';

interface SyncPanelProps {
  makePackage(): Promise<{ bytes: Uint8Array; fingerprint: string }>;
  makeVaultPackage(): Promise<{ bytes: Uint8Array; fingerprint: string }>;
  applyPackage(bytes: Uint8Array): Promise<{ conflicts: number }>;
  importVaultBytes(bytes: Uint8Array, password: string, mode: ImportMode): Promise<void>;
  exportSync(): Promise<void>;
  importSync(file: File): Promise<{ conflicts: number }>;
  onConflicts(): void;
  onClose(): void;
}

type Tab = 'show' | 'scan' | 'file';
type Mode = 'sync' | 'vault';

function isVaultFile(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x51 &&
    bytes[1] === 0x52 &&
    bytes[2] === 0x56 &&
    bytes[3] === 0x32
  );
}

export function SyncPanel({
  makePackage,
  makeVaultPackage,
  applyPackage,
  importVaultBytes,
  exportSync,
  importSync,
  onConflicts,
  onClose,
}: SyncPanelProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('show');
  const [mode, setMode] = useState<Mode>('sync');
  const [frames, setFrames] = useState<string[]>([]);
  const [fingerprint, setFingerprint] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [conflicts, setConflicts] = useState(0);
  const [pendingVault, setPendingVault] = useState<Uint8Array | null>(null);
  const [vaultPassword, setVaultPassword] = useState('');
  const collectorRef = useRef<FrameCollector>(createFrameCollector());
  const appliedRef = useRef(false);

  async function refreshPackage(): Promise<void> {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const pkg = mode === 'vault' ? await makeVaultPackage() : await makePackage();
      setFingerprint(pkg.fingerprint);
      setFrames(encodeFrames(pkg.bytes));
    } catch (cause) {
      setError(messageForError(cause));
      setFrames([]);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (tab === 'show') void refreshPackage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, mode]);

  function selectMode(next: Mode): void {
    if (next === mode) return;
    setMode(next);
    setFrames([]);
    setFingerprint('');
    setResult(null);
    setError(null);
  }

  function startScan(): void {
    collectorRef.current = createFrameCollector();
    appliedRef.current = false;
    setProgress({ done: 0, total: 0 });
    setResult(null);
    setError(null);
    setPendingVault(null);
    setVaultPassword('');
    setScanning(true);
  }

  async function handleFrame(text: string): Promise<void> {
    if (appliedRef.current) return;
    const state = collectorRef.current.add(text);
    if (state.status === 'error') {
      setError(state.error ? t(state.error) : t('Ошибка кадра'));
      return;
    }
    if (state.status === 'progress') {
      setProgress({ done: state.progress, total: state.total });
      return;
    }
    if (state.status === 'complete' && state.bytes) {
      appliedRef.current = true;
      setScanning(false);
      setProgress(null);

      if (isVaultFile(state.bytes)) {
        setPendingVault(state.bytes);
        return;
      }

      setBusy(true);
      try {
        const applied = await applyPackage(state.bytes);
        setConflicts(applied.conflicts);
        setResult(
          applied.conflicts > 0
            ? t('Изменения применены. Конфликтов: {count}.', { count: applied.conflicts })
            : t('Изменения применены. Конфликтов нет.'),
        );
      } catch (cause) {
        setError(messageForError(cause));
      } finally {
        setBusy(false);
      }
    }
  }

  async function importPending(): Promise<void> {
    if (!pendingVault) return;
    setBusy(true);
    setError(null);
    try {
      await importVaultBytes(pendingVault, vaultPassword, 'replace');
      setPendingVault(null);
      setVaultPassword('');
      setResult(t('Хранилище перенесено. Теперь синхронизация будет работать.'));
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
          <h2>{t('Синхронизация')}</h2>
          <button type="button" className="icon" onClick={onClose} aria-label={t('Закрыть')}>
            ✕
          </button>
        </div>

        <div className="tabs">
          <button type="button" className={tab === 'show' ? 'tab active' : 'tab'} onClick={() => setTab('show')}>
            {t('Показать QR')}
          </button>
          <button type="button" className={tab === 'scan' ? 'tab active' : 'tab'} onClick={() => setTab('scan')}>
            {t('Сканировать')}
          </button>
          <button type="button" className={tab === 'file' ? 'tab active' : 'tab'} onClick={() => setTab('file')}>
            {t('Файл')}
          </button>
        </div>

        {error && <div className="notice error">{error}</div>}
        {result && <div className="notice success">{result}</div>}
        {result && conflicts > 0 && (
          <button type="button" className="secondary" onClick={onConflicts}>
            {t('Открыть конфликты ({count})', { count: conflicts })}
          </button>
        )}

        {tab === 'show' && (
          <div className="stack">
            <div className="segmented">
              <button
                type="button"
                className={mode === 'sync' ? 'seg active' : 'seg'}
                onClick={() => selectMode('sync')}
              >
                {t('Изменения')}
              </button>
              <button
                type="button"
                className={mode === 'vault' ? 'seg active' : 'seg'}
                onClick={() => selectMode('vault')}
              >
                {t('Хранилище на новое устройство')}
              </button>
            </div>

            {mode === 'vault' && (
              <div className="notice warn">
                {t(
                  'Это полное зашифрованное хранилище, а не пакет изменений. На новом устройстве отсканируйте QR и введите мастер-пароль с этого компьютера. Локальное хранилище на новом устройстве будет заменено.',
                )}
              </div>
            )}

            {frames.length > 0 ? (
              <>
                <QrView frames={frames} fps={2} />
                <div className="row-between">
                  <span className="hint">
                    {mode === 'vault'
                      ? t('Полное хранилище')
                      : t('Отпечаток: {fingerprint}', { fingerprint })}
                  </span>
                  <button type="button" className="link" onClick={() => void refreshPackage()} disabled={busy}>
                    {t('Обновить')}
                  </button>
                </div>
                <p className="hint">
                  {mode === 'vault'
                    ? t(
                        'На телефоне откройте «Сканировать» и наведите камеру. После сбора кадров введите мастер-пароль.',
                      )
                    : t(
                        'На другом устройстве откройте «Сканировать» и наведите камеру. После приёма повторите в обратную сторону — изменения с обеих сторон сольются.',
                      )}
                </p>
              </>
            ) : (
              <p className="hint">{busy ? t('Готовим пакет…') : t('Пакет не готов.')}</p>
            )}
          </div>
        )}

        {tab === 'scan' && (
          <div className="stack">
            {pendingVault ? (
              <div className="stack">
                <div className="notice warn">
                  {t(
                    'Это зашифрованное хранилище с другого устройства. Введите его мастер-пароль. Локальное хранилище на этом устройстве будет заменено.',
                  )}
                </div>
                <label className="field">
                  <span>{t('Мастер-пароль с компьютера')}</span>
                  <input
                    type="password"
                    autoFocus
                    value={vaultPassword}
                    onChange={(event) => setVaultPassword(event.target.value)}
                  />
                </label>
                <div className="actions-row">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || vaultPassword.length === 0}
                    onClick={() => void importPending()}
                  >
                    {busy ? t('Проверяем…') : t('Импортировать хранилище')}
                  </button>
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setPendingVault(null);
                      setVaultPassword('');
                    }}
                  >
                    {t('Отмена')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {!scanning && (
                  <button type="button" className="primary" onClick={startScan}>
                    {t('Включить камеру')}
                  </button>
                )}
                {scanning && (
                  <QrScanner
                    active={scanning}
                    onFrame={(text) => void handleFrame(text)}
                    onStop={() => setScanning(false)}
                  />
                )}
                {progress && progress.total > 0 && (
                  <div className="progress">
                    <div
                      className="progress-bar"
                      style={{ width: `${(progress.done / progress.total) * 100}%` }}
                    />
                    <span>
                      {t('{done} / {total} кадров', {
                        done: progress.done,
                        total: progress.total,
                      })}
                    </span>
                  </div>
                )}
                {(progress?.done ?? 0) > 0 && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      collectorRef.current.reset();
                      appliedRef.current = false;
                      setProgress({ done: 0, total: 0 });
                      setError(null);
                      setResult(null);
                    }}
                  >
                    {t('Сбросить прогресс и начать заново')}
                  </button>
                )}
                <p className="hint">
                  {t(
                    'Если прогресс застрял — нажмите «Сбросить», на компьютере «Сначала», затем снова «Начать показ». Держите телефон так, чтобы QR занимал половину кадра. Камера работает только по HTTPS или на localhost.',
                  )}
                </p>
              </>
            )}
          </div>
        )}

        {tab === 'file' && (
          <div className="stack">
            <button type="button" className="secondary" onClick={() => void exportSync()}>
              {t('Сохранить пакет .qrvs')}
            </button>
            <label className="field">
              <span>{t('Импортировать пакет .qrvs или vault.qrv')}</span>
              <input
                type="file"
                accept=".qrvs,.qrv,application/octet-stream"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setBusy(true);
                  setError(null);
                  void (async () => {
                    try {
                      const bytes = new Uint8Array(await file.arrayBuffer());
                      if (isVaultFile(bytes)) {
                        // A full vault file cannot be merged by key; ask for its
                        // master password and replace the local vault.
                        setPendingVault(bytes);
                        setVaultPassword('');
                        setResult(null);
                        setTab('scan');
                        return;
                      }
                      const applied = await importSync(file);
                      setConflicts(applied.conflicts);
                      setResult(
                        applied.conflicts > 0
                          ? t('Изменения применены. Конфликтов: {count}.', {
                              count: applied.conflicts,
                            })
                          : t('Изменения применены. Конфликтов нет.'),
                      );
                    } catch (cause) {
                      setError(messageForError(cause));
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              />
            </label>
            <p className="hint">
              {t(
                '`.qrvs` — только для устройств с тем же ключом vault. Для переноса хранилища с другого адреса/устройства выберите здесь `vault.qrv` — приложение попросит мастер-пароль и заменит локальное хранилище. Либо «Настройки» → «Импорт vault.qrv».',
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
