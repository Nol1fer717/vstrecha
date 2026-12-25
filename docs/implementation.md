---
title: Реализация Countdown to Meeting
aliases:
  - Как реализован сайт встречи
tags:
  - project/countdown-to-meeting
  - documentation/implementation
created: 2026-12-13
updated: 2026-12-13
---

# Реализация

## Структура проекта

```text
Сайт/
├─ countdown/                     # статический сайт, webroot
│  ├─ index.html                  # выбор эскиза (не корень прода)
│  ├─ v1-warm.html                # альтернативный эскиз
│  ├─ v2-midnight.html            # выбранный дизайн, корень прода
│  ├─ v3-boarding.html            # альтернативный эскиз
│  ├─ v4-postcard.html            # альтернативный эскиз
│  ├─ base.css                    # reset, sr-only, reduced motion
│  ├─ vstrecha.css                # визуальная система «Наш планер»
│  ├─ dark-theme.css              # тёмные semantic tokens и компоненты
│  ├─ theme.js                    # ранняя системная тема и ручной переключатель
│  ├─ config.js                   # дата, тексты, подписи
│  ├─ year-results.js             # данные «Итогов года» (Valorant)
│  ├─ countdown.js                # таймер, маршруты, итоги, фото и календарь
│  ├─ plans.js                    # избранное, фильтры и случайный выбор планов
│  ├─ assets/fonts/               # локальные Onest и Unbounded
│  ├─ assets/final.mp4            # видео на финале
│  ├─ iphone-preview.html         # локальное превью, не деплоится
│  ├─ oneplus-preview.html        # локальное превью, не деплоится
│  ├─ phones-final.html           # локальное сравнение, не деплоится
│  └─ README.md                   # краткая инструкция
├─ countdown-api/
│  ├─ meeting_api.py              # API времени нажатия
│  └─ countdown-meeting.service   # systemd unit
└─ docs/                          # эта документация (junction в Obsidian)
```

## Конфиг

`countdown/config.js`:

| Ключ | Назначение |
|---|---|
| `targetISO` | Абсолютный момент встречи |
| `startISO` | Старт полосы «путь» |
| `title` | Верхняя подпись до встречи |
| `subtitle` | Дата/время/город на экране отсчёта |
| `finalDate` | Дата/город на финале, без времени прилёта |
| `note` | Фраза под отсчётом |
| `lockedHint` | Подсказка под заблокированной кнопкой |
| `readyHint` | Подпись после прилёта |
| `readySubhint` | Дополнительная подпись про нажатие |
| `buttonWaiting` | Текст кнопки до нажатия |
| `buttonReady` | Текст кнопки после прилёта |
| `arrivedKicker` | Верхняя подпись финала |
| `arrivedText` | Заголовок финала |
| `arrivedSubtitle` | Подзаголовок финала |
| `arrivedNote` | Строка под финалом |
| `locale`, `timeZone` | Локаль и часовой пояс форматирования |

> [!info] Прод и локальная копия
> В репозитории и на сервере `targetISO` = `2027-01-01T06:00:00+03:00`.
> Старые локальные копии лежат в `archive/` и не используются для деплоя.

## countdown.js

### Время

- `nowDate()` — серверно-синхронизированное «сейчас».
- `syncServerTime()` — `GET /time`, якорь на `performance.now()`.
- `updateProgress(now)` — считает процент пути, но ограничивает его 99%.
- `setProgressPercent(percent)` — обновляет ширину и подпись.
- `setZero()` — ставит нули и 99%.

### Основные состояния

- `unlockMeeting()` — вызывается при `now >= target`:
  - `body.is-ready`
  - нули
  - путь 99%
  - заголовок «Самолёт прилетел»
  - скрывает «До встречи»
  - включает кнопку
  - меняет подписи
- `onMeetingClick()`:
  - берёт `nowDate()`
  - вызывает `saveMeetingTime(clickedAt)`
  - блокирует кнопку
  - `body.is-completing`
  - путь 100%
  - через 950 мс вызывает `showFinal()`
- `showFinal()`:
  - `body.is-here`
  - скрывает `.live`
  - показывает `.final`
  - путь 100%
  - `renderMeetingTime()`
  - фокус на заголовок финала
- `showPlan()` / `hidePlan()`:
  - `body.is-plan`
  - скрывает таймер или финал и показывает план
  - до встречи возвращает таймер, после встречи — финал; из итогов — выбор главы
  - фокус на заголовок текущего экрана
  - `Esc` возвращает назад
- `plans.js`:
  - `countdownPlanFavorites`, `countdownPlanCustom`, `countdownPlanDeleted`, `countdownSpbCustom` и `countdownSpbDeleted` остаются локальным кэшем и источником первой миграции;
  - `GET /api/plans` возвращает общее состояние и `revision`; `PUT /api/plans` принимает `baseRevision` и атомарно сохраняет избранное, custom/deleted для Москвы и Питера в `PLANS_STORE`; конфликт версий возвращает `409`, клиент применяет серверное состояние и просит повторить действие;
  - действия сохраняются на сервер сразу; опрос каждые 4 секунды и возврат во вкладку обновляют второе устройство; при потере связи кэш сохраняется и отправка повторяется при восстановлении соединения;
  - для Питера используются независимые `countdownSpbCustom` и `countdownSpbDeleted`, `[data-spb-item]` и собственные обработчики `addSpbPlan`, `deleteSpbPlan`, `undoSpbDelete`; общий toast хранит callback последнего undo;
  - главная обрабатывает 0/1/2+ активных мест: при нуле скрывает обе строки и показывает «Нет планов? Нужно исправить!», при одном оставляет одну строку;
  - добавление создаёт DOM-строку через `createElement`/`textContent`, отклоняет дубликаты; удаление имеет 6-секундное undo с восстановлением пункта и избранного;
  - фильтры управляют видимостью строк и пустым состоянием;
  - случайный выбор использует `crypto.getRandomValues` с fallback на `Math.random`;
  - сегодняшняя карточка на главной получает подходящий текст из `config.calendar`;
  - блок «В списке желаний» показывает по два из 20 мест и каждые 4 секунды переходит к следующей паре; ротация останавливается при наведении, фокусе, скрытой вкладке, выходе блока за viewport и `prefers-reduced-motion`.
- `showResultsPicker()` / `showResultsChapter()` / `showResultsThanks()` / `showResultsSummary()` / `hideResults()`:
  - `body.has-results`
  - строит слайды из `window.YEAR_RESULTS` (`countdown/year-results.js`) по главам: Valorant и «Общение» (Telegram, Discord)
  - выбор главы показывает свайп-историю только этой главы
  - `goResultsSlide()` / `syncResultsIndexFromScroll()` — навигация стрелками, точками и свайпом
  - `Esc` и «к главам» возвращают на выбор главы, «на финал» / `Esc` на выборе — на финал
  - план открывается с экрана выбора главы и возвращает обратно на него
  - «Сводка года» сначала открывает благодарность (`#results/thanks`), затем `#results/summary`; оба маршрута доступны после просмотра двух глав. `summaryData()` берёт числа и любимых агентов из `year-results.js`; `summaryPalette()` выбирает светлые или тёмные роли по `html[data-theme]`; `drawSummaryCard()` рисует PNG 1080×1920 на Canvas с иллюстрацией `assets/agents-duo.jpg`, `ensureSummaryCard()` загружает три иконки и иллюстрацию и кэширует blob/URL вместе с темой, `shareSummary()` использует Web Share API с файлом и откатывается на скачивание `nashi-itogi-2026.png`; `vstrecha:themechange` перерисовывает открытое превью
  - `theme.js` выполняется в `<head>` до CSS: задаёт `data-theme`, синхронизирует `meta[name="theme-color"]` и переключатель, слушает системную тему до ручного выбора, сохраняет `countdownTheme` и переносит ошибки Storage без сбоя страницы; `dark-theme.css` содержит тёмные semantic tokens и компонентные переопределения
  - Stage-кнопки «Сбросить таймер» и «Вернуть таймер» создаются скриптом только на stage/localhost и отсутствуют в HTML production

### Время нажатия

- `formatMeetingTime(epoch)` — `HH:MM` в `Europe/Moscow`.
- `renderMeetingTime()` — пишет «Встретились в HH:MM» в `[data-meeting-actual]`.
- `loadMeetingTime()` — `GET /api/meeting` при загрузке.
- `saveMeetingTime(fallbackDate)` — `POST /api/meeting`; если API недоступен, оставляет локальное время.

### Инициализация

`init()`:

1. `setStaticText()`
2. биндинг кнопок
3. `syncServerTime()`
4. `loadMeetingTime()`
5. интервал пересинхронизации времени
6. `tick()` и интервал 1 секунда
7. локальный preview-mode по query-параметру

> [!tip] Почему функция называется `init`, а не `start`
> В файле уже есть переменная `start` (дата старта пути). Функция `start()` конфликтовала бы с ней и ломала запуск. Это уже было поймано при отладке.

### Preview-режим

Только для локального открытия (`file:`, `oc-preview:`, `localhost`):

```text
v2-midnight.html?preview=ready
v2-midnight.html?preview=final
v2-midnight.html?preview=results
v2-midnight.html?preview=results-valorant
v2-midnight.html?preview=results-communication
v2-midnight.html?preview=results-thanks
v2-midnight.html?preview=results-summary
v2-midnight.html?preview=plan
```

На проде этот режим не активируется по обычному URL.

## v2-midnight.html

### Структура

- `.ambient` — фоновая точечная фактура и цветные формы.
- `.panel` — разворот планера на молочной странице.
- `.live` — отсчёт, действия и боковые записки.
- `.final` — финал с полароидным кадром.
- `.story-results` — полноэкранная свайп-история «Итогов года».
- `.results-summary` — экран «Сводка года» с предпросмотром PNG и кнопками «Поделиться» / «Скачать PNG».
- `.plan` — интерактивные планы на Москву.

### Классы состояний

| Класс | Что делает |
|---|---|
| `.is-ready` | Прячет «До встречи», увеличивает кнопку/подписи |
| `.is-completing` | Держит кнопку золотой, пока путь добивается до 100% |
| `.is-here` | Показывает финал |
| `.is-plan` | Показывает план, меняет выравнивание страницы |
| `.has-results` | Блокирует прокрутку страницы, пока открыты «Итоги года» |

### Мобильная вёрстка

- `@media (max-width: 720px)`:
  - финал в одну колонку;
  - видео `min(100%, 340px)` по центру;
  - план в одну колонку.
- `@media (max-width: 620px)`:
  - панель почти на весь экран: `min-height: calc(100svh - 54px)`;
  - внешние отступы `44px 10px 10px` — сверху место под чёлку/камеру;
  - `.live` растягивается, кнопка уходит вниз;
  - заголовок `clamp(48px, 13vw, 64px)`;
  - цифры таймера `clamp(36px, 10vw, 48px)`;
  - финальный текст центрируется.

### Финальный экран

- видео 320×240, H.264, без звука, loop;
- первый чёрный кадр удалён;
- поверх видео в кадре есть «Привет»;
- текст и путь центрированы на мобильных;
- фактическое время встречи выводится отдельной строкой.

## API

Файл: `/opt/countdown-api/meeting_api.py`

### Контракт

`GET /api/meeting`:

```json
{"epoch": null}
```

или:

```json
{"epoch": 1798773240.0, "iso": "2027-01-01T03:14:00+00:00"}
```

`POST /api/meeting`:

- до цели: `403 {"error":"too_early","target":...}`
- первый клик после цели: `201` + сохранённый timestamp
- повторный клик: `200` + тот же timestamp

### Хранилище

`/var/lib/countdown/meeting.json`

```json
{"epoch": 1798773240.0, "iso": "2027-01-01T03:14:00+00:00"}
```

- запись атомарная: `.tmp` + `os.replace`;
- `threading.Lock` на чтение/запись;
- первое нажатие побеждает;
- БД нет.

### systemd

`countdown-meeting.service`:

- `User=www-data`;
- слушает `127.0.0.1:8090`;
- `Restart=always`;
- `ProtectSystem=strict`;
- `ReadWritePaths=/var/lib/countdown`.

## nginx

Ключевые location:

```nginx
location = /api/meeting {
    proxy_pass http://127.0.0.1:8090;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    add_header Cache-Control "no-store" always;
}

location = /time {
    default_type application/json;
    add_header Cache-Control "no-store, no-cache, must-revalidate";
    return 200 '{"epoch":$msec}';
}
```

Плюс:

- `index v2-midnight.html;`
- `X-Robots-Tag: noindex, nofollow`;
- `Referrer-Policy: no-referrer`.

## Что менять и где

| Задача | Файл |
|---|---|
| Дата/время встречи | `countdown/config.js` + `TARGET_ISO` в systemd |
| Тексты | `countdown/config.js` |
| Списки плана | `v2-midnight.html`, секция `.plan` |
| Видео | `countdown/assets/final.mp4` |
| Логика | `countdown/countdown.js` |
| API | `countdown-api/meeting_api.py` |
| Деплой | [[deployment|Деплой и эксплуатация]] |

## Ограничения

- HTTPS: Cloudflare перед сайтом; origin — Let's Encrypt на новом VPS. На старом VPN-сервере `443` по-прежнему занят VPN.
- API без авторизации; защита — только проверка времени цели. Для личного сайта приемлемо.
- Локальный `file://` не может вызвать API: время нажатия не сохраняется на сервер.
- Дата цели дублируется в `config.js` и `TARGET_ISO` systemd — менять нужно обе.
- Состав планов задаётся в HTML; отметки, custom/deleted и фильтры используют общее серверное состояние, локальный кэш и миграцию.

## Связанные документы

- [[architecture|Архитектура]]
- [[logic|Логика работы]]
- [[deployment|Деплой и эксплуатация]]
- [[content|Контент и тексты]]
