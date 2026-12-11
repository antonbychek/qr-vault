import type { VaultState } from '../core/types';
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
  const itemConflicts = state.conflicts;
  const settingConflicts = Object.values(state.settingsConflicts);
  const total = itemConflicts.length + settingConflicts.length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>Конфликты ({total})</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </div>

        {total === 0 && <p className="hint">Конфликтов нет.</p>}

        <div className="stack">
          {itemConflicts.map((conflict) => (
            <div key={conflict.id} className="conflict">
              <div className="conflict-head">
                <b>Запись</b>
                <span className="hint">конфликт от {formatHlcDate(conflict.createdAt)}</span>
              </div>
              <div className="conflict-versions">
                {conflict.versions.map((version) => (
                  <div key={version.hash} className="conflict-version">
                    <div>
                      <b>{version.item.title || '(без названия)'}</b>
                      {version.item.deletedAt && <span className="badge danger">удалена</span>}
                      <div className="hint">
                        изменено {formatHlcDate(version.item.updatedAt)} ·{' '}
                        {version.item.fields.username || 'без логина'}
                      </div>
                      {version.item.fields.password && (
                        <div className="mono">пароль: {'•'.repeat(10)}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => onResolveConflict(conflict.id, version.hash)}
                    >
                      Выбрать
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}

          {settingConflicts.map((conflict) => (
            <div key={conflict.key} className="conflict">
              <div className="conflict-head">
                <b>Настройка: {conflict.key}</b>
                <span className="hint">конфликт от {formatHlcDate(conflict.createdAt)}</span>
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
                      Выбрать
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <p className="hint">
          Обе версии сохранены. Выберите, какая останется; вторая не будет удалена до
          разрешения конфликта.
        </p>
      </div>
    </div>
  );
}
