import { Component, type ReactNode } from 'react';
import { translate } from '../i18n';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <main className="shell">
          <section className="card">
            <h1>qr-vault</h1>
            <p className="subtitle">{translate('Приложение столкнулось с ошибкой')}</p>
            <div className="notice error">{this.state.error.message}</div>
            <p className="hint">
              {translate(
                'Данные в хранилище не удалены. Не очищайте данные сайта — сначала попробуйте перезагрузить приложение.',
              )}
            </p>
            <div className="actions-row">
              <button type="button" className="primary" onClick={() => window.location.reload()}>
                {translate('Перезагрузить')}
              </button>
            </div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
