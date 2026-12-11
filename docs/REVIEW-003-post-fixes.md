# REVIEW-003 — точечное ревью после правок v1.2

**Дата:** 2026-12-11  
**Проверено:** дельта AC v1.2, SPEC v1.2, ADR rev 2, README; статистика и DoD — программно.  
**Объём:** целевые критерии AC-SEC-007, AC-DESK-014, AC-SRV-004, AC-SYNCA-017/019, AC-CRYPTO-003, AC-MERGE-018, `keyMaterial`, CSP, settings vvec, auto-renew, ссылки.

## Вердикт: NO-GO до одной правки

Правки NEW-P0-01 и NEW-P0-02 закрыты корректно. Однако появилось новое **P0-противоречие по `keyMaterial`**: SPEC/ADR требуют, чтобы после применения нового `keyMaterial` старый пароль переставал работать, а AC-AUTH-016 утверждает обратное. Пока это не исправлено, password-change/sync нельзя реализовать однозначно.

## Таблица проверок

| Проверка | Результат | Доказательство / остаток |
|---|---|---|
| NEW-P0-01: AC-SEC-007 только desktop | **PASS** | AC-SEC-007 P0 — только desktop; PWA вынесена в AC-VAULT-019 P1; AC-VAULT-019 в DoD отсутствует |
| NEW-P0-02: AC-DESK-014 только Windows 11 | **PASS** | AC-DESK-014 P0 — Windows 11 (а)/(б); Windows 10 — best effort через AC-DESK-012 P1; в DoD AC-DESK-012 нет |
| 285 активных / 181 P0 / 0 дублей | **PASS** | 285 активных, 285 уникальных, P0 181, P1 97, P2 7 |
| DoD = 181 P0, без P1/P2 | **PASS** | 181 P0 = 181 ID; P0 вне DoD — 0; P1/P2 в DoD — 0 |
| `.qrvs` | **PASS** | SPEC §4.7 и AC-SYNCA-017: magic `QRVS`, версия, тот же sync-пакет, проверка magic/версии/`payloadHash` |
| `frameVersion`/`format` | **PASS с P1** | AC-SYNCA-019 содержит `frameVersion`/`format`; AC-SYNCA-014 всё ещё не перечисляет `format`, `frameVersion`, `keyMaterial` в полях пакета |
| Settings per-key vvec | **PASS по смыслу, FAIL по ссылке** | SPEC §4.5.5, ADR D6, AC-MERGE-018 согласованы; AC-MERGE-018 и AC §27 ссылаются на `SPEC §4.5.2` вместо `§4.5.5` (P2) |
| KDF ≤1,5/2,0 vs unlock ≤3/3,5 | **PASS** | SPEC §8, ADR D5, AC-CRYPTO-003, AC-PERF-001/011 согласованы |
| Auto-renew CA-листа | **PASS** | SPEC §4.3, ADR D3, AC-SRV-004: <14 дней или смена IP; CA не меняется |
| `keyMaterial` | **FAIL — новый P0** | SPEC §4.6 и ADR D5: после применения пакета старый пароль не принимается; AC-AUTH-016: «старый пароль продолжает работать локально»; в AC-SYNCA-014 `keyMaterial` отсутствует |
| Firewall | **P1** | SPEC §4.3 и ADR D8 описывают правило; в AC ни одного критерия/проверки firewall |
| Динамический CSP | **P1** | SPEC §6.4 говорит о генерации под конкретный origin; AC-CRYPTO-019 по-прежнему содержит литерал `<LAN-IP>` и «политика одинакова для Tauri и сервера» |
| Ссылки/статусы | **FAIL (P2)** | AC-MERGE-018/AC §27 — `§4.5.2` вместо `§4.5.5`; README line 11 — SPEC v1.1; ADR header — v1.1/REVIEW-001; AC §27 intro — SPEC v1.1/rev2 |
| iOS/`.mobileconfig` в P0 | **PASS** | Обязательных iOS-требований нет; AC не содержит `.mobileconfig`/Certificate Trust; iOS только best effort/негатив |

## Открытые P0

**NEW-P0-03. `keyMaterial` vs AC-AUTH-016.**

- **Где:** SPEC §4.6; ADR D5; AC-AUTH-016 (P0); AC-SYNCA-014 (P0).
- **Проблема:** SPEC/ADR: новая `wrappedDek` передаётся в `keyMaterial`; устройство с устаревшим KEK блокируется до ввода нового пароля; после применения пакета старый пароль больше не принимается. AC-AUTH-016: второе устройство расшифровывает пакет «своим локальным DEK (его старый пароль продолжает работать локально)» — без перехода на новый пароль и без `keyMaterial`. AC-SYNCA-014 не включает `keyMaterial` в поля пакета.
- **Почему P0:** это P0-поведение смены пароля и синхронизации; два документа требуют разного, критерий не проверяет новый ключевой материал.
- **Правка:** переписать AC-AUTH-016 с состояниями «до применения keyMaterial / после применения»; после применения старый пароль не работает, новый работает, данные не теряются; добавить `keyMaterial` и `format`/`frameVersion` в AC-SYNCA-014; синхронизировать AC-AUTH-011.

## Остаточные P1/P2

- **P1:** нет AC-критерия firewall (SPEC/ADR есть, AC — нет).
- **P1:** AC-CRYPTO-019 не отражает динамическую генерацию CSP под `LAN-IP`/Tauri origin.
- **P1:** AC-SYNCA-014 не перечисляет `format`, `frameVersion`, `keyMaterial`; часть закрывается правкой NEW-P0-03.
- **P1:** для AC-SYNCA-007/AC-SYNCB-002 всё ещё не задан референсный набор «100 записей» (размер записи/пакета).
- **P1:** не описаны повторная передача `keyMaterial` до подтверждения и целостность `keyMaterial` (AAD/подпись).
- **P2:** AC-MERGE-018 и AC §27 — неверная ссылка `SPEC §4.5.2` вместо `§4.5.5`.
- **P2:** README line 11 — SPEC v1.1; ADR header — v1.1/REVIEW-001; AC §27 intro — SPEC v1.1/rev2.

## Можно ли начинать код

**Нет, пока не исправлен NEW-P0-03 (`keyMaterial` vs AC-AUTH-016).** После этой правки и прохождения Phase 0 decision gate архитектурных блокеров не остаётся: NEW-P0-01/02 закрыты, статистика и DoD сходятся.
