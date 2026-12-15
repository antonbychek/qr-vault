import { useMemo, useState } from 'react';
import type { Item } from '../core/types';
import { useI18n } from '../i18n';
import { copySecret } from './clipboard';
import { ConflictPanel } from './ConflictPanel';
import { InstallPanel } from './InstallPanel';
import { ItemEditor } from './ItemEditor';
import { SettingsPanel } from './SettingsPanel';
import { SyncPanel } from './SyncPanel';
import type { VaultApi } from './useVault';

interface VaultScreenProps {
  api: VaultApi;
  onToast(message: string): void;
}

function matches(item: Item, query: string): boolean {
  if (!query) return true;
  const haystack = [item.title, item.fields.username ?? '', item.fields.url ?? '', item.fields.notes ?? '', ...item.tags]
    .join(' ')
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
}

export function VaultScreen({ api, onToast }: VaultScreenProps) {
  const { language, t } = useI18n();
  const state = api.state!;
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [editor, setEditor] = useState<Item | 'new' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);

  const active = useMemo(() => state.items.filter((item) => item.deletedAt === null), [state.items]);
  const deleted = useMemo(() => state.items.filter((item) => item.deletedAt !== null), [state.items]);
  const tags = useMemo(
    () => [...new Set(active.flatMap((item) => item.tags))].sort((a, b) => a.localeCompare(b)),
    [active],
  );
  const visible = useMemo(
    () =>
      active
        .filter((item) => matches(item, query) && (!tag || item.tags.includes(tag)))
        .sort((a, b) => a.title.localeCompare(b.title, language)),
    [active, query, tag, language],
  );

  const conflictCount = state.conflicts.length + Object.keys(state.settingsConflicts).length;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand small">
          <span className="brand-mark" aria-hidden>◆</span>
          <span>qr-vault</span>
        </div>
        <div className="topbar-actions">
          <button type="button" className="secondary" onClick={() => setInstallOpen(true)}>
            {t('📱 На телефон')}
          </button>
          <button type="button" className="secondary" onClick={() => setSyncOpen(true)}>
            {t('Синхронизация')}
          </button>
          <button
            type="button"
            className="icon"
            onClick={() => setSettingsOpen(true)}
            aria-label={t('Настройки')}
          >
            ⚙
          </button>
          <button type="button" className="icon" onClick={api.lock} aria-label={t('Заблокировать')}>
            ⏻
          </button>
        </div>
      </header>

      <main className="content">
        {conflictCount > 0 && (
          <button type="button" className="banner warn" onClick={() => setConflictsOpen(true)}>
            {t('Конфликтов: {count}. Данные не потеряны — выберите версии.', { count: conflictCount })}
          </button>
        )}

        <div className="search-row">
          <input
            className="search"
            type="search"
            placeholder={t('Поиск по названию, логину, URL, заметкам и тегам')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="button" className="primary" onClick={() => setEditor('new')}>
            {t('+ Запись')}
          </button>
        </div>

        {tags.length > 0 && (
          <div className="tags">
            <button type="button" className={tag === '' ? 'chip active' : 'chip'} onClick={() => setTag('')}>
              {t('Все')}
            </button>
            {tags.map((entry) => (
              <button
                key={entry}
                type="button"
                className={tag === entry ? 'chip active' : 'chip'}
                onClick={() => setTag(entry)}
              >
                {entry}
              </button>
            ))}
          </div>
        )}

        {visible.length === 0 ? (
          <div className="empty">
            <p>{active.length === 0 ? t('Хранилище пустое.') : t('Ничего не найдено.')}</p>
            <button type="button" className="primary" onClick={() => setEditor('new')}>
              {t('Добавить первую запись')}
            </button>
          </div>
        ) : (
          <ul className="item-list">
            {visible.map((item) => (
              <li key={item.id}>
                <div className="item">
                  <button type="button" className="item-open" onClick={() => setEditor(item)}>
                    <div className="item-main">
                      <div className="item-title">
                        {item.title}
                        {item.conflictId && <span className="badge danger">{t('конфликт')}</span>}
                      </div>
                      <div className="item-sub">
                        {item.fields.username || item.fields.url || t('без логина')}
                      </div>
                      {item.tags.length > 0 && (
                        <div className="item-tags">
                          {item.tags.map((entry) => (
                            <span key={entry} className="tag">
                              {entry}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="item-type">{item.type}</span>
                  </button>
                  {item.fields.password && (
                    <button
                      type="button"
                      className="icon copy"
                      title={t('Копировать пароль')}
                      aria-label={t('Копировать пароль: {title}', { title: item.title })}
                      onClick={() => {
                        const value = item.fields.password;
                        if (value) void copySecret(value, onToast);
                      }}
                    >
                      ⧉
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <footer className="statusbar">
          <span>{t('Записей: {count}', { count: active.length })}</span>
          <span>{t('Устройство: {name}', { name: api.deviceName })}</span>
          <button type="button" className="link" onClick={() => setTrashOpen(true)}>
            {t('Корзина ({count})', { count: deleted.length })}
          </button>
        </footer>
      </main>

      {editor !== null && (
        <ItemEditor
          item={editor === 'new' ? null : editor}
          onClose={() => setEditor(null)}
          onToast={onToast}
          onSave={(input) => {
            if (editor === 'new') api.addItem(input);
            else api.updateItem(editor.id, input);
            onToast(t('Запись сохранена.'));
          }}
          onDelete={editor === 'new' ? undefined : () => api.deleteItem(editor.id)}
        />
      )}

      {settingsOpen && (
        <SettingsPanel
          state={state}
          deviceName={api.deviceName}
          onSetSetting={api.setSetting}
          onChangePassword={async (oldPassword, newPassword) => {
            await api.changePassword(oldPassword, newPassword);
          }}
          onExport={api.exportVault}
          onExportBackup={api.exportBackup}
          onImport={api.importVault}
          onDeleteAll={api.deleteAll}
          onToast={onToast}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {installOpen && <InstallPanel onClose={() => setInstallOpen(false)} />}

      {syncOpen && (
        <SyncPanel
          makePackage={api.makePackage}
          makeVaultPackage={api.makeVaultPackage}
          applyPackage={api.applyPackage}
          importVaultBytes={api.importVaultBytes}
          exportSync={api.exportSync}
          importSync={api.importSync}
          onConflicts={() => {
            setSyncOpen(false);
            setConflictsOpen(true);
          }}
          onClose={() => setSyncOpen(false)}
        />
      )}

      {conflictsOpen && (
        <ConflictPanel
          state={state}
          onResolveConflict={api.resolveConflict}
          onResolveSetting={api.resolveSettingConflict}
          onClose={() => setConflictsOpen(false)}
        />
      )}

      {trashOpen && (
        <div className="modal-backdrop" onClick={() => setTrashOpen(false)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h2>{t('Корзина')}</h2>
              <button
                type="button"
                className="icon"
                onClick={() => setTrashOpen(false)}
                aria-label={t('Закрыть')}
              >
                ✕
              </button>
            </div>
            {deleted.length === 0 ? (
              <p className="hint">{t('Корзина пуста.')}</p>
            ) : (
              <ul className="item-list">
                {deleted.map((item) => (
                  <li key={item.id}>
                    <div className="item static">
                      <div className="item-main">
                        <div className="item-title">{item.title}</div>
                        <div className="item-sub">{t('удалена')}</div>
                      </div>
                      <button type="button" className="secondary" onClick={() => api.restoreItem(item.id)}>
                        {t('Восстановить')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
