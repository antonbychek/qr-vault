import { translate } from '../i18n';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function writeClipboard(value: string): Promise<void> {
  if (isTauriRuntime()) {
    const { writeText } = await import('@tauri-apps/plugin-clipboard-manager');
    await writeText(value);
    return;
  }
  await navigator.clipboard.writeText(value);
}

async function readClipboard(): Promise<string> {
  if (isTauriRuntime()) {
    const { readText } = await import('@tauri-apps/plugin-clipboard-manager');
    return readText();
  }
  return navigator.clipboard.readText();
}

export async function copySecret(
  value: string,
  onToast: (message: string) => void,
): Promise<void> {
  if (!value) {
    onToast(translate('Пароль пуст.'));
    return;
  }
  try {
    await writeClipboard(value);
    onToast(translate('Пароль скопирован. Буфер очистится через 30 секунд.'));

    const isAndroid = /Android/i.test(navigator.userAgent);
    if (isAndroid) return;

    window.setTimeout(() => {
      void (async () => {
        try {
          const current = await readClipboard();
          if (current === value) await writeClipboard('');
        } catch {
          // No read permission: do not overwrite someone else's clipboard.
        }
      })();
    }, 30_000);
  } catch {
    onToast(translate('Не удалось скопировать: браузер заблокировал доступ к буферу.'));
  }
}
