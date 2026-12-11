import { useState } from 'react';
import type { Item, ItemType } from '../core/types';
import { formatHlcDate } from './format';
import {
  DEFAULT_PASSWORD_OPTIONS,
  generatePassword,
  passwordStrength,
  type PasswordOptions,
} from './password';
import type { ItemInput } from '../core/items';

interface ItemEditorProps {
  item: Item | null;
  onSave(input: ItemInput): void;
  onDelete?: () => void;
  onClose(): void;
  onToast(message: string): void;
}

const TYPES: { value: ItemType; label: string }[] = [
  { value: 'login', label: 'Логин' },
  { value: 'note', label: 'Заметка' },
  { value: 'card', label: 'Карта' },
  { value: 'identity', label: 'Личные данные' },
];

export function ItemEditor({ item, onSave, onDelete, onClose, onToast }: ItemEditorProps) {
  const [type, setType] = useState<ItemType>(item?.type ?? 'login');
  const [title, setTitle] = useState(item?.title ?? '');
  const [username, setUsername] = useState(item?.fields.username ?? '');
  const [password, setPassword] = useState(item?.fields.password ?? '');
  const [url, setUrl] = useState(item?.fields.url ?? '');
  const [notes, setNotes] = useState(item?.fields.notes ?? '');
  const [tags, setTags] = useState((item?.tags ?? []).join(', '));
  const [showPassword, setShowPassword] = useState(false);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [options, setOptions] = useState<PasswordOptions>(DEFAULT_PASSWORD_OPTIONS);
  const [error, setError] = useState<string | null>(null);

  const strength = passwordStrength(password);

  function save(): void {
    if (!title.trim()) {
      setError('Название не может быть пустым.');
      return;
    }
    const parsedTags = tags
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean)
      .slice(0, 32);
    const fields: Record<string, string> = {};
    if (username.trim()) fields.username = username;
    if (password) fields.password = password;
    if (url.trim()) fields.url = url;
    if (notes.trim()) fields.notes = notes;

    onSave({ type, title: title.trim(), fields, tags: parsedTags });
    onClose();
  }

  async function copyPassword(): Promise<void> {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      onToast('Пароль скопирован. Буфер очистится через 30 секунд.');
      const isAndroid = /Android/i.test(navigator.userAgent);
      if (!isAndroid) {
        window.setTimeout(() => {
          void (async () => {
            try {
              const current = await navigator.clipboard.readText();
              if (current === password) await navigator.clipboard.writeText('');
            } catch {
              // Нет разрешения на чтение — не затираем чужое значение.
            }
          })();
        }, 30_000);
      }
    } catch {
      onToast('Не удалось скопировать: браузер заблокировал доступ к буферу.');
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>{item ? 'Редактировать запись' : 'Новая запись'}</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </div>

        <div className="stack">
          <label className="field">
            <span>Тип</span>
            <select value={type} onChange={(event) => setType(event.target.value as ItemType)}>
              {TYPES.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Название *</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} autoFocus />
          </label>

          <label className="field">
            <span>Логин</span>
            <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="off" />
          </label>

          <div className="field">
            <span>Пароль</span>
            <div className="input-row">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
              />
              <button type="button" className="icon" onClick={() => setShowPassword((value) => !value)}>
                {showPassword ? '🙈' : '👁'}
              </button>
              <button type="button" className="icon" onClick={() => void copyPassword()} title="Копировать">
                ⧉
              </button>
              <button type="button" className="icon" onClick={() => setGeneratorOpen((value) => !value)} title="Генератор">
                ⚙
              </button>
            </div>
            {password && (
              <div className="strength small" data-score={strength.score}>
                <div className="strength-bar">
                  {[0, 1, 2, 3].map((index) => (
                    <span key={index} className={index < strength.score ? 'on' : ''} />
                  ))}
                </div>
                <span className="hint">{strength.label}</span>
              </div>
            )}
          </div>

          {generatorOpen && (
            <div className="generator">
              <label className="field">
                <span>Длина: {options.length}</span>
                <input
                  type="range"
                  min={8}
                  max={64}
                  value={options.length}
                  onChange={(event) => setOptions({ ...options, length: Number(event.target.value) })}
                />
              </label>
              <div className="checks">
                {(
                  [
                    ['lower', 'a-z'],
                    ['upper', 'A-Z'],
                    ['digits', '0-9'],
                    ['symbols', '!@#'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="check">
                    <input
                      type="checkbox"
                      checked={options[key]}
                      onChange={(event) => setOptions({ ...options, [key]: event.target.checked })}
                    />
                    {label}
                  </label>
                ))}
              </div>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  try {
                    setPassword(generatePassword(options));
                    setShowPassword(true);
                  } catch (cause) {
                    setError(cause instanceof Error ? cause.message : 'Ошибка генератора');
                  }
                }}
              >
                Сгенерировать
              </button>
            </div>
          )}

          <label className="field">
            <span>URL</span>
            <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" />
          </label>

          <label className="field">
            <span>Заметки</span>
            <textarea rows={4} value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>

          <label className="field">
            <span>Теги (через запятую)</span>
            <input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="работа, личное" />
          </label>

          {item && (
            <p className="hint">
              Создано: {formatHlcDate(item.updatedAt)} · изменено устройством {item.lastDevice.slice(0, 8)}
            </p>
          )}

          {error && <div className="notice error">{error}</div>}
        </div>

        <div className="modal-actions">
          {item && onDelete && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                if (confirm('Удалить запись? Её можно будет восстановить из корзины.')) {
                  onDelete();
                  onClose();
                }
              }}
            >
              Удалить
            </button>
          )}
          <div className="spacer" />
          <button type="button" className="secondary" onClick={onClose}>
            Отмена
          </button>
          <button type="button" className="primary" onClick={save}>
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}
