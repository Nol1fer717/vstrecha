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
│  ├─ plans.js                    # общие планы с сервером, избранное и случайный выбор
│  ├─ polaroid-editor.css         # стили мастерской (классы pe-*) и кнопки «Оформить» в галерее
│  ├─ polaroid-editor.js          # полароидная мастерская, библиотека стикеров, экспорт PNG и сохранение копии
│  ├─ sticker-library.js          # window.STICKER_LIBRARY: 74 уникальных стикера из переписки
│  ├─ assets/stickers/library/    # оригиналы WebP/WebM/TGS и точные превью -preview.webp (lossless)
│  ├─ assets/vendor/              # локальный lottie.min.js + MIT-лицензия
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
- `showResultsChance()` / `showResultsPicker()` / `showResultsChapter()` / `showResultsThanks()` / `showResultsSummary()` / `hideResults()`:
  - `body.has-results`
  - кнопка «Итоги года» на финале вызывает `showResultsChance()` и ведёт на `#results/chance` (`[data-results-chance]`); «К итогам года» (`[data-chance-open-results]`) вызывает `showResultsPicker()` и ведёт на `#results`, «на финал» (`[data-chance-back]`) и `Esc` вызывают `hideResults()` и возвращают на финал
  - строит слайды из `window.YEAR_RESULTS` (`countdown/year-results.js`) по главам: Valorant и «Общение» (Telegram, Discord)
  - выбор главы показывает свайп-историю только этой главы
  - `goResultsSlide()` / `syncResultsIndexFromScroll()` — навигация стрелками, точками и свайпом
  - `Esc` и «к главам» возвращают на выбор главы, «на финал» / `Esc` на выборе — на финал
  - план открывается с экрана выбора главы и возвращает обратно на него
  - «Сводка года» сначала открывает благодарность (`#results/thanks`), затем `#results/summary`; оба маршрута доступны после просмотра двух глав. `summaryData()` берёт числа и любимых агентов из `year-results.js`; `summaryPalette()` выбирает светлые или тёмные роли по `html[data-theme]`; `drawSummaryCard()` рисует PNG 1080×1920 на Canvas в макете «Контрастный постер»: наклонный белый полароид 212×288 (`summaryDrawPolaroid`, центр 834,214, угол 4°) в шапке — внутри первый снимок из `GET /api/photos` (`contain`, `pickSummaryMeetingPhoto`), при пустой/недоступной галерее или ошибке декодирования — `assets/agents-duo.jpg` (`cover`); ниже сливовый блок Valorant с `625` и `56%` и полосой `summaryDrawWld`, сиреневая панель Общения и лаймовая плашка с итоговой фразой и искрами `summarySparkle` (палитра ролей `hero*`/`commAccentLabel`/`closing*` в `summaryPalette()` под light и dark); `ensureSummaryCard()` через `resolveSummaryMeetingPhotoUrl()` определяет URL фото и кэширует blob/URL по ключу `тема|URL фото`, `downloadSummary()` скачивает `nashi-itogi-2026.png` (Web Share API и кнопка «Поделиться» удалены); `vstrecha:themechange` перерисовывает открытое превью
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
v2-midnight.html?preview=results-chance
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
- `.results-chance` — экран-карточка с вероятностью нашего общения перед выбором глав (`#results/chance`).
- `.results-summary` — экран «Сводка года» с предпросмотром PNG и единственной кнопкой «Скачать PNG».
- `.plan` — интерактивные планы на Москву.
- `[data-pe-overlay]` (`.pe-overlay`, без класса `.overlay`) — полароидная мастерская; управляется только `polaroid-editor.js`, поэтому `countdown.js` не закрывает её вместе с нижележащими листами.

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

## Полароидная мастерская

- Модули: `countdown/polaroid-editor.js` (IIFE, ES5-стиль проекта) и `countdown/polaroid-editor.css` (`pe-*` + `.gallery-card__edit`). Подключаются в `v2-midnight.html` после `sticker-library.js` и `countdown.js`.
- Точки входа:
  - `countdown.js` по кнопке `[data-pe-open-booth]` проверяет `photoDataUrl`: если кадра нет, пишет подсказку в `[data-photo-hint]`; если есть — диспатчит `CustomEvent("vstrecha:polaroid-open", { detail: { src, caption, note } })` на `document`.
  - В `loadGallery()` на каждую карточку внутрь `.gallery-card__media` добавляется кнопка `.gallery-card__edit` (`data-pe-open="<photo.url>"`, текст «Оформить»), открывающая мастерскую с `photo.url`.
- События между модулями:
  - `vstrecha:polaroid-open` (`detail.src`, `detail.caption`, `detail.note`) открывает редактор и сбрасывает состояние к дефолтному шаблону «Стикеры» с двумя топовыми WebP-стикерами.
  - `vstrecha:photos-changed` после успешного сохранения копии заставляет `countdown.js` перезагрузить открытую галерею (`loadGallery()`) и обновить время в открытой фотобудке.
- Библиотека `window.STICKER_LIBRARY` (`sticker-library.js`): `{ total, messages, items: [{ id, src, preview, type, count, yura, karina }] }`, где `type` — `image` (WebP), `video` (WebM) или `lottie` (TGS). `src`/`preview` относительные (`assets/...`), внутри редактора приводятся к абсолютным через `new URL(rel, location.href)`.
- Рендер стикеров инкрементальный (`domMap` по `uid`): перетаскивание меняет только `left/top` существующего узла, поэтому видео и Lottie не перезапускаются и не теряют кадр. При удалении узла или закрытии редактора анимации Lottie вызывают `destroy()`, видео останавливаются.
- Lottie: `assets/vendor/lottie.min.js` подгружается `<script>` один раз при первом TGS. `.tgs` скачивается через `fetch`, распаковывается `DecompressionStream("gzip")` и парсится в `animationData` (кэш по URL). Если Lottie или распаковка недоступны, внутри стикера показывается `preview`.
- Видео: `<video autoplay loop muted playsinline poster="<preview>">`; на устройствах без декодирования webm виден `poster`, а экспорт берёт превью.
- Подпись: по умолчанию `workshopCaptionText()` в `countdown.js` даёт «Встретились в HH:MM» (время `/api/meeting`, либо `first_shot`, либо дата встречи — никогда «Встретимся»). В состоянии редактора хранятся `captionX`, `captionY`, `captionScale` (0.6–2, шаг 0.1), `captionRotation`; выбор хранится в `selectedKind` (`sticker` / `caption` / null). Поворот работает парой кнопок `[data-pe-rotate-left]` (`-15°`) и `[data-pe-rotate-right]` (`+15°`) для стикера или подписи в зависимости от выбора; `−`/`+` меняют размер стикера или `captionScale`. На подписи работают `pointerdown` (выбор + drag), `dblclick` (фокус в поле основной строки), `Enter`/`Space` (выбор); снятие выделения — клик по фону/фото/пустому слою. В CSS `.pe-caption` позиционируется через `left/top` в % и `transform: translate(-50%, -50%) rotate(...) scale(...)` с фиксированной высотой `9.8cqw`, на canvas те же операции `translate/rotate/scale` вокруг центра группы (`x` локально `-0.43W`, строки на `-0.011H` и `+0.027H`).
- Превью библиотеки (`{id}-preview.webp`) генерируются из самих источников, а не из `*_thumb.jpg` Telegram: в `ChatExport_2026-12-04 (1)/video_files` 37 `.webm` и только 27 `_thumb.jpg` (при повторном экспорте номера перепутаны), для Lottie миниатюры тоже смещены. Кадр WebM снимается через `Blob URL` + `requestVideoFrameCallback` на первом кадре с `mediaTime >= 0.2` (сервер без HTTP Range не даёт seek, а у части WebM битый заголовок duration). Lottie снимается через `lottie.goToAndStop` на первом непустом кадре из долей `[0.3, 0.5, 0.15, 0.65]` с ожиданием двух `requestAnimationFrame`. Кадры сохраняются в без потерь WebP с альфой через PIL (`lossless=True, exact=True`); тест проверяет совпадение каждого превью с рендером источника.
- Экспорт (`renderCanvas`): canvas 1080×1350, заливка `state.paper`, фото в `fx=0.065W, fy=0.065H, fw=0.87W, fh=0.68H` (cover/contain + filter), лента (кроме `clean`) — розовая полоска с центром ровно на верхней кромке фото `y = 0.065H` (и в canvas `ctx.translate(0.5 * EXPORT_W, 0.065 * EXPORT_H)`, и в CSS `.pe-tape { top: 6.5%; }`), размером `0.35W × 0.039H` и наклоном `−3.4°`, поэтому половина ленты лежит на бумаге над снимком и половина держит верх фото, слоем выше фото (`z-index: 4` против `auto` у фото) и ниже стикеров (`.pe-sticker-layer` `z-index: 5`, в canvas стикеры рисуются после ленты), до 4 стикеров только в шаблоне `stickers` (текущий кадр video/canvas Lottie или `preview` при недоступности, с ожиданием `loadeddata` до 1.5 с), подписи с обрезкой `…` по ширине. Для идеального совпадения с DOM в CSS использованы `container-type: inline-size` и `cqw`.
- Скачивание: `canvas.toDataURL("image/png")` через временную ссылку `<a download="polaroid-YYYY-MM-DD.png">`. Сохранение копии: `canvas.toDataURL("image/jpeg", 0.92)` в `POST /api/photos` JSON `{ image, width: 1080, height: 1350, caption }` без `X-Photo-Code`; сервер хранит отдельную запись и файл, оригинал не меняется.
- Закрытие: кнопка `[data-pe-close]`, клик по фону `[data-pe-backdrop]`, `Escape` (слушатель на `window` в capture-фазе со `stopImmediatePropagation`, чтобы нижележащий оверлей не закрывался), а также `hashchange`/`popstate` (при навигации назад/вперёд). Hash самой страницы редактор не меняет.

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
