# Dark Theme Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить одобренную тёмную тему A «Сливовые чернила» с системным определением, ручным переключателем, сохранением выбора и поддержкой всех экранов и PNG-сводки.

**Architecture:** Ранний `theme.js` устанавливает `html[data-theme]` до CSS и управляет выбором через `countdownTheme`. Отдельный `dark-theme.css` переопределяет семантические цветовые роли и отдельные компоненты, а `countdown.js` получает светлую/тёмную палитру Canvas с кэшем, учитывающим тему.

**Tech Stack:** HTML, CSS custom properties, vanilla JavaScript, Canvas 2D, Python pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-dark-theme-design.md`

## Global Constraints

- Сетка, тексты, маршруты, данные и логика планов остаются прежними.
- Цветовые роли: сиреневый — календарь и история, розовый — сегодня, лаймовый — планы.
- Ключ хранения — `countdownTheme`; допустимые сохранённые значения — `light` и `dark`.
- До ручного выбора использовать `prefers-color-scheme`; явный выбор сохранять после reload.
- Основной текст и действия — WCAG AA; функциональный текст не меньше 11px.
- Не добавлять зависимости, свечение, стекло или новые декоративные элементы.
- Не создавать коммиты и не отправлять ветку без отдельной просьбы пользователя; поэтому шаги commit в задачи не включены.

## Review Focus

- Повреждённое значение `countdownTheme` должно безопасно возвращать поведение к системной теме — `test_theme_recovers_from_invalid_saved_value`.
- Недоступный `localStorage` не должен ломать страницу или переключатель — `test_theme_storage_failure_does_not_break_toggle`.
- Смена системной темы после загрузки должна применяться только без ручного выбора — `test_theme_system_changes_stop_after_manual_choice`.
- Смена темы после генерации PNG не должна отдавать старый кэш — `test_summary_regenerates_when_theme_changes`.
- Основные действия и вторичный текст на тёмных цветных поверхностях должны сохранять контраст — `test_dark_theme_contrast_on_core_controls`.

---

### Task 1: Theme Controller And Toggle

**Files:**
- Create: `countdown/theme.js`
- Modify: `countdown/v2-midnight.html`
- Modify: `countdown/vstrecha.css`
- Test: `tests/e2e/test_site.py`

**Interfaces:**
- Consumes: существующие `localStorage`, `matchMedia`, верхняя `.site-header` и SVG-defs.
- Produces: `html[data-theme="light"|"dark"]`, `[data-theme-toggle]`, `[data-theme-icon]`, событие `window` `vstrecha:themechange` с `event.detail.theme`, ключ `countdownTheme`.

- [ ] **Step 1: Написать failing-тесты переключателя**

Добавить `test_theme_follows_system_and_persists_manual_choice`, `test_theme_system_changes_stop_after_manual_choice`, `test_theme_recovers_from_invalid_saved_value`, `test_theme_storage_failure_does_not_break_toggle`.

Основные утверждения: системный dark даёт `html.dataset.theme === "dark"`, `meta[name="theme-color"]` равен `#17131d`, кнопка имеет accessible name «Включить светлую тему»; клик переключает на light и сохраняет `countdownTheme=light`; reload восстанавливает явный выбор; системная смена работает до клика и игнорируется после него; `blue` в storage заменяется валидным выбором; исключения Storage только для этого ключа не вызывают page error.

- [ ] **Step 2: Запустить тесты и увидеть RED**

Run: `py -3 -m pytest -q tests/e2e/test_site.py -k "theme_follows_system or theme_system_changes or theme_recovers or theme_storage_failure"`
Expected: FAIL из-за отсутствующего `[data-theme-toggle]` и `html[data-theme]`.

- [ ] **Step 3: Реализовать ранний контроллер темы**

В `theme.js` определить `readSavedTheme()`, `systemTheme()`, `applyTheme(theme, persist)` и `syncToggle()`. Скрипт выполняется сразу в `<head>` до таблиц стилей; после `DOMContentLoaded` подключает кнопку и подпись. Поддержать `MediaQueryList.addEventListener` и старый `addListener`; ошибки чтения/записи Storage не пробрасывать. `applyTheme` обновляет `data-theme`, meta theme-color (`#17131d`/`#eee6f2`), SVG sun/moon, `aria-label`/`title` и отправляет `vstrecha:themechange`.

В HTML добавить `#icon-sun`, `#icon-moon` и кнопку 44×44 `[data-theme-toggle]` в правую часть header. В CSS задать видимый focus, hit area и мобильное размещение без переполнения; подпись остаётся доступной через aria-label.

- [ ] **Step 4: Запустить тесты и увидеть GREEN**

Run: та же команда Step 2.
Expected: 4 новых теста PASS, существующие тесты навигации PASS.

---

### Task 2: Dark Surface System

**Files:**
- Create: `countdown/dark-theme.css`
- Modify: `countdown/v2-midnight.html`
- Modify: `countdown/vstrecha.css` только если общий компонент требует новой семантической переменной
- Test: `tests/e2e/test_site.py`

**Interfaces:**
- Consumes: `html[data-theme]` и событие переключателя из Task 1.
- Produces: тёмные semantic tokens `--green-ink`, `--pink-ink`, `--action-ink` и готовые тёмные стили всех текущих DOM-компонентов.

- [ ] **Step 1: Написать failing-тесты поверхностей и контраста**

Добавить `test_dark_theme_surfaces_across_application`, `test_dark_theme_contrast_on_core_controls`, `test_dark_theme_mobile_routes_have_no_horizontal_overflow`.

Проверить реальные computed styles: `html/body` `#17131d`, `.panel`/`.sheet` `#241f2b`, `.today-card` и открытая календарная карточка `#432c3b`, сиреневые записки `#342a41`, плановые кнопки и выбранные строки `#343d2b` с текстом `#dcebb8`; primary action использует светлую сирень с тёмным текстом. Пройти главную, `#plan`, `?preview=calendar&calendar=all`, final, thanks, results, summary, photo; проверить формы, empty/error/correct/wrong, focus и gallery/photo dialog. Контраст вычислять из computed foreground/background, порог 4.5:1 для текста и 3:1 для крупного текста/фокуса.

- [ ] **Step 2: Запустить новые тесты и увидеть RED**

Run: `py -3 -m pytest -q tests/e2e/test_site.py -k "dark_theme_surfaces or dark_theme_contrast or dark_theme_mobile_routes"`
Expected: FAIL на светлых computed backgrounds и отсутствующих тёмных action colors.

- [ ] **Step 3: Добавить тёмные semantic tokens**

Подключить `dark-theme.css` после `vstrecha.css`. В `html[data-theme="dark"]` задать `color-scheme: dark` и точные базовые роли из спецификации: ground `#17131d`, paper `#241f2b`, paper-deep `#2b2433`, ink `#f2eaf4`, muted `#c0b1c7`, line `#51445a`, purple-soft `#342a41`, pink-soft `#432c3b`, pink-ink `#efb0c8`, green-soft `#343d2b`, green-ink `#dcebb8`, yellow `#efd68c`, action `#c2a4d8`, action-ink `#241a2b`. Добавить более светлые accent/success/error и тёмные soft-фоны для них; shadow — нейтральный offset+blur.

- [ ] **Step 4: Переопределить компоненты с жёстко заданными светлыми цветами**

Использовать полные границы или тонированные поверхности вместо свечения. Явно назначить: nav и brand mark; primary/green/results buttons и meeting/action buttons; progress text; plan filters, favorite rows, booking badge, inputs/selects и toast; calendar backs/options/correct/wrong; final polaroid; results picker/cards/winrate/agents/dictionary/thanks/summary; overlay sheet, photo code, polaroid и gallery. Убрать светлые hard-coded hover/background `rgba(255,250,247,...)` и `#bd8197` через тёмные селекторы, сохранив reduced motion и текущую геометрию.

- [ ] **Step 5: Запустить тесты и проверить рендер**

Run: команда Step 2, затем `py -3 -m pytest -q tests/e2e/test_site.py -k "mobile_layout or results_summary_unlock_and_navigation or photo_retake"`.
Expected: новые и связанные существующие тесты PASS; 390×844, 414×896 и 1440×900 визуально соответствуют эскизу A.

---

### Task 3: Theme-Aware Summary Canvas

**Files:**
- Modify: `countdown/countdown.js`
- Modify: `countdown/v2-midnight.html`
- Test: `tests/e2e/test_site.py`

**Interfaces:**
- Consumes: `html[data-theme]`, `vstrecha:themechange` и изображения текущей сводки.
- Produces: `summaryPalette()` и кэш карточки, различающий `light`/`dark`.

- [ ] **Step 1: Написать failing-тесты Canvas**

Добавить `test_summary_dark_palette_draws_real_canvas` и `test_summary_regenerates_when_theme_changes`. Инструментировать реальные `fillRect`, `fillText` и `drawImage`, не заменяя Canvas: при dark фон 1080×1920 равен `#17131d`, «Наши итоги» — `#f2eaf4`, `56%` — `#c2a4d8`, `assets/agents-duo.jpg` загружается. После смены темы и повторного hash-захода без reload blob URL и фон меняются; исходный светлый тест палитры продолжает проходить.

- [ ] **Step 2: Запустить тесты и увидеть RED**

Run: `py -3 -m pytest -q tests/e2e/test_site.py -k "summary_dark_palette or summary_regenerates_when_theme_changes"`
Expected: FAIL на светлом Canvas и повторном использовании старого blob.

- [ ] **Step 3: Вынести палитру и учесть тему в кэше**

`summaryPalette()` возвращает все цвета текста, поверхностей, панелей, badges и pills; светлые значения побайтово сохраняют текущий вид, тёмные берутся из Task 2. `drawSummaryCard(images)` использует палитру без hard-coded theme-incompatible цветов. В `ensureSummaryCard()` хранить `theme` вместе с blob/URL и ключом ожидаемого Promise; кэш другой темы не возвращать. По `vstrecha:themechange` обновлять открытое превью через существующий `loadSummaryPreview()`.

- [ ] **Step 4: Запустить тесты Canvas и связанные сценарии**

Run: команда Step 2, затем `py -3 -m pytest -q tests/e2e/test_site.py -k "results_summary"`.
Expected: все светлые/тёмные тесты, download/share/error/navigation PASS.

---

### Task 4: Documentation And Release Verification

**Files:**
- Modify: `DESIGN.md`, `README.md`, `docs/content.md`, `docs/implementation.md`, `docs/logic.md`, `docs/test-cases.md`
- Modify: `.impeccable/design.json` через `design-sidecar stamp`
- Modify: `countdown/v2-midnight.html` cache versions

- [ ] **Step 1: Синхронизировать документацию**

Описать A-палитру, `countdownTheme`, системное поведение, переключатель, покрытие маршрутов и PNG, новые тесты. Обновить `theme.js`, `dark-theme.css` и `countdown.js` cache versions; выполнить `impeccable.cmd design-sidecar stamp --target 'countdown/v2-midnight.html'`.

- [ ] **Step 2: Проверить синтаксис и diff**

Run: `node --check countdown/theme.js && node --check countdown/countdown.js && git diff --check`.
Expected: exit 0, ошибок нет.

- [ ] **Step 3: Полный прогон**

Run: `py -3 -m pytest -q`.
Expected: все исходные 82 и новые theme-тесты PASS.

- [ ] **Step 4: Визуальная проверка конечного результата**

В браузере проверить главную, планы, календарь, итоги, тёмную PNG и фотобудку в light/dark на 414×896 и 1440×900; реальными кликами проверить toggle, reload, системную смену, focus, download/share. Просмотреть снимки, проверить console/network и `git status`; удалить только созданные проверками временные файлы.
