export async function copySecret(
  value: string,
  onToast: (message: string) => void,
): Promise<void> {
  if (!value) {
    onToast('Пароль пуст.');
    return;
  }
  try {
    await navigator.clipboard.writeText(value);
    onToast('Пароль скопирован. Буфер очистится через 30 секунд.');

    // На десктопе можно проверить, что в буфере всё ещё наш пароль.
    // В PWA/Android чтение буфера недоступно — не затираем чужое значение.
    const isAndroid = /Android/i.test(navigator.userAgent);
    if (isAndroid) return;

    window.setTimeout(() => {
      void (async () => {
        try {
          const current = await navigator.clipboard.readText();
          if (current === value) await navigator.clipboard.writeText('');
        } catch {
          // Нет разрешения на чтение — оставляем буфер как есть.
        }
      })();
    }, 30_000);
  } catch {
    onToast('Не удалось скопировать: браузер заблокировал доступ к буферу.');
  }
}
