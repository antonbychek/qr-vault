import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Language = 'en' | 'ru';

const STORAGE_KEY = 'qv.lang';

/**
 * Keys are the Russian source strings; the English dictionary is the default.
 * Missing English keys fall back to Russian, which a smoke test catches.
 */
export const en: Record<string, string> = {
  // General
  'Загрузка…': 'Loading…',
  'Закрыть': 'Close',
  'Отмена': 'Cancel',
  'Сохранить': 'Save',
  'Удалить': 'Delete',
  'Подождите…': 'Please wait…',
  'Повторить': 'Retry',
  'Назад': 'Back',
  'Показать пароль': 'Show password',
  'Скрыть пароль': 'Hide password',
  'Копировать': 'Copy',
  'Генератор': 'Generator',

  // App / ErrorBoundary
  'Режим разработки Vite (`localhost:5173`). Это отдельное хранилище: данные не появятся в приложении на `localhost:47814` / `https://<IP>:47813`. Для реального использования запускайте `start.cmd`.':
    'Vite dev mode (`localhost:5173`). This is a separate storage: data will not appear in the app at `localhost:47814` / `https://<IP>:47813`. Use `start.cmd` for real use.',
  'Приложение столкнулось с ошибкой': 'The application hit an error',
  'Данные в хранилище не удалены. Не очищайте данные сайта — сначала попробуйте перезагрузить приложение.':
    'Your vault data has not been deleted. Do not clear site data — try reloading the app first.',
  'Перезагрузить': 'Reload',

  // Language
  'Язык': 'Language',
  'Русский': 'Русский',
  'English': 'English',

  // LockScreen
  'Локальный менеджер паролей': 'Local password manager',
  'Мастер-пароль': 'Master password',
  'Минимум 12 символов': 'At least 12 characters',
  'Введите пароль': 'Enter password',
  'Повторите пароль': 'Repeat password',
  'Ещё раз': 'Once more',
  'Пароль не хранится и не восстанавливается. Если его потерять, данные можно будет открыть только из экспортированного файла с тем же паролем.':
    'The password is not stored and cannot be recovered. If you lose it, the only way to open the data is the exported file with the same password.',
  'Это новый адрес — здесь своё пустое хранилище.':
    'This is a new address, so this storage is empty.',
  'Данные хранятся отдельно для каждого адреса (origin). Если вы уже наполняли vault через npm run dev (обычно http://localhost:5173) или на другом устройстве, откройте его там, экспортируйте vault.qrv и импортируйте здесь. Пароли не пропали — они в другом origin.':
    'Data is stored separately for every address (origin). If you already filled a vault via npm run dev (usually http://localhost:5173) or on another device, open it there, export vault.qrv and import it here. Your passwords are not lost — they are in another origin.',
  'Хранилище не найдено, но приложение уже использовалось. Возможно, браузер очистил данные. Восстановите vault из файла — новый пустой vault не создаётся автоматически.':
    'No vault was found, but this app has been used before. The browser may have cleared the data. Restore the vault from a file — a new empty vault is not created automatically.',
  'Создать хранилище': 'Create vault',
  'Открыть': 'Unlock',
  'Импортировать vault': 'Import vault',
  'Импортировать vault из файла': 'Import vault from file',
  'Назад ко входу': 'Back to unlock',
  'Создать новое': 'Create new',
  'Выберите файл vault.qrv': 'Choose a vault.qrv file',
  'Выбран: {name}': 'Selected: {name}',
  'Выбрать файл через систему…': 'Choose file via system dialog…',
  'Пароли не совпадают.': 'Passwords do not match.',
  'Минимум 12 символов.': 'At least 12 characters.',
  'Введите мастер-пароль.': 'Enter the master password.',
  'Выберите файл vault.': 'Choose a vault file.',
  'Сначала введите новый мастер-пароль (минимум 12 символов).':
    'First enter a new master password (at least 12 characters).',
  'Создать новое пустое хранилище? Старые данные не восстановятся.':
    'Create a new empty vault? Old data will not be recoverable.',
  'Адрес: {origin}': 'Address: {origin}',

  // Password strength
  'Пусто': 'Empty',
  'Очень слабый': 'Very weak',
  'Слабый': 'Weak',
  'Средний': 'Medium',
  'Хороший': 'Good',
  'Надёжный': 'Strong',
  'Этот пароль есть в списке частых': 'This password is in the common-password list',
  'Увеличьте длину и разнообразие символов': 'Increase length and character variety',
  'Добавьте длину или спецсимволы': 'Add length or special characters',
  'Минимум 12 символов и 3 класса символов': 'At least 12 characters and 3 character classes',
  'Хорошо, но можно длиннее': 'Good, but it could be longer',
  'Отлично': 'Excellent',
  'Выберите хотя бы один набор символов': 'Select at least one character set',

  // VaultScreen
  'Синхронизация': 'Sync',
  '📱 На телефон': '📱 To phone',
  'Настройки': 'Settings',
  'Заблокировать': 'Lock',
  'Конфликтов: {count}. Данные не потеряны — выберите версии.':
    'Conflicts: {count}. No data was lost — choose the versions.',
  'Поиск по названию, логину, URL, заметкам и тегам':
    'Search by title, login, URL, notes and tags',
  '+ Запись': '+ Entry',
  'Все': 'All',
  'Хранилище пустое.': 'The vault is empty.',
  'Ничего не найдено.': 'Nothing found.',
  'Добавить первую запись': 'Add the first entry',
  'без логина': 'no login',
  'конфликт': 'conflict',
  'Копировать пароль': 'Copy password',
  'Копировать пароль: {title}': 'Copy password: {title}',
  'Записей: {count}': 'Entries: {count}',
  'Устройство: {name}': 'Device: {name}',
  'Корзина ({count})': 'Trash ({count})',
  'Корзина': 'Trash',
  'Корзина пуста.': 'Trash is empty.',
  'удалена': 'deleted',
  'Восстановить': 'Restore',
  'Запись сохранена.': 'Entry saved.',

  // ItemEditor
  'Редактировать запись': 'Edit entry',
  'Новая запись': 'New entry',
  'Логин': 'Login',
  'Заметка': 'Note',
  'Карта': 'Card',
  'Личные данные': 'Identity',
  'Тип': 'Type',
  'Название *': 'Title *',
  'Пароль': 'Password',
  'URL': 'URL',
  'Заметки': 'Notes',
  'Теги (через запятую)': 'Tags (comma separated)',
  'работа, личное': 'work, personal',
  'Название не может быть пустым.': 'Title cannot be empty.',
  'Удалить запись? Её можно будет восстановить из корзины.':
    'Delete the entry? It can be restored from the trash.',
  'Длина: {length}': 'Length: {length}',
  'Сгенерировать': 'Generate',
  'Создано: {date} · изменено устройством {device}':
    'Created: {date} · changed by device {device}',
  'https://': 'https://',

  // Settings
  'Безопасность': 'Security',
  'Автоблокировка': 'Auto-lock',
  '{count} мин': '{count} min',
  'Смена мастер-пароля': 'Change master password',
  'Текущий пароль': 'Current password',
  'Новый пароль (мин. 12)': 'New password (min. 12)',
  'Повторите новый': 'Repeat new password',
  'Изменить пароль': 'Change password',
  'DEK не меняется, поэтому синхронизация продолжится. После применения нового пароля на другом устройстве старый перестанет приниматься.':
    'The DEK does not change, so sync keeps working. After the new password is applied on another device, the old one stops working there.',
  'Данные': 'Data',
  'Экспортировать vault.qrv': 'Export vault.qrv',
  'Скачать резервную копию': 'Download backup',
  'Постоянное хранилище: {status}': 'Persistent storage: {status}',
  'проверяем…': 'checking…',
  'включено': 'enabled',
  'не гарантировано': 'not guaranteed',
  'Запросить постоянное хранилище': 'Request persistent storage',
  'Android может выгрузить PWA при нехватке памяти. Данные в IndexedDB при этом обычно сохраняются, но надёжнее периодически делать экспорт.':
    'Android may unload the PWA when memory is low. IndexedDB data is usually preserved, but periodic export is safer.',
  'Импорт vault.qrv': 'Import vault.qrv',
  'Найти данные старой версии (IndexedDB)': 'Find old-version data (IndexedDB)',
  'Пароль импортируемого vault': 'Password of the vault being imported',
  'Заменить текущее (vault с другого адреса/устройства)':
    'Replace current (vault from another address/device)',
  'Слить (только копии одного и того же vault)':
    'Merge (only copies of the same vault)',
  'Импортировать': 'Import',
  '«Слить» работает только для копий одного и того же vault (одинаковый keyId). Vault, созданный отдельно в другом origin/на другом устройстве, так не сольётся — используйте «Заменить». Перед импортом автоматически создаётся резервная копия.':
    '“Merge” only works for copies of the same vault (same keyId). A vault created separately in another origin/device will not merge — use “Replace”. A backup is created automatically before import.',
  'Устройство': 'Device',
  'Имя': 'Name',
  'Устройств': 'Devices',
  'Записей': 'Entries',
  'Конфликтов': 'Conflicts',
  'Vault ID': 'Vault ID',
  'Версия': 'Version',
  'Адрес': 'Address',
  'Файл vault': 'Vault file',
  'Хранилище привязано к адресу. При смене IP или порта откройте vault в старом адресе, экспортируйте `vault.qrv` и импортируйте в новом.':
    'Storage is bound to the address. If the IP or port changes, open the vault at the old address, export `vault.qrv` and import it at the new one.',
  'Опасная зона': 'Danger zone',
  'Удаляет зашифрованное хранилище, резервную копию и отметку установки на этом устройстве. Другие устройства не затрагиваются.':
    'Deletes the encrypted vault, backup and installation marker on this device. Other devices are not affected.',
  'Удалить данные на устройстве': 'Delete data on this device',
  'Удалить хранилище на этом устройстве?': 'Delete the vault on this device?',
  'Точно? Без экспортированной копии данные не восстановить.':
    'Are you sure? Without an exported copy the data cannot be recovered.',
  'Новые пароли не совпадают.': 'New passwords do not match.',
  'Мастер-пароль изменён. На других устройствах потребуется новый пароль.':
    'Master password changed. Other devices will need the new password.',
  'Импорт завершён.': 'Import completed.',
  'Найдены данные старой версии. Введите старый мастер-пароль и нажмите «Импортировать».':
    'Old-version data found. Enter the old master password and click “Import”.',
  'Данные старой версии в IndexedDB не найдены.': 'No old-version IndexedDB data found.',

  // Sync
  'Показать QR': 'Show QR',
  'Сканировать': 'Scan',
  'Файл': 'File',
  'Изменения': 'Changes',
  'Хранилище на новое устройство': 'Vault to a new device',
  'Это полное зашифрованное хранилище, а не пакет изменений. На новом устройстве отсканируйте QR и введите мастер-пароль с этого компьютера. Локальное хранилище на новом устройстве будет заменено.':
    'This is the full encrypted vault, not a changes package. On the new device, scan the QR and enter the master password from this computer. The local vault on the new device will be replaced.',
  'Полное хранилище': 'Full vault',
  'Отпечаток: {fingerprint}': 'Fingerprint: {fingerprint}',
  'Обновить': 'Refresh',
  'Готовим пакет…': 'Preparing package…',
  'Пакет не готов.': 'Package is not ready.',
  'На телефоне откройте «Сканировать» и наведите камеру. После сбора кадров введите мастер-пароль.':
    'On the phone, open “Scan” and point the camera. After collecting frames, enter the master password.',
  'На другом устройстве откройте «Сканировать» и наведите камеру. После приёма повторите в обратную сторону — изменения с обеих сторон сольются.':
    'On the other device, open “Scan” and point the camera. After receiving, repeat in the opposite direction — changes from both sides will merge.',
  'Это зашифрованное хранилище с другого устройства. Введите его мастер-пароль. Локальное хранилище на этом устройстве будет заменено.':
    'This is an encrypted vault from another device. Enter its master password. The local vault on this device will be replaced.',
  'Мастер-пароль с компьютера': 'Master password from the computer',
  'Импортировать хранилище': 'Import vault',
  'Проверяем…': 'Checking…',
  'Включить камеру': 'Turn on camera',
  '{done} / {total} кадров': '{done} / {total} frames',
  'Сбросить прогресс и начать заново': 'Reset progress and start over',
  'Если прогресс застрял — нажмите «Сбросить», на компьютере «Сначала», затем снова «Начать показ». Держите телефон так, чтобы QR занимал половину кадра. Камера работает только по HTTPS или на localhost.':
    'If progress is stuck, press “Reset”, then “Restart” on the computer, then “Start” again. Hold the phone so the QR fills half the frame. The camera only works over HTTPS or localhost.',
  'Понимает и пакет изменений, и полное хранилище. Камера работает только по HTTPS или на localhost.':
    'Accepts both a changes package and a full vault. The camera only works over HTTPS or localhost.',
  'Сохранить пакет .qrvs': 'Save .qrvs package',
  'Импортировать пакет .qrvs или vault.qrv': 'Import .qrvs package or vault.qrv',
  'Изменения применены. Конфликтов: {count}.': 'Changes applied. Conflicts: {count}.',
  'Изменения применены. Конфликтов нет.': 'Changes applied. No conflicts.',
  'Хранилище перенесено. Теперь синхронизация будет работать.':
    'Vault transferred. Sync will now work.',
  'Открыть конфликты ({count})': 'Open conflicts ({count})',
  '`.qrvs` — только для устройств с тем же ключом vault. Для переноса хранилища с другого адреса/устройства выберите здесь `vault.qrv` — приложение попросит мастер-пароль и заменит локальное хранилище. Либо «Настройки» → «Импорт vault.qrv».':
    '`.qrvs` only works for devices with the same vault key. To transfer a vault from another address/device, choose `vault.qrv` here — the app will ask for the master password and replace the local vault. Or use “Settings” → “Import vault.qrv”.',
  'Ошибка кадра': 'Frame error',
  'битый или чужой кадр': 'corrupt or foreign frame',
  'сканируется другой пакет': 'a different package is being scanned',
  'несовпадение числа кадров': 'frame count mismatch',
  'base64 повреждён': 'corrupt base64',
  'хэш пакета не совпал': 'package hash mismatch',

  // Conflicts
  'Конфликты ({count})': 'Conflicts ({count})',
  'Конфликтов нет.': 'No conflicts.',
  'Запись': 'Entry',
  'конфликт от {date}': 'conflict from {date}',
  'изменено {date} · {username}': 'changed {date} · {username}',
  'пароль: {mask}': 'password: {mask}',
  'Выбрать': 'Choose',
  'Настройка: {key}': 'Setting: {key}',
  'Обе версии сохранены. Выберите, какая останется; вторая не будет удалена до разрешения конфликта.':
    'Both versions are preserved. Choose which one remains; the other is not deleted until the conflict is resolved.',

  // QR
  'Нет данных для QR': 'No data for QR',
  'Кадр {current} / {total}': 'Frame {current} / {total}',
  'на паузе': 'paused',
  'Авто': 'Auto',
  'Ручной режим': 'Manual mode',
  '◀ Назад': '◀ Back',
  'Следующий ▶': 'Next ▶',
  '▶ Начать показ': '▶ Start',
  'Пауза': 'Pause',
  'Продолжить': 'Continue',
  'Сначала': 'Restart',
  'Скорость': 'Speed',
  '{count} кадр/с': '{count} fps',
  'Нажимайте «Следующий», когда телефон сообщит о новом кадре. Самый надёжный режим для большого количества кадров.':
    'Press “Next” when the phone reports a new frame. The most reliable mode for many frames.',
  'Наведите телефон, затем нажмите «Начать показ». Если телефон не успевает — 1 кадр/с или ручной режим.':
    'Point the phone, then press “Start”. If the phone cannot keep up, use 1 fps or manual mode.',
  'Доступ к камере запрещён. Разрешите камеру в настройках браузера.':
    'Camera access denied. Allow camera access in browser settings.',
  'Не удалось открыть камеру.': 'Failed to open camera.',
  'Камера недоступна в этом браузере.': 'Camera is not available in this browser.',
  'Наведите камеру на QR-код': 'Point the camera at the QR code',
  'Остановить': 'Stop',

  // Install panel
  'Установить на телефон': 'Install on phone',
  'Проверяем локальный сервер…': 'Checking the local server…',
  'Проверить ещё раз': 'Check again',
  'Запустить сервер': 'Start server',
  'Сервер запускается автоматически вместе с приложением. Если он был остановлен, нажмите «Запустить сервер».':
    'The server starts automatically with the app. If it was stopped, press “Start server”.',
  'Локальный сервер остановлен. Телефон не сможет подключиться, пока вы не запустите его снова.':
    'The local server is stopped. The phone cannot connect until you start it again.',
  'Адрес компьютера в сети': 'Computer LAN address',
  'Если телефон не открывает ссылку, выберите другой адрес — это может быть VPN или виртуальный адаптер.':
    'If the phone cannot open the link, choose another address — it may be a VPN or virtual adapter.',
  'Компьютер и телефон — в одной Wi-Fi сети. VPN на телефоне лучше отключить.':
    'The computer and phone must be on the same Wi-Fi. Turn off VPN on the phone.',
  'Отсканируйте QR камерой телефона или откройте вручную:':
    'Scan the QR with the phone camera or open manually:',
  'На странице скачайте qr-vault-ca.crt и установите как «Сертификат CA» (Настройки → Безопасность → Шифрование и учётные данные).':
    'On the page, download qr-vault-ca.crt and install it as a “CA certificate” (Settings → Security → Encryption & credentials).',
  'Сверьте отпечаток CA с этим окном:': 'Compare the CA fingerprint with this window:',
  'Вернитесь на страницу установки и нажмите «Открыть qr-vault». Введите мастер-пароль.':
    'Return to the install page and press “Open qr-vault”. Enter the master password.',
  'Меню Chrome → «Добавить на главный экран». После этого приложение работает офлайн.':
    'Chrome menu → “Add to Home screen”. After that the app works offline.',
  'Без установки CA браузер не даст камеру и service worker, поэтому офлайн-режим не заработает. Это одноразовый шаг.':
    'Without installing the CA, the browser will not allow camera and service worker, so offline mode will not work. This is a one-time step.',
  'Остановить локальный сервер': 'Stop local server',
  'Остановить локальный сервер? Телефон потеряет доступ к приложению.':
    'Stop the local server? The phone will lose access to the app.',
  'Остановка сервера доступна только в desktop-приложении.':
    'Stopping the server is only available in the desktop app.',
  'Запуск сервера доступен только в desktop-приложении.':
    'Starting the server is only available in the desktop app.',

  // Errors / clipboard
  'Пароль пуст.': 'Password is empty.',
  'Пароль скопирован. Буфер очистится через 30 секунд.':
    'Password copied. Clipboard will be cleared in 30 seconds.',
  'Не удалось скопировать: браузер заблокировал доступ к буферу.':
    'Copy failed: the browser blocked clipboard access.',
  'Неверный мастер-пароль или файл повреждён.': 'Wrong master password or corrupted file.',
  'Этот файл создан несовместимой версией приложения.':
    'This file was created by an incompatible app version.',
  'Это не файл qr-vault.': 'This is not a qr-vault file.',
  'Хранилище повреждено или имеет неверный формат.':
    'The vault is corrupted or has an invalid format.',
  'Файл хранилища повреждён.': 'The vault file is corrupted.',
  'Неизвестная ошибка': 'Unknown error',
  'Это пакет синхронизации (.qrvs) от другого vault. Пакет .qrvs подходит только для устройств с тем же ключом. Для переноса хранилища используйте «Настройки» → «Импорт vault.qrv» (режим «Заменить текущее») или выберите файл vault.qrv — приложение предложит пароль.':
    'This is a synchronization package (.qrvs) from another vault. .qrvs only works for devices with the same key. To transfer a vault use “Settings” → “Import vault.qrv” (mode “Replace current”) or choose a vault.qrv file — the app will ask for the password.',
  'Это пакет синхронизации .qrvs, а не vault.qrv. .qrvs подходит только для устройств с тем же vault. Для переноса хранилища экспортируйте vault.qrv в старом приложении и импортируйте его здесь.':
    'This is a .qrvs synchronization package, not vault.qrv. .qrvs only works for devices with the same vault. To transfer a vault, export vault.qrv in the old app and import it here.',
  'Мастер-пароль должен быть не короче 12 символов.':
    'Master password must be at least 12 characters.',
  'Новый пароль должен быть не короче 12 символов.':
    'New password must be at least 12 characters.',
  'Хранилище не найдено.': 'Vault not found.',
  'Хранилище заблокировано.': 'Vault is locked.',
  'Хранилище не открылось за 10 секунд. Обычно это значит, что IndexedDB занят другой вкладкой qr-vault. Закройте другие вкладки/окна приложения и нажмите «Перезагрузить». Данные при этом не удаляются.':
    'The vault did not open within 10 seconds. Usually this means IndexedDB is busy in another qr-vault tab. Close other tabs/windows of the app and press “Reload”. Your data is not deleted.',
  'Ошибка генератора': 'Generator error',
  '(без названия)': '(untitled)',
  'QR-код для синхронизации': 'QR code for sync',
  'Запускаем локальный сервер…': 'Starting the local server…',
  'IndexedDB не открылся за 8 секунд. Закройте другие вкладки qr-vault и перезагрузите приложение.':
    'IndexedDB did not open within 8 seconds. Close other qr-vault tabs and reload the app.',
  'IndexedDB заблокирован другой вкладкой qr-vault. Закройте её и повторите.':
    'IndexedDB is blocked by another qr-vault tab. Close it and try again.',
};

function loadLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'ru' || stored === 'en') return stored;
  } catch {
    // ignore
  }
  return 'en';
}

let currentLanguage: Language = typeof window !== 'undefined' ? loadLanguage() : 'en';

export function getLanguage(): Language {
  return currentLanguage;
}

export function translate(key: string, params?: Record<string, string | number>): string {
  const template = currentLanguage === 'en' ? (en[key] ?? key) : key;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params && name in params ? String(params[name]) : match,
  );
}

interface I18nContextValue {
  language: Language;
  setLanguage(language: Language): void;
  t: typeof translate;
}

const I18nContext = createContext<I18nContextValue>({
  language: 'en',
  setLanguage: () => {},
  t: translate,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(loadLanguage);
  currentLanguage = language;

  useEffect(() => {
    currentLanguage = language;
    try {
      localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // ignore
    }
    document.documentElement.lang = language;
  }, [language]);

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      setLanguage: (next) => {
        currentLanguage = next;
        setLanguageState(next);
      },
      t: translate,
    }),
    [language],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
