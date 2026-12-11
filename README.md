# qr-vault

Полностью локальный менеджер паролей: portable-десктоп + PWA на телефон.
Без интернета, без аккаунтов, без APK. Установка на телефон и синхронизация —
через QR-код.

## Статус

Проект на этапе проектирования. Код ещё не начат.

- [x] Продуктовая спецификация v1.1 — [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md)
- [x] Архитектурные решения (rev 2) — [`docs/ADR-0001-architecture.md`](docs/ADR-0001-architecture.md)
- [x] Критерии приёмки v1.2 — [`docs/ACCEPTANCE_CRITERIA.md`](docs/ACCEPTANCE_CRITERIA.md)
- [x] Независимое ревью — [`docs/REVIEW-001-requirements-and-acceptance.md`](docs/REVIEW-001-requirements-and-acceptance.md)
- [x] Ревизия критериев до v1.1 (закрытие 16 P0)
- [x] Повторное ревью — [`docs/REVIEW-002-requirements-and-acceptance.md`](docs/REVIEW-002-requirements-and-acceptance.md)
- [x] Правки AC v1.2 по REVIEW-002 (2 P0 + P1)
- [x] Каркас: Vite + React + TypeScript + Vitest, сборка проходит
- [x] Ядро: canonical JSON, HLC, version vector, merge, vault crypto (DEK/KEK)
- [x] 30 тестов: крипто, merge-свойства, канонизация, HLC/vvec
- [ ] Decision gate: Android-спайк (CA → SW → камера → офлайн)
- [ ] UI, storage, PWA, локальный сервер, QR-синк
- [ ] Ревью кода и приёмка

## Запуск

```bash
npm install
npm run dev      # UI-каркас
npm test         # 30 тестов
npm run build    # typecheck + production build
```


## Принятые продуктовые решения

- Обязательные платформы: **Windows 11 x64 + Android 10+ Chrome**. iOS,
  macOS, Linux, Windows 10 — best effort, вне приёмки.
- Origin PWA: фиксированные порты `47813` (HTTPS) / `47814` (HTTP bootstrap),
  смена IP → явная миграция, пустой vault молча не создаётся.
- Камера на десктопе опциональна: fallback в режиме A — LAN или файл `.qrvs`.
- Merge: HLC + version vector, конфликты first-class, синк полным состоянием.
- Ключи: DEK/KEK, смена мастер-пароля не ломает синхронизацию.

## Планируемый стек

- UI: React 18 + TypeScript + Vite + `vite-plugin-singlefile`
- Десктоп: Tauri v2 (portable, без установки)
- Мобилка: PWA (manifest + service worker), установка с десктопа по QR
- Крипто: Argon2id (`hash-wasm`) + XChaCha20-Poly1305 (`@noble/ciphers`)
- Хранилище: зашифрованный `vault.qrv` (десктоп) / IndexedDB (PWA)
- Синхронизация: QR-кадры (офлайн) и локальная сеть по QR-рукопожатию

## Скилы ревью

- `.opencode/skills/code-review` — ревью кода
- `.opencode/skills/crypto-offline-review` — крипто и офлайн-безопасность
- `.opencode/skills/requirements-review` — ревью требований
- `.opencode/skills/acceptance-criteria-review` — ревью критериев приёмки
