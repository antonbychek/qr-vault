import { useEffect, useState } from 'react';
import { useI18n } from './i18n';
import { LockScreen } from './ui/LockScreen';
import { VaultScreen } from './ui/VaultScreen';
import { useVault } from './ui/useVault';

export default function App() {
  const api = useVault();
  const { t } = useI18n();
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (api.status !== 'unlocked' || !api.state) return;
    const configured = api.state.settings.autolock?.value;
    const minutes = typeof configured === 'number' ? configured : 5;
    const timeout = minutes * 60_000;
    let lastActivity = Date.now();
    let hiddenAt: number | null = null;

    const touch = (): void => {
      lastActivity = Date.now();
    };
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
    events.forEach((event) => window.addEventListener(event, touch, { passive: true }));

    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity > timeout) api.lock();
    }, 1_000);

    const onVisibility = (): void => {
      if (document.hidden) {
        hiddenAt = Date.now();
      } else {
        if (hiddenAt && Date.now() - hiddenAt > 30_000) api.lock();
        hiddenAt = null;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      events.forEach((event) => window.removeEventListener(event, touch));
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [api.status, api.state, api.lock]);

  if (api.status === 'loading') {
    return (
      <main className="shell">
        <div className="splash">{t('Загрузка…')}</div>
      </main>
    );
  }

  const isTauriRuntime =
    typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  return (
    <>
      {import.meta.env.DEV && !isTauriRuntime && (
        <div className="dev-banner">
          {t(
            'Режим разработки Vite (`localhost:5173`). Это отдельное хранилище: данные не появятся в приложении на `localhost:47814` / `https://<IP>:47813`. Для реального использования запускайте `start.cmd`.',
          )}
        </div>
      )}
      {api.status === 'unlocked' && api.state ? (
        <VaultScreen api={api} onToast={setToast} />
      ) : (
        <LockScreen
          mode={api.status === 'setup' ? 'setup' : api.status === 'recovery' ? 'recovery' : 'locked'}
          startupError={api.error}
          onCreate={api.create}
          onUnlock={api.unlock}
          onImport={(file, password) => api.importVault(file, password, 'replace')}
        />
      )}

      {api.error && (
        <div className="toast error" role="alert">
          {api.error}
          <button type="button" className="link" onClick={api.clearError}>
            {t('Закрыть')}
          </button>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
