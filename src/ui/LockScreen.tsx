import { useRef, useState } from 'react';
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
        setError('Пароли не совпадают.');
        return;
      }
      if (password.length < 12) {
        setError('Минимум 12 символов.');
        return;
      }
    } else if (password.length === 0) {
      setError('Введите мастер-пароль.');
      return;
    }

    setBusy(true);
    try {
      if (importMode) {
        if (!importFile) throw new Error('Выберите файл vault.');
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
        <div className="brand">
          <span className="brand-mark" aria-hidden>◆</span>
          <div>
            <h1>qr-vault</h1>
            <p className="subtitle">Локальный менеджер паролей</p>
          </div>
        </div>

        {mode === 'setup' && !importMode && (
          <div className="notice">
            <b>Это новый адрес — здесь своё пустое хранилище.</b> Данные хранятся
            отдельно для каждого адреса (origin). Если вы уже наполняли vault через{' '}
            <span className="mono">npm run dev</span> (обычно{' '}
            <span className="mono">http://localhost:5173</span>) или на другом
            устройстве, откройте его там, экспортируйте{' '}
            <span className="mono">vault.qrv</span> и импортируйте здесь. Пароли не
            пропали — они в другом origin.
          </div>
        )}

        {mode === 'recovery' && !importMode && (
          <div className="notice warn">
            {startupError ??
              'Хранилище не найдено, но приложение уже использовалось. Возможно, браузер очистил данные. Восстановите vault из файла — новый пустой vault не создаётся автоматически.'}
          </div>
        )}

        <form onSubmit={submit} className="stack">
          <div className="field">
            <label htmlFor="master-password">Мастер-пароль</label>
            <div className="input-row">
              <input
                id="master-password"
                type={showPassword ? 'text' : 'password'}
                autoFocus
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isSetup ? 'Минимум 12 символов' : 'Введите пароль'}
              />
              <button
                type="button"
                className="icon"
                onClick={() => setShowPassword((value) => !value)}
                title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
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
                <label htmlFor="confirm-password">Повторите пароль</label>
                <div className="input-row">
                  <input
                    id="confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Ещё раз"
                  />
                  <button
                    type="button"
                    className="icon"
                    onClick={() => setShowPassword((value) => !value)}
                    title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                    aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  >
                    {showPassword ? '🙈' : '👁'}
                  </button>
                </div>
              </div>

              <div className="notice">
                Пароль не хранится и не восстанавливается. Если его потерять, данные
                можно будет открыть только из экспортированного файла с тем же паролем.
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
                  Выбрать файл через систему…
                </button>
              )}
              <p className="hint">
                {importFile ? `Выбран: ${importFile.name}` : 'Выберите файл vault.qrv'}
              </p>
            </div>
          )}

          {error && <div className="notice error">{error}</div>}

          <button className="primary" type="submit" disabled={busy}>
            {busy
              ? 'Подождите…'
              : importMode
                ? 'Импортировать vault'
                : isSetup
                  ? 'Создать хранилище'
                  : 'Открыть'}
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
            {importMode ? 'Назад ко входу' : 'Импортировать vault из файла'}
          </button>
          {mode === 'recovery' && (
            <button type="button" className="link" onClick={() => window.location.reload()}>
              Перезагрузить
            </button>
          )}
          {mode === 'recovery' && (
            <button
              type="button"
              className="link danger"
              onClick={() => {
                if (password.length < 12) {
                  setError('Сначала введите новый мастер-пароль (минимум 12 символов).');
                  return;
                }
                if (!confirm('Создать новое пустое хранилище? Старые данные не восстановятся.')) {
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
              Создать новое
            </button>
          )}
        </div>

        <p className="hint origin-hint">
          Адрес: <span className="mono">{window.location.origin}</span>
        </p>
      </section>
    </main>
  );
}
