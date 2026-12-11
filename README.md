# qr-vault

Полностью локальный менеджер паролей: десктоп + PWA на Android. Без интернета,
аккаунтов и облака. Установка на телефон и синхронизация — через QR-код.

## Статус

Работающий MVP 0.1. Полный список — [`docs/STATUS.md`](docs/STATUS.md).

- [x] Продуктовая спецификация v1.2 — [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md)
- [x] Архитектура rev 2 — [`docs/ADR-0001-architecture.md`](docs/ADR-0001-architecture.md)
- [x] Критерии приёмки v1.2 — [`docs/ACCEPTANCE_CRITERIA.md`](docs/ACCEPTANCE_CRITERIA.md)
- [x] Три круга ревью требований — [`docs/REVIEW-001`](docs/REVIEW-001-requirements-and-acceptance.md), [`REVIEW-002`](docs/REVIEW-002-requirements-and-acceptance.md), [`REVIEW-003`](docs/REVIEW-003-post-fixes.md)
- [x] Ревью ядра — [`docs/REVIEW-004-core-code.md`](docs/REVIEW-004-core-code.md)
- [x] Ядро: крипто, canonical JSON, HLC/vvec, merge, лимиты, валидация
- [x] UI: vault, CRUD, поиск, теги, генератор, конфликты, настройки
- [x] IndexedDB, экспорт/импорт `vault.qrv`
- [x] QR-синхронизация (кадры + камера) и файл `.qrvs`
- [x] PWA: manifest, service worker, офлайн
- [x] Локальный HTTPS-сервер, CA, страница установки для Android
- [x] **47 тестов**, typecheck и сборка проходят

## Быстрый старт

Требуется Node.js 20+.

```bash
npm install
npm run build
npm run host
```

Откройте на компьютере: `http://localhost:47814/`.
На Windows можно просто запустить `start.cmd` — он соберёт проект, поднимет
сервер и откроет браузер.

### Портативная сборка без Node

```bash
npm run build
npm run portable
```

Появится папка `portable/` с `node.exe`, приложением, сервером и
`qr-vault.cmd`. Её можно скопировать на другой компьютер (Windows x64) и
запускать без установки Node и без интернета. Размер ~90 МБ из-за встроенного
рантайма; Tauri-сборка — следующий шаг для уменьшения.

## Установка на Android

1. Компьютер и телефон — в одной Wi-Fi сети.
2. На компьютере в приложении нажмите **«📱 На телефон»** — откроется QR,
   адрес установки и отпечаток CA. Можно выбрать другой сетевой адрес, если
   первый не открывается (VPN/виртуальный адаптер).
   Альтернатива: открыть `http://<LAN-IP>:47814/install` вручную.
3. Скачайте `qr-vault-ca.crt` и установите как **CA certificate**
   (Настройки → Безопасность → Шифрование и учётные данные).
4. Сверьте отпечаток CA с консолью компьютера.
5. Откройте `https://<LAN-IP>:47813/`, введите мастер-пароль.
6. Меню Chrome → «Добавить на главный экран».
7. Включите авиарежим и проверьте, что приложение запускается.

## Синхронизация

- **QR**: «Синхронизация» → «Показать QR» на одном устройстве, «Сканировать» на
  другом. Повторите в обратную сторону.
- **Файл**: «Синхронизация» → «Файл» → сохранить/импортировать `.qrvs`.
- Перед применением пакета автоматически создаётся резервная копия.
- Конфликты не теряют данные: обе версии сохраняются, выбор — в разделе
  «Конфликты».

## Команды

```bash
npm run dev      # разработка (Vite)
npm test         # 47 тестов
npm run build    # typecheck + single-file production build
npm run host     # локальный HTTPS/HTTP сервер + PWA
npm run icons    # перегенерировать иконки
```

## Безопасность

- Argon2id → KEK, случайный DEK, XChaCha20-Poly1305.
- Мастер-пароль не хранится; смена пароля переупаковывает DEK.
- Vault на диске и в IndexedDB — только шифротекст.
- Ноль внешних запросов; сеть — только локальный сервер по действию
  пользователя.
- CSP: hash inline-скрипта, `wasm-unsafe-eval`, без `unsafe-eval`.
- CA-ключ хранится в `.host/` (не коммитится), листовой сертификат
  перевыпускается при смене IP.

## Документация

- [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) — продукт
- [`docs/ADR-0001-architecture.md`](docs/ADR-0001-architecture.md) — решения
- [`docs/ACCEPTANCE_CRITERIA.md`](docs/ACCEPTANCE_CRITERIA.md) — 285 критериев
- [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) — план
- [`docs/SPIKE-001.md`](docs/SPIKE-001.md) — проверка на реальном Android
- [`docs/STATUS.md`](docs/STATUS.md) — что сделано и что осталось

## Ограничения

- Десктоп — портативная папка со встроенным Node (~90 МБ), а не компактный
  Tauri `.exe`.
- Режим B (LAN pairing) не реализован — есть QR-кадры и файл.
- Смена пароля не передаётся на другое устройство автоматически.
- iOS — best effort, вне приёмки.
