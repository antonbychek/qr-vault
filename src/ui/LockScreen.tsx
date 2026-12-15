import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { LanguageSwitch } from './LanguageSwitch';
import { passwordStrength } from './password';
import { isTauriRuntime, pickImportFile } from './tauriFiles';
import { messageForError } from './useVault';

interface LockScreenProps {
  mode: 'setup' | 'locked' | 'recovery';
  startupError?: string | null;
  onCreate(password: string): Promise<void>;
  onUnlock(password: string): Promise<void>;
  onImport(file: File, password: string): Promise<void>;
}

export function LockScreen({ mode, startupError, onCreate, onUnlock, onImport }: LockScreenProps) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importMode, setImportMode] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const strength = passwordStrength(password);
  const isSetup = mode === 'setup' && !importMode;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (isSetup) {
      if (password !== confirmPassword) {
        setError(t('Пароли не совпадают.'));
        return;
      }
      if (password.length < 12) {
        setError(t('Минимум 12 символов.'));
        return;
      }
    } else if (password.length === 0) {
      setError(t('Введите мастер-пароль.'));
      return;
    }

    setBusy(true);
    try {
      if (importMode) {
        if (!importFile) throw new Error(t('Выберите файл vault.'));
        await onImport(importFile, password);
      } else if (isSetup) {
        await onCreate(password);
      } else {
        await onUnlock(password);
      }
      setPassword('');
      setConfirmPassword('');
    } catch (cause) {
      setError(messageForError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <section className="card">
        <LanguageSwitch />
        <div className="brand">
          <span className="brand-mark" aria-hidden>◆</span>
          <div>
            <h1>qr-vault</h1>
            <p className="subtitle">{t('Локальный менеджер паролей')}</p>
          </div>
        </div>

        {mode === 'setup' && !importMode && (
          <div className="notice">
            <b>{t('Это новый адрес — здесь своё пустое хранилище.')}</b>{' '}
            {t(
              'Данные хранятся отдельно для каждого адреса (origin). Если вы уже наполняли vault через npm run dev (обычно http://localhost:5173) или на другом устройстве, откройте его там, экспортируйте vault.qrv и импортируйте здесь. Пароли не пропали — они в другом origin.',
            )}
          </div>
        )}

        {mode === 'recovery' && !importMode && (
          <div className="notice warn">
            {startupError ??
              t(
                'Хранилище не найдено, но приложение уже использовалось. Возможно, браузер очистил данные. Восстановите vault из файла — новый пустой vault не создаётся автоматически.',
              )}
          </div>
        )}

        <form onSubmit={submit} className="stack">
          <div className="field">
            <label htmlFor="master-password">{t('Мастер-пароль')}</label>
            <div className="input-row">
              <input
                id="master-password"
                type={showPassword ? 'text' : 'password'}
                autoFocus
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isSetup ? t('Минимум 12 символов') : t('Введите пароль')}
              />
              <button
                type="button"
                className="icon"
                onClick={() => setShowPassword((value) => !value)}
                title={showPassword ? t('Скрыть пароль') : t('Показать пароль')}
                aria-label={showPassword ? t('Скрыть пароль') : t('Показать пароль')}
              >
                {showPassword ? '🙈' : '👁'}
              </button>
            </div>
          </div>

          {isSetup && (
            <>
              <div className="strength" data-score={strength.score}>
                <div className="strength-bar">
                  {[0, 1, 2, 3].map((index) => (
                    <span key={index} className={index < strength.score ? 'on' : ''} />
                  ))}
                </div>
                <div className="strength-label">
                  <b>{strength.label}</b>
                  <span>{strength.hint}</span>
                </div>
              </div>

              <div className="field">
                <label htmlFor="confirm-password">{t('Повторите пароль')}</label>
                <div className="input-row">
                  <input
                    id="confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder={t('Ещё раз')}
                  />
                  <button
                    type="button"
                    className="icon"
                    onClick={() => setShowPassword((value) => !value)}
                    title={showPassword ? t('Скрыть пароль') : t('Показать пароль')}
                    aria-label={showPassword ? t('Скрыть пароль') : t('Показать пароль')}
                  >
                    {showPassword ? '🙈' : '👁'}
                  </button>
                </div>
              </div>

              <div className="notice">
                {t(
                  'Пароль не хранится и не восстанавливается. Если его потерять, данные можно будет открыть только из экспортированного файла с тем же паролем.',
                )}
              </div>
            </>
          )}

          {importMode && (
            <div className="stack tight">
              <input
                ref={fileRef}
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
              <p className="hint">
                {importFile
                  ? t('Выбран: {name}', { name: importFile.name })
                  : t('Выберите файл vault.qrv')}
              </p>
            </div>
          )}

          {error && <div className="notice error">{error}</div>}

          <button className="primary" type="submit" disabled={busy}>
            {busy
              ? t('Подождите…')
              : importMode
                ? t('Импортировать vault')
                : isSetup
                  ? t('Создать хранилище')
                  : t('Открыть')}
          </button>
        </form>

        <div className="actions-row">
          <button
            type="button"
            className="link"
            onClick={() => {
              setImportMode((value) => !value);
              setError(null);
            }}
          >
            {importMode ? t('Назад ко входу') : t('Импортировать vault из файла')}
          </button>
          {mode === 'recovery' && (
            <button type="button" className="link" onClick={() => window.location.reload()}>
              {t('Перезагрузить')}
            </button>
          )}
          {mode === 'recovery' && (
            <button
              type="button"
              className="link danger"
              onClick={() => {
                if (password.length < 12) {
                  setError(t('Сначала введите новый мастер-пароль (минимум 12 символов).'));
                  return;
                }
                if (!confirm(t('Создать новое пустое хранилище? Старые данные не восстановятся.'))) {
                  return;
                }
                setImportMode(false);
                setBusy(true);
                setError(null);
                void onCreate(password)
                  .catch((cause) => setError(messageForError(cause)))
                  .finally(() => setBusy(false));
              }}
            >
              {t('Создать новое')}
            </button>
          )}
        </div>

        <p className="hint origin-hint">
          {t('Адрес: {origin}', { origin: window.location.origin })}
        </p>
      </section>
    </main>
  );
}
