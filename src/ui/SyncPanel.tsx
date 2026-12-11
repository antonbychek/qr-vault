import { useEffect, useRef, useState } from 'react';
import { encodeFrames } from '../sync/frames';
import { createFrameCollector, type FrameCollector } from '../sync/frames';
import { QrScanner } from './QrScanner';
import { QrView } from './QrView';
import { messageForError } from './useVault';

interface SyncPanelProps {
  makePackage(): Promise<{ bytes: Uint8Array; fingerprint: string }>;
  applyPackage(bytes: Uint8Array): Promise<{ conflicts: number }>;
  exportSync(): Promise<void>;
  importSync(file: File): Promise<{ conflicts: number }>;
  onConflicts(): void;
  onClose(): void;
}

type Tab = 'show' | 'scan' | 'file';

export function SyncPanel({
  makePackage,
  applyPackage,
  exportSync,
  importSync,
  onConflicts,
  onClose,
}: SyncPanelProps) {
  const [tab, setTab] = useState<Tab>('show');
  const [frames, setFrames] = useState<string[]>([]);
  const [fingerprint, setFingerprint] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [conflicts, setConflicts] = useState(0);
  const collectorRef = useRef<FrameCollector>(createFrameCollector());
  const appliedRef = useRef(false);

  async function refreshPackage(): Promise<void> {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const pkg = await makePackage();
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
    if (tab === 'show' && frames.length === 0) void refreshPackage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  function startScan(): void {
    collectorRef.current = createFrameCollector();
    appliedRef.current = false;
    setProgress({ done: 0, total: 0 });
    setResult(null);
    setError(null);
    setScanning(true);
  }

  async function handleFrame(text: string): Promise<void> {
    if (appliedRef.current) return;
    const state = collectorRef.current.add(text);
    if (state.status === 'error') {
      setError(state.error ?? 'Ошибка кадра');
      return;
    }
    if (state.status === 'progress') {
      setProgress({ done: state.progress, total: state.total });
      return;
    }
    if (state.status === 'complete' && state.bytes) {
      appliedRef.current = true;
      setScanning(false);
      setBusy(true);
      try {
        const applied = await applyPackage(state.bytes);
        setConflicts(applied.conflicts);
        setResult(
          applied.conflicts > 0
            ? `Изменения применены. Конфликтов: ${applied.conflicts}.`
            : 'Изменения применены. Конфликтов нет.',
        );
      } catch (cause) {
        setError(messageForError(cause));
      } finally {
        setBusy(false);
      }
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>Синхронизация</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </div>

        <div className="tabs">
          <button type="button" className={tab === 'show' ? 'tab active' : 'tab'} onClick={() => setTab('show')}>
            Показать QR
          </button>
          <button type="button" className={tab === 'scan' ? 'tab active' : 'tab'} onClick={() => setTab('scan')}>
            Сканировать
          </button>
          <button type="button" className={tab === 'file' ? 'tab active' : 'tab'} onClick={() => setTab('file')}>
            Файл
          </button>
        </div>

        {error && <div className="notice error">{error}</div>}
        {result && <div className="notice success">{result}</div>}
        {result && conflicts > 0 && (
          <button type="button" className="secondary" onClick={onConflicts}>
            Открыть конфликты ({conflicts})
          </button>
        )}

        {tab === 'show' && (
          <div className="stack">
            {frames.length > 0 ? (
              <>
                <QrView frames={frames} fps={8} />
                <div className="row-between">
                  <span className="hint">Отпечаток: {fingerprint}</span>
                  <button type="button" className="link" onClick={() => void refreshPackage()} disabled={busy}>
                    Обновить пакет
                  </button>
                </div>
                <p className="hint">
                  На другом устройстве откройте «Сканировать» и наведите камеру. После
                  приёма повторите в обратную сторону — изменения с обеих сторон сольются.
                </p>
              </>
            ) : (
              <p className="hint">{busy ? 'Готовим пакет…' : 'Пакет не готов.'}</p>
            )}
          </div>
        )}

        {tab === 'scan' && (
          <div className="stack">
            {!scanning && (
              <button type="button" className="primary" onClick={startScan}>
                Включить камеру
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
                <div className="progress-bar" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                <span>
                  {progress.done} / {progress.total} кадров
                </span>
              </div>
            )}
            <p className="hint">
              Камера работает только по HTTPS или на localhost. Если камера недоступна,
              используйте вкладку «Файл».
            </p>
          </div>
        )}

        {tab === 'file' && (
          <div className="stack">
            <button type="button" className="secondary" onClick={() => void exportSync()}>
              Сохранить пакет .qrvs
            </button>
            <label className="field">
              <span>Импортировать пакет .qrvs</span>
              <input
                type="file"
                accept=".qrvs,application/octet-stream"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setBusy(true);
                  setError(null);
                  void importSync(file)
                    .then((applied) => {
                      setConflicts(applied.conflicts);
                      setResult(
                        applied.conflicts > 0
                          ? `Изменения применены. Конфликтов: ${applied.conflicts}.`
                          : 'Изменения применены. Конфликтов нет.',
                      );
                    })
                    .catch((cause) => setError(messageForError(cause)))
                    .finally(() => setBusy(false));
                }}
              />
            </label>
            <p className="hint">
              Файл содержит зашифрованный пакет. Его можно передать любым способом:
              USB, Bluetooth, мессенджер — без ключа он бесполезен.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
