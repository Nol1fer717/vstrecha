---
title: Тест-кейсы Countdown to Meeting
aliases:
  - Test cases vstrecha
tags:
  - project/countdown-to-meeting
  - documentation/testing
created: 2026-12-20
updated: 2026-12-20
---

# Тест-кейсы

> [!info] Правило
> Каждая новая фича должна добавлять или обновлять тест-кейсы в этой таблице и соответствующие автотесты в `tests/`. Без этого фича не считается готовой.

## Основной экран и время

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-META-001` | Мета-строка прогресса | Открыть главную | Слева дата старта (`16 февраля 2026`), справа «Встреча»; процент — в плашке над текущей точкой линии | `tests/e2e/test_site.py::test_home_meta_and_countdown` |
| `TC-TIME-001` | Таймер и серверное время | Открыть главную с замоканным `/time` | Юниты дней/часов/минут/секунд заполнены, прогресс 0–99% | `test_home_meta_and_countdown` |
| `TC-CAL-004` | Карточка календаря на главной | Открыть главную | Между мета-строкой и блоком встречи видна карточка «Календарь ожидания / 12 окошек до встречи», 12 мини-окошек; клик открывает календарь и `#calendar` | `tests/e2e/test_site.py::test_calendar_banner_route_progress_and_locked_button` |
| `TC-CAL-005` | Прогресс окошек в карточке календаря | Открыть `?preview=calendar&calendar=all`, нажать 1-ю, 2-ю, 3-ю карточку, затем закрыть 2-ю и обновить страницу | Подсвечено 0 → 1 → 2 → 3 мини-окошка, после закрытия 2-й — 2, после перезагрузки — 2 | `tests/e2e/test_site.py::test_calendar_banner_progress_matches_opened_cards` |
| `TC-ROUTE-001` | Полоска-маршрут | Открыть главную | Слева кольцо старта, справа золотой ромб финиша, незаполненная часть линии пунктирная, процент в плашке над точкой прогресса | `test_calendar_banner_route_progress_and_locked_button` |
| `TC-MEET-004` | Заблокированная кнопка встречи скрыта | Открыть главную до окончания таймера | Кнопка «Встретились» и подсказка под ней не видны; после сброса таймера на stage кнопка появляется и активна | `test_calendar_banner_route_progress_and_locked_button`, `test_stage_tools_reset_and_restore` |

## Встреча и финальный экран

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-MEET-001` | POST до цели | `POST /api/meeting` до `TARGET_ISO` | `403`, `error=too_early`, есть `target` | `tests/api/test_meeting_api.py::test_meeting_post_before_target_is_rejected` |
| `TC-MEET-002` | Первое нажатие побеждает | Два `POST` после цели | Первый `201`, второй `200` с тем же `epoch`; `GET` возвращает его же | `test_meeting_first_click_wins` |
| `TC-MEET-003` | Пустое хранилище | `GET /api/meeting` до нажатия | `{"epoch": null}` | `test_meeting_get_initially_null` |
| `TC-FINAL-001` | Финальный экран | Открыть `?preview=final` | Видны «УРА!», кнопки «Фото-будка» и «А что дальше?» | `tests/e2e/test_site.py::test_final_plan_and_photo_open` |
| `TC-PLAN-001` | План на Москву | Финальный экран → «А что дальше?» → «назад» | Открывается план с заголовком «А дальше:», возврат на финал | `test_final_plan_and_photo_open` |

## Календарь ожидания

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-CAL-001` | Закрытое окошко | `/time` = 22.12.2026, открыть календарь, нажать окошко 23 декабря | Карточка не переворачивается, подсказка «откроется …» | `tests/e2e/test_site.py::test_calendar_locked_and_unlocked` |
| `TC-CAL-002` | Открытое окошко | `/time` = 22.12.2026, нажать окошко 21 декабря | Карточка переворачивается, виден текст «До встречи 11 дней…» | `test_calendar_locked_and_unlocked` |
| `TC-CAL-003` | Preview всех окошек | Открыть `?preview=calendar&calendar=all`, нажать последнее окошко | Все 12 дверей без `is-locked`, последняя открывается с текстом «Встретились…» | `tests/e2e/test_site.py::test_calendar_preview_all` |

## Фото-будка

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-PHOTO-001` | Открытие фото-будки | Финальный экран → «Фото-будка» | Оверлей открыт, кнопка «Снять» видима | `tests/e2e/test_site.py::test_final_plan_and_photo_open` |
| `TC-PHOTO-002` | Выбор фото и пересъёмка | `?preview=photo`, выбрать файл, нажать «Переснять» | Появляется превью; после «Переснять» превью скрыто, снова доступна «Снять» | `tests/e2e/test_site.py::test_photo_retake` |
| `TC-PHOTO-003` | Сохранение просит код | Выбрать фото → «Сохранить» | Появляется поле кода, без кода загрузка не идёт | `tests/e2e/test_site.py::test_photo_save_meeting_time_and_gallery` |
| `TC-PHOTO-004` | Время на фото = время кнопки «Встретились» | Нажать «Встретились», выбрать фото, сохранить | Подпись полароида «Встретились в HH:MM» (МСК кнопки), дата `01.01.2027`, кнопка «Сохранено ✓» | `test_photo_save_meeting_time_and_gallery` |
| `TC-PHOTO-005` | Сервер отдельно фиксирует первый снимок | Два `POST /api/photos` с интервалом | `first_shot` одинаковый, `iso` оканчивается на `+03:00` (МСК) | `tests/api/test_meeting_api.py::test_first_shot_is_recorded_once_in_msk` |
| `TC-PHOTO-006` | Валидация загрузки | Битый JSON, неверный data URL, битый base64, неверная сигнатура JPEG/PNG, пустое тело | `400` | `test_photo_validation_errors` |
| `TC-PHOTO-007` | Лимит размера | Сервер с `MAX_PHOTO_BYTES=32`, загрузить PNG 68 байт | `413`, `error=too_large` | `test_photo_size_limit` |
| `TC-PHOTO-008` | В галерею сохраняется полный полароид | Сохранить фото → открыть галерею | Картинка в галерее 1080×1440: белая рамка, фото, подпись и дата | `test_photo_save_meeting_time_and_gallery` |
| `TC-PHOTO-009` | Снимок не пропадает при закрытии фотобудки | Снять/сохранить фото → закрыть фотобудку → открыть снова / перезагрузить | Превью на месте, кнопка «Сохранено ✓» | `tests/e2e/test_site.py::test_photo_persists_after_close_reopen_and_reload` |

## Галерея и API

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-GALLERY-001` | Загрузка галереи | Сохранить фото → «Галерея» | Карточка фото, картинка `blob:`, подпись «Встретились в HH:MM» | `tests/e2e/test_site.py::test_photo_save_meeting_time_and_gallery` |
| `TC-GALLERY-002` | Время встречи в галерее | Открыть галерею с фото | «Встретились в HH:MM МСК» — время кнопки «Встретились» | `test_photo_save_meeting_time_and_gallery` |
| `TC-GALLERY-003` | Удаление фото | Нажать «Удалить», подтвердить | Карточка исчезает, показывается пустое состояние | `test_photo_save_meeting_time_and_gallery` |
| `TC-API-001` | Доступ к фото без кода | `GET/POST /api/photos` без кода или с неверным кодом | `403` | `test_photos_require_code` |
| `TC-API-002` | Галерея выключена | Сервер с пустым `PHOTO_CODE` | `503`, `photo_gallery_disabled` | `test_photos_disabled_without_configured_code` |
| `TC-API-003` | CRUD фото | Загрузить, получить список, скачать, удалить | `201 → 200 → 200 (байты) → 200 (deleted) → 404` | `test_photo_upload_list_fetch_delete` |
| `TC-API-004` | Список фото отдаёт время встречи | `POST /api/meeting` → загрузить фото → `GET /api/photos` | `meeting.epoch` совпадает с временем кнопки | `test_photos_list_includes_meeting_time` |

## Навигация и сохранение экрана

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-NAV-001` | Финал не теряется при обновлении | «Сбросить таймер» → «Встретились» → обновить страницу | Сразу финальный экран, `#final`, таймер скрыт; открытие `/` после встречи тоже ведёт на финал | `tests/e2e/test_site.py::test_meeting_final_persists_on_reload_and_root` |
| `TC-NAV-002` | План переживает обновление | Финал → «А что дальше?» → обновить | Открыт план, `#plan`; «назад» возвращает финал с `#final` | `tests/e2e/test_site.py::test_plan_route_persists_on_reload` |
| `TC-NAV-003` | Фото-будка и галерея переживают обновление | Финал → «Фото-будка» → обновить → «Галерея» → обновить | Открыты те же оверлеи, хэши `#photo` / `#gallery`; закрытие галереи возвращает в фотобудку, закрытие фотобудки — на финал | `tests/e2e/test_site.py::test_photo_and_gallery_routes_persist_on_reload` |
| `TC-NAV-004` | Календарь переживает обновление | Открыть календарь до встречи → обновить | Календарь снова открыт, `#calendar`; после закрытия хэш очищается | `tests/e2e/test_site.py::test_calendar_route_persists_on_reload` |
| `TC-NAV-005` | Чужой хэш до встречи игнорируется | Открыть `/#photo` до встречи | Фото-будка не открывается, показывается таймер, хэш очищается | `tests/e2e/test_site.py::test_photo_route_before_meeting_is_ignored` |

## Stage-тест таймера

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-STAGE-001` | Сброс таймера на stage | Нажать «Сбросить таймер» в блоке Stage-тест | Таймер на нулях, кнопка «Встретились» активна | `tests/e2e/test_site.py::test_stage_tools_reset_and_restore` |
| `TC-STAGE-002` | Возврат таймера | После теста нажать «Вернуть таймер» | Обычный отсчёт, кнопка снова disabled, запись встречи очищена | `test_stage_tools_reset_and_restore` |
| `TC-STAGE-003` | Сброс выключен без env | `POST /api/stage/reset-meeting` без `STAGE_RESET_ENABLED` | `404` | `tests/api/test_meeting_api.py::test_stage_reset_disabled_by_default` |
| `TC-STAGE-004` | Сброс очищает встречу | С `STAGE_RESET_ENABLED=1`: POST meeting → POST reset → GET meeting | `200`, затем `{"epoch": null}` | `test_stage_reset_clears_meeting` |

## Мобильная вёрстка

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-UI-001` | iPhone 11 / OnePlus 10 Pro | Открыть главную в 390×844 и 412×915 | Нет горизонтального скролла, кнопки видны, календарь помещается | `tests/e2e/test_site.py::test_mobile_layout` |

## Ручные проверки перед релизом

| ID | Что проверяем | Почему вручную |
|---|---|---|
| `TC-MANUAL-001` | Встроенная камера на HTTPS (production/локальный HTTPS) | Headless в CI не проверяет реальную камеру; на stage по HTTP используется нативный выбор фото |
| `TC-MANUAL-002` | Полный сценарий в день встречи: таймер → «Встретились» → финал → фото → галерея | Нужна реальная дата/время и устройство |
| `TC-MANUAL-003` | Доступ с телефона без VPN через `https://vstrecha2027.ru/` | Нужна реальная мобильная сеть |

## Как добавить кейсы для новой фичи

1. Добавить строки в таблицу с новым ID (`TC-<FEATURE>-NNN`).
2. Написать автотест в `tests/api/` или `tests/e2e/` и указать его имя в колонке «Автотест».
3. Если автоматизировать нельзя — записать в «Ручные проверки» и объяснить причину.
4. Прогнать `pytest tests/api` и `pytest tests/e2e` локально.
5. Открыть PR в `stage` и убедиться, что CI зелёный.
