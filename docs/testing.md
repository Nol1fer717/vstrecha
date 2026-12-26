---
title: Тестирование и CI/CD
aliases:
  - Testing vstrecha
tags:
  - project/countdown-to-meeting
  - documentation/testing
created: 2026-12-20
updated: 2026-12-20
---

# Тестирование и CI/CD

## Структура тестов

```text
tests/
  helpers.py              # общие константы и HTTP-хелперы
  conftest.py             # api_factory: временный API на свободном порту
  api/
    test_meeting_api.py   # pytest: /api/meeting и /api/photos
  e2e/
    conftest.py           # live_server: статика + прокси к API; page errors
    test_site.py          # pytest-playwright: UI, календарь, фото-будка, галерея
    test_polaroid.py      # pytest-playwright: мастерская, библиотека стикеров, PNG и копии в галерее
    test_results_new_slides.py # pytest-playwright: слайды позывов в Valorant и «93 дня подряд»
```

- **API-тесты** поднимают настоящий `countdown-api/meeting_api.py` отдельным процессом с временными `MEETING_STORE`, `PLANS_STORE`, `PHOTO_DIR` и `PHOTO_DB`; галерея проверяется без кода.
- **E2E-тесты** поднимают временный API и локальный сервер, который отдаёт `countdown/` и проксирует `/api/*`. `/time` можно подменить через `page.route`, чтобы проверять календарь в нужную дату.
- В E2E используется файловый fallback выбора фото (`input[type=file]`) — он же работает на stage по HTTP. Встроенная камера проверяется вручную на HTTPS.
- `pageerror` в E2E автоматически валит тест.
- Фото-будка: в галерею уходит полный Polaroid 1080×1440 (рамка, фото, подпись, дата). Время на фото берётся из `/api/meeting` — это время нажатия кнопки «Встретились» (МСК), дата — дата встречи. Превью и сохранённый кадр хранятся в `localStorage`, поэтому не пропадают при закрытии фотобудки и перезагрузке вкладки.
- Полароидная мастерская (`tests/e2e/test_polaroid.py`) проверяется на том же `live_server` с настоящим API: читает манифест, запрашивает каждый файл стикера, добавляет настоящие Lottie (TGS) и WebM стикеры, скачивает PNG и проверяет его сигнатуру и размер 1080×1350 по заголовку IHDR, сохраняет JPEG-копию через API без кода и проверяет сохранность исходного снимка. Сохранение копии и проверки размера шрифта не мокаются.
- Навигация: текущий экран хранится в hash (`#final`, `#plan`, `#photo`, `#gallery`, `#calendar`) через `history.pushState`/`replaceState`, поэтому обновление страницы и кнопки «назад/вперёд» возвращают тот же экран. Если на сервере уже записано время встречи (`/api/meeting`), сайт всегда открывается с финального экрана, даже по `/` без хэша; стартовая страница с таймером после встречи не показывается.
- Главная: календарь — широкая карточка «N дней до встречи» между мета-строкой и блоком встречи; N считается по серверному времени в МСК как разница календарных дат до встречи (12 → 11 → 10 → … → 1 → 0), обновляется при смене дня и в заголовке самого календаря. Мини-окошка и заголовок строятся из `config.calendar`. Мини-окошка показывают прогресс: подсвечиваются открытые карточки календаря (из `countdownCalendarOpened`), при открытии/закрытии карточки и после перезагрузки количество закрашенных совпадает с числом открытых. На мобильных (включая iPhone 11 и OnePlus 10 Pro) мини-окошка остаются видны под заголовком, а стрелка карточки — SVG-иконка, отцентрированная в круге. Полоска прогресса — «маршрут»: кольцо старта, пунктир до финиша, ромб финиша и плашка с процентом над текущей точкой. Заблокированная кнопка «Встретились» и подсказка скрыты до наступления цели; при `is-ready` они появляются в активном состоянии.

## Локальный запуск

```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# Linux/macOS:
# source .venv/bin/activate

pip install -r requirements-test.txt
playwright install chromium

pytest tests/api
pytest tests/e2e
```

На Windows можно использовать `py` вместо `python`.

## CI: GitHub Actions

Файл: `.github/workflows/ci.yml`.

- `push` в `stage` и `feature/**` — запускаются тесты; для `stage` после тестов идёт деплой.
- `pull_request` в `stage` и `main` — только тесты.
- `workflow_dispatch` — ручной запуск тестов.
- Джобы:
  - `api-tests` — `py_compile` + `pytest tests/api`;
  - `e2e-tests` — установка Chromium + `pytest tests/e2e`;
  - `deploy-stage` — только для `push` в `stage`, после успешных тестов.

## CD: деплой stage

Stage-сервер: `201.8.90.176`, пользователь `deploy`, SSH-ключ `~/.ssh/vstrecha_stage_deploy`.

На сервере:

- `deploy` имеет права на `/var/www/countdown` и `/opt/countdown-api`;
- sudoers разрешает только `systemctl restart countdown-meeting`, `systemctl reload nginx`, `systemctl daemon-reload`, `nginx -t`;
- `rsync` установлен.

В GitHub:

- Repository secret **`STAGE_SSH_KEY`** — приватный ключ деплоя (содержимое `~/.ssh/vstrecha_stage_deploy`). В репозиторий и документацию ключ не попадает.

Что делает `deploy-stage`:

1. `rsync -az --delete countdown/` → `/var/www/countdown/`;
2. `rsync -az countdown-api/meeting_api.py` → `/opt/countdown-api/meeting_api.py`;
3. `sudo -n systemctl restart countdown-meeting && sudo -n nginx -t && sudo -n systemctl reload nginx`;
4. smoke: `/`, `/time`, `/api/meeting` отвечают, `/api/photos` без кода — `403`.

Галерея работает без кода. Для production-деплоя в GitHub Actions используется секрет `PROD_SSH_PASSWORD`; `PHOTO_CODE` приложению больше не нужен.

## Stage-тест таймера

Только на stage (`201.8.90.176`) и локально внизу панели появляется блок **«Stage-тест»**:

- **«Сбросить таймер»** — ставит флаг в `localStorage`, перезагружает страницу и показывает нули с активной кнопкой «Встретились»; перед этим вызывает `POST /api/stage/reset-meeting`, чтобы очистить тестовую запись встречи.
- **«Вернуть таймер»** — очищает флаг, сбрасывает запись встречи и возвращает обычный отсчёт.

Серверные флаги — только в `/etc/countdown/photo.env` на stage, не в git:

```env
ALLOW_EARLY=1
STAGE_RESET_ENABLED=1
```

На production этих флагов нет: `/api/stage/reset-meeting` отдаёт `404`, а блок Stage-теста скрыт проверкой по hostname.

## Production

Пока production-деплой не автоматизирован: `main` обновляется вручную после проверки на stage. На новом VPS `143.246.41.175` уже настроены nginx (`location ^~ /api/`, `client_max_body_size 8m`), API с галереей и `/etc/countdown/photo.env` без stage-флагов; `/api/stage/reset-meeting` отдаёт `404`, блок Stage-теста скрыт по hostname, `?preview=...` на production игнорируется.

Для автоматизации позже нужно:

- отдельный SSH-ключ для `143.246.41.175` (хранится вне git);
- GitHub Environment `production` с подтверждением;
- те же тесты + деплой на новый VPS.

## Правила для новых фич

1. Обновить `docs/test-cases.md`.
2. Добавить/обновить автотесты в `tests/`.
3. Локально прогнать `pytest tests/api` и `pytest tests/e2e`.
4. PR в `stage`; CI должен быть зелёным.
5. После merge в `stage` проверить деплой и stage-URL.
6. Только потом `stage` → `main`.

## Stage preview

- Календарь (все двери открыты): `http://201.8.90.176/?preview=calendar&calendar=all`
- Фото-будка: `http://201.8.90.176/?preview=photo`
- Финал: `http://201.8.90.176/?preview=final`
- Галерея: `http://201.8.90.176/?preview=gallery`

Галерея, сохранение фото и полароидная мастерская работают без кода: все запросы к `/api/photos` выполняются без `X-Photo-Code`. Для оформления кадра без съёмки в тестах используется файловый input фотобудки, а стикеры подгружаются из `countdown/assets/stickers/library/`.
