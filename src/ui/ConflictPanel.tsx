import type { VaultState } from '../core/types';
import { useI18n } from '../i18n';
import { formatHlcDate } from './format';

interface ConflictPanelProps {
  state: VaultState;
  onResolveConflict(conflictId: string, hash: string): void;
  onResolveSetting(key: string, hash: string): void;
  onClose(): void;
}

export function ConflictPanel({
  state,
  onResolveConflict,
  onResolveSetting,
  onClose,
}: ConflictPanelProps) {
  const { t } = useI18n();
  const itemConflicts = state.conflicts;
  const settingConflicts = Object.values(state.settingsConflicts);
  const total = itemConflicts.length + settingConflicts.length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>{t('Конфликты ({count})', { count: total })}</h2>
          <button type="button" className="icon" onClick={onClose} aria-label={t('Закрыть')}>
            ✕
          </button>
        </div>

        {total === 0 && <p className="hint">{t('Конфликтов нет.')}</p>}

        <div className="stack">
          {itemConflicts.map((conflict) => (
            <div key={conflict.id} className="conflict">
              <div className="conflict-head">
                <b>{t('Запись')}</b>
                <span className="hint">
                  {t('конфликт от {date}', { date: formatHlcDate(conflict.createdAt) })}
                </span>
              </div>
              <div className="conflict-versions">
                {conflict.versions.map((version) => (
                  <div key={version.hash} className="conflict-version">
                    <div>
                      <b>{version.item.title || t('(без названия)')}</b>
                      {version.item.deletedAt && <span className="badge danger">{t('удалена')}</span>}
                      <div className="hint">
                        {t('изменено {date} · {username}', {
                          date: formatHlcDate(version.item.updatedAt),
                          username: version.item.fields.username || t('без логина'),
                        })}
                      </div>
                      {version.item.fields.password && (
                        <div className="mono">
                          {t('пароль: {mask}', { mask: '•'.repeat(10) })}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => onResolveConflict(conflict.id, version.hash)}
                    >
                      {t('Выбрать')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}

          {settingConflicts.map((conflict) => (
            <div key={conflict.key} className="conflict">
              <div className="conflict-head">
                <b>{t('Настройка: {key}', { key: conflict.key })}</b>
                <span className="hint">
                  {t('конфликт от {date}', { date: formatHlcDate(conflict.createdAt) })}
                </span>
              </div>
              <div className="conflict-versions">
                {conflict.versions.map((version) => (
                  <div key={version.hash} className="conflict-version">
                    <div>
                      <span className="mono">{JSON.stringify(version.setting.value)}</span>
                      <div className="hint">{formatHlcDate(version.setting.updatedAt)}</div>
                    </div>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => onResolveSetting(conflict.key, version.hash)}
                    >
                      {t('Выбрать')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <p className="hint">
          {t(
            'Обе версии сохранены. Выберите, какая останется; вторая не будет удалена до разрешения конфликта.',
          )}
        </p>
      </div>
    </div>
  );
}
