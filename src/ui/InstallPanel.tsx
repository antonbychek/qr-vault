import { useEffect, useMemo, useState } from 'react';
import { QrView } from './QrView';

interface HostInfo {
  name: string;
  version: number;
  ips: string[];
  primaryIp: string;
  httpsPort: number;
  httpPort: number;
  httpsOrigin: string;
  caFingerprint: string;
  caFingerprintShort: string;
}

interface InstallPanelProps {
  onClose(): void;
}

export function InstallPanel({ onClose }: InstallPanelProps) {
  const [info, setInfo] = useState<HostInfo | null>(null);
  const [ip, setIp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/api/info', { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as HostInfo;
        if (cancelled) return;
        setInfo(data);
        setIp(data.primaryIp || data.ips[0] || '');
      } catch {
        if (!cancelled) {
          setError(
            'Локальный сервер не запущен или приложение открыто не через него. ' +
              'Запустите start.cmd (или npm run host) и откройте http://localhost:47814/ — ' +
              'тогда здесь появится QR для телефона.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

        {error && (
          <>
            <div className="notice warn">{error}</div>
            <div className="notice mono">start.cmd
npm run host</div>
          </>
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
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
