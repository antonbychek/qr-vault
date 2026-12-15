import { useEffect, useMemo, useState } from 'react';
import { getHostInfo, isTauriRuntime, startHostServer, stopHostServer, type HostInfo } from './hostInfo';
import { QrView } from './QrView';

interface InstallPanelProps {
  onClose(): void;
}

export function InstallPanel({ onClose }: InstallPanelProps) {
  const [info, setInfo] = useState<HostInfo | null>(null);
  const [ip, setIp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [stopped, setStopped] = useState(false);

  async function refresh(): Promise<void> {
    setLoading(true);
    setError(null);
    setStopped(false);
    try {
      const data = await getHostInfo();
      setInfo(data);
      setIp(data.primaryIp || data.ips[0] || '');
    } catch (cause) {
      setInfo(null);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await getHostInfo();
        if (cancelled) return;
        setInfo(data);
        setIp(data.primaryIp || data.ips[0] || '');
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function startServer(): Promise<void> {
    setLoading(true);
    setError(null);
    setStopped(false);
    try {
      const data = await startHostServer();
      setInfo(data);
      setIp(data.primaryIp || data.ips[0] || '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }

  async function stopServer(): Promise<void> {
    if (!confirm('Остановить локальный сервер? Телефон потеряет доступ к приложению.')) return;
    setLoading(true);
    setError(null);
    try {
      await stopHostServer();
      setInfo(null);
      setStopped(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }

  const installUrl = useMemo(() => {
    if (!info || !ip) return '';
    return `http://${ip}:${info.httpPort}/install`;
  }, [info, ip]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>Установить на телефон</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </div>

        {loading && <p className="hint">Проверяем локальный сервер…</p>}

        {error && !loading && (
          <>
            <div className="notice error">{error}</div>
            <div className="actions-row">
              <button type="button" className="primary" onClick={() => void refresh()}>
                Проверить ещё раз
              </button>
              {isTauriRuntime() && (
                <button type="button" className="secondary" onClick={() => void startServer()}>
                  Запустить сервер
                </button>
              )}
            </div>
            <p className="hint">
              Сервер запускается автоматически вместе с приложением. Если он был
              остановлен, нажмите «Запустить сервер».
            </p>
          </>
        )}

        {stopped && !loading && !error && (
          <div className="notice warn">
            Локальный сервер остановлен. Телефон не сможет подключиться, пока вы не
            запустите его снова.
          </div>
        )}

        {info && !error && (
          <div className="install-grid">
            <div className="install-qr">
              <QrView frames={[installUrl]} />
              {info.ips.length > 1 && (
                <label className="field">
                  <span>Адрес компьютера в сети</span>
                  <select value={ip} onChange={(event) => setIp(event.target.value)}>
                    {info.ips.map((address) => (
                      <option key={address} value={address}>
                        {address}
                      </option>
                    ))}
                  </select>
                  <span className="hint">
                    Если телефон не открывает ссылку, выберите другой адрес — это может
                    быть VPN или виртуальный адаптер.
                  </span>
                </label>
              )}
            </div>

            <div className="install-steps">
              <ol>
                <li>
                  Компьютер и телефон — в одной Wi-Fi сети. VPN на телефоне лучше
                  отключить.
                </li>
                <li>
                  Отсканируйте QR камерой телефона или откройте вручную:
                  <div className="mono selectable">{installUrl}</div>
                </li>
                <li>
                  На странице скачайте <b>qr-vault-ca.crt</b> и установите как
                  «Сертификат CA» (Настройки → Безопасность → Шифрование и учётные
                  данные).
                </li>
                <li>
                  Сверьте отпечаток CA с этим окном:
                  <div className="mono selectable">{info.caFingerprint}</div>
                </li>
                <li>
                  Вернитесь на страницу установки и нажмите «Открыть qr-vault».
                  Введите мастер-пароль.
                </li>
                <li>
                  Меню Chrome → «Добавить на главный экран». После этого приложение
                  работает офлайн.
                </li>
              </ol>

              <div className="notice">
                Без установки CA браузер не даст камеру и service worker, поэтому
                офлайн-режим не заработает. Это одноразовый шаг.
              </div>

              <button type="button" className="link danger" onClick={() => void stopServer()}>
                Остановить локальный сервер
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
