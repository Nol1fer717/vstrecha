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
| `TC-CAL-004` | Карточка календаря на главной | Открыть главную | Между мета-строкой и блоком встречи видна карточка «Календарь ожидания / N дней до встречи» (N — дней до встречи по серверному времени), 12 мини-окошек; клик открывает календарь и `#calendar` | `tests/e2e/test_site.py::test_calendar_banner_route_progress_and_locked_button` |
| `TC-CAL-005` | Прогресс окошек в карточке календаря | Открыть `?preview=calendar&calendar=all`, нажать 1-ю, 2-ю, 3-ю карточку, затем ещё раз 2-ю и обновить страницу | Подсвечено 0 → 1 → 2 → 3 мини-окошка; повторное нажатие не закрывает 2-ю карточку, после перезагрузки — 3 открытых окошка | `tests/e2e/test_site.py::test_calendar_banner_progress_matches_opened_cards` |
| `TC-ROUTE-001` | Полоска-маршрут | Открыть главную | Слева точка старта, справа искра финиша, прогресс сиреневый, процент над текущей точкой | `test_calendar_banner_route_progress_and_locked_button` |
| `TC-MEET-004` | Заблокированная кнопка встречи скрыта | Открыть главную до окончания таймера | Кнопка «Встретились» и подсказка под ней не видны; после сброса таймера на stage кнопка появляется и активна | `test_calendar_banner_route_progress_and_locked_button`, `test_stage_tools_reset_and_restore` |
| `TC-HOME-001` | История «С чего всё началось» | Открыть главную и раскрыть блок | Текст «Пиво, клубника и брат Тейсти. Потом были долгие разговоры и увлекательные игры в Valorant.»; нет `123`, `625` и упоминания будильников | `tests/e2e/test_site.py::test_origin_note_uses_current_shared_story` |
| `TC-THEME-001` | Системная тема и ручной выбор | Запустить с dark/light system → сменить системную тему → переключить вручную → reload; отдельно повредить и заблокировать Storage | До клика тема следует системе; после клика выбор сохраняется и система игнорируется; `blue` игнорируется; ошибки Storage не ломают кнопку | `test_theme_follows_system_and_persists_manual_choice`, `test_theme_system_changes_stop_after_manual_choice`, `test_theme_recovers_from_invalid_saved_value`, `test_theme_storage_failure_does_not_break_toggle` |
| `TC-THEME-002` | Тёмные поверхности и контраст | Открыть главную, календарь, планы, финал, итоги, сводку, фото и галерею в dark; 390/414px | Палитра A на всех поверхностях и состояниях, контраст WCAG AA, горизонтального скролла нет | `test_dark_theme_surfaces_across_application`, `test_dark_theme_contrast_on_core_controls`, `test_dark_theme_mobile_routes_have_no_horizontal_overflow` |
| `TC-RESULTS-018` | Тёмная PNG-сводка и кэш | Сгенерировать dark Canvas; сменить тему и вернуться на `#results/summary` без reload | Фон `#17131d`, заголовок `#f2eaf4`, винрейт `#c2a4d8`, иллюстрация загружена; новый blob и новый фон, светлый вариант сохранён | `test_summary_dark_palette_draws_real_canvas`, `test_summary_regenerates_when_theme_changes` |

## Встреча и финальный экран

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-MEET-001` | POST до цели | `POST /api/meeting` до `TARGET_ISO` | `403`, `error=too_early`, есть `target` | `tests/api/test_meeting_api.py::test_meeting_post_before_target_is_rejected` |
| `TC-MEET-002` | Первое нажатие побеждает | Два `POST` после цели | Первый `201`, второй `200` с тем же `epoch`; `GET` возвращает его же | `test_meeting_first_click_wins` |
| `TC-MEET-003` | Пустое хранилище | `GET /api/meeting` до нажатия | `{"epoch": null}` | `test_meeting_get_initially_null` |
| `TC-FINAL-001` | Финальный экран | Открыть `?preview=final` | Видны «УРА!», кнопки «Фото-будка» и «Итоги года»; кнопки «А что дальше?» на финале нет | `tests/e2e/test_site.py::test_final_results_plan_and_photo_open` |
| `TC-RESULTS-019` | Слайд «Кто кого звал в валик?» | `?preview=results-valorant` → точка 2 (сразу после обложки, перед 625 матчами) | 8 слайдов; слайд 2 с иконкой Valorant, цифры 63 и 48 (пропорция полосы около 63:48), четыре реальные цитаты и две карточки расшифровки «54 : 26» (со словом «вал») и «9 : 22» (со словом «играть»); блока диалога и нижней сноски нет; хайлайт остаётся последним | `tests/e2e/test_results_new_slides.py::test_valorant_invites_slide_content_and_order` |
| `TC-RESULTS-020` | Слайд «93 дня подряд» перед паузой и Discord | `?preview=results-communication` → точка 7 (`7 / 10`, после «Рекорды и привычки») | 10 слайдов; порядок хвоста: «Рекорды и привычки» (6) → «93 дня подряд» (7) → «Самая длинная пауза» (8) → Discord (9, «минут в голосовом чате») → «Наш словарь года» (10); у «93 дня подряд» иконка Telegram, даты 11 марта – 11 июня, карточка «274 из 314» | `tests/e2e/test_results_new_slides.py::test_communication_streak_slide_content_and_order` |
| `TC-RESULTS-021` | Новые слайды на мобильном и в двух темах | 390×844 и 414×896 в light и dark, 1440×900 light: открыть оба новых слайда | Нет внутренней вертикальной прокрутки и горизонтального скролла; контраст пузыря, подписей карточек и сносок ≥ 4.5:1 | `tests/e2e/test_results_new_slides.py::test_new_results_slides_fit_without_inner_scroll_and_contrast` |
| `TC-RESULTS-022` | Благодарность со стихом в четыре строки | `?preview=results-thanks` в 390×844, 411×846 и 1440×900 в light и dark | Заголовок «Помнится, ты говорила, что тебе никто не посвящал стихи. Пусть это четверостишье будет началом 😊»; ровно 4 строки стиха дословно («Ты точно ярче звёзд — с тобой я год прошёл, сияя.», «Судьбе спасибо, что свела меня с тобой.», «И каждый раз вдвоём общаясь, времени не замечая,», «Я верю — встреча наша станет новою главой.»), прежней прозы и «Перед цифрами» нет; заголовок не налезает на стих; по `Range.getClientRects()` у каждой строки ровно одна визуальная строка и она внутри полей карточки; кнопка ниже текста без наложения | `tests/e2e/test_results_new_slides.py::test_thanks_card_poem_four_lines_fit` |
| `TC-RESULTS-023` | Вёрстка PNG-сводки без наложений и без позывов | `?preview=results-summary` в light и dark, перехват `fillText` реального canvas 1080×1920 | «матчей вместе» под `625` в левой колонке, `56%` крупным (≥76px) на той же линии, что и `625`, отдельно от подписи матчей; текста «63 : 48», «Юра зовёт играть чаще» и «позывы» нет ни на canvas, ни в `alt`; ни одна пара текстов не перекрывается | `tests/e2e/test_results_new_slides.py::test_summary_png_winrate_clear_no_invites_and_no_text_overlap` |
| `TC-RESULTS-024` | Реальные цифры медиа и топ стикеров | `?preview=results-communication`, слайд 5 «Ритм и медиа» в light и dark | Значения карточек ровно `3 744`, `9 191`, `274`, `51`, `64`; строки разбивки «Юра: 151 стикер, 32 голосовых, 27 кружочков» и «Карина: 123 стикера, 19 голосовых, 37 кружочков»; контраст ≥ 4.5; в `test_final_results_plan_and_photo_open` дополнительно сверяются подписи `18/43/9/20/9/11 раз`, порядок типов `image/video/image/image/video/lottie` (`data-sticker-type`), SHA-256 трёх статичных `<img>` по HTTP, наличие 2 `.yr-sticker__video` и 1 `.yr-sticker__lottie` | `tests/e2e/test_results_new_slides.py::test_communication_media_real_counts_and_sender_split`, `tests/e2e/test_site.py` |
| `TC-RESULTS-025` | Анимированные топ-стикеры и исходный декор главной | `/` (главная) и `?preview=results-communication` → слайд 5/9 | На главной в `.home-note__stickers` два исходных файла (кот `fe0bf476…` и шиба `124dae42…`); на слайде 5 два `.yr-sticker__video` играют (`!paused`, `currentTime` растёт за 450 мс), canvas Lottie один и меняет кадры за 450 мс; после закрытия итогов видео на паузе, canvas Lottie удалён из DOM | `tests/e2e/test_results_new_slides.py::test_home_note_stickers_keep_original_shiba`, `tests/e2e/test_results_new_slides.py::test_top_animated_stickers_play_and_cleanup_on_exit` |
| `TC-RESULTS-026` | Фото со встречи в полароиде PNG-сводки | Загрузить в галерею два разных снимка (`POST /api/photos`, второй позже первого), открыть `?preview=results-summary` и скачать PNG | В полароиде на canvas нарисован первый (более ранний) снимок `/api/photos/<id1>` целиком (`contain`, `dw≈184.52`, `dh≈246.02` в повёрнутой системе координат полароида), второй снимок и `agents-duo.jpg` не рисуются; пиксели центра `(835, 213)` и верха `(835, 95)` скачанного PNG совпадают с цветом первого снимка, а точка `(834, 336)` в нижнем поле полароида — белая рамка | `tests/e2e/test_results_new_slides.py::test_summary_draws_first_meeting_photo_from_gallery` |
| `TC-RESULTS-027` | Слайд «Кто начинает разговор» без подписи о паузе | `?preview=results-communication`, слайд 3 (`Telegram: новые разговоры`) | Фразы «новые разговоры после паузы больше 6 часов» нет; остались 217 Карина, 76 Юра, «Первое сообщение года тоже твоё» и дата 16 февраля 2026  | `tests/e2e/test_results_new_slides.py::test_starters_slide_has_no_pause_subtitle` |
| `TC-RESULTS-028` | Слайд 625 с иллюстрацией `valorant-625.jpg` | `?preview=results-valorant` → слайд 3/8 в 387×846 light, 390×844 dark, 1440×900 light | В `.yr-matches-hero` одна `<img>` `assets/valorant-625.jpg` (736×992, декодируется); порядок сверху вниз картинка → `625` → подпись без пересечений; `scrollHeight <= clientHeight + 2`, нет горизонтального скролла и наложения на нижнюю навигацию | `tests/e2e/test_site.py::test_valorant_slides_copy_updates`, `tests/e2e/test_results_new_slides.py::test_matches_slide_photo_fits_without_inner_scroll` |
| `TC-RESULTS-029` | Слайд «Самая длинная пауза» после серии | `?preview=results-communication` в 387×846, 390×844 и 1440×900 (light и dark) → точка 8 (`8 / 10`) | Порядок: `nth(6)` — «93 дня подряд», `nth(7)` — «Самая длинная пауза», `nth(8)` — Discord, `nth(9)` — словарь; на паузе `5` «дней без сообщений подряд», «19 по 23 февраля», `122 часа` и «5 суток и 2 часа», `40 из 314`, нижней строки `.yr-humor` и упоминания фото Карины нет, иконка Telegram (нет Discord); без внутреннего скролла и горизонтального переполнения, подпись/карточки выше навигации, контраст caption/card ≥4.5:1 | `tests/e2e/test_results_new_slides.py::test_communication_pause_slide_after_streak_before_discord` |
| `TC-RESULTS-001` | Выбор главы и свайп-история | Финальный экран → «Итоги года» → Valorant → «к главам» → Общение | Открывается выбор главы; Valorant: 8 слайдов, `#results/valorant`, 625 матчей на третьем слайде, подписи «Даже пинг не разлучит нас» на обложке нет, иконки героев, «Кто кого звал в валик?», «Твой хайлайт года 🔥»; Общение: 10 слайдов, `#results/communication`, 20 482 сообщения, 93 880 минут, 305 дней, шесть стикеров — топ-3 у каждого с количеством отправок, «Рекорды и привычки», «Наш словарь года» без приписок, подпись Discord, без видео | `test_final_results_plan_and_photo_open` |
| `TC-RESULTS-002` | Навигация по слайдам | «→» → последняя точка в главе Valorant | Счётчик меняется на `2 / 8`, затем `8 / 8`, точек 8 | `test_final_results_plan_and_photo_open` |
| `TC-RESULTS-005` | Хайлайт года | `?preview=results-valorant` → последний слайд → «Пропустить» → конец второго видео → вернуться на слайд; отдельно конец первого → конец второго → вернуться | После «Пропустить» видны фраза и второе видео, просмотренным считается только после обоих видео; после обоих видео при возврате видны оба плеера без подписей; после раннего ухода слайд начинается с первого видео | `tests/e2e/test_site.py::test_valorant_highlight_flow` |
| `TC-RESULTS-006` | Карточки выбора глав | Открыть `?preview=results` | Заголовок «Выбери главу», подписи «Можно смотреть по отдельности» нет; две карточки: «Глава 01 · Valorant» с иконкой Valorant и «Глава 02 · Общение» с иконками Telegram и Discord; описаний, количества слайдов и нижней строки статистики нет | `tests/e2e/test_site.py::test_results_picker_cards_content` |
| `TC-RESULTS-007` | Словарь года | `?preview=results-communication` → последний слайд | Глава 10 из 10; слайд идёт сразу после Discord (`nth(8)`, перед ним пауза `nth(7)` и «93 дня подряд» `nth(6)`), с иконкой Discord; заголовок «Наш словарь года», подпись «Фразы, которые мы придумали за год и, надеюсь, придумаем еще»; разделы «Мои рофло фразы» (8 фраз) и «Твои рофло фразы» (баб и детка); приписок под фразами нет | `tests/e2e/test_site.py::test_communication_dictionary_slide` |
| `TC-RESULTS-009` | Тексты слайдов Valorant | `?preview=results-valorant`, слайды 1, 3 и 5 | На обложке нет строки «данные на 25 декабря 2026»; на третьем слайде 625 подпись «матчей вместе за 2026 год», без «матчей в одной команде» и «Юра + Карина»; на слайде актов подпись «Количество игр вместе по каждому акту», без «По актам» и нижней строки «матчей вместе в каждом акте» | `tests/e2e/test_site.py::test_valorant_slides_copy_updates` |
| `TC-RESULTS-014` | Обновление Valorant до 25 декабря | Открыть главу Valorant: акты и слайды агентов | A6 = 159; Jett = 428, Sage = 230; количество игр на 25 декабря; KDA и винрейт сохранены, подписей дат на слайдах агентов нет | `tests/e2e/test_site.py::test_valorant_fresh_agent_counts_without_metric_dates` |
| `TC-RESULTS-015` | Центр видео после «Пропустить» | Последний слайд Valorant → измерить центр первого видео → «Пропустить» | Центр настоящего видео отличается не более чем на 2px; кнопка сводки не меняет высоту трека | `tests/e2e/test_site.py::test_highlight_video_stays_centered_after_skip` |
| `TC-RESULTS-017` | Desktop-раскладка хайлайта | Открыть последний слайд Valorant в 1440×900 и 2525×1280 → «Пропустить» | Заголовок, оба видео и кнопка центрированы; видео не шире 650px, пропорция 16:9 сохранена, вертикальный центр после смены неизменен | `tests/e2e/test_site.py::test_highlight_desktop_layout_stays_centered` |
| `TC-FINAL-002` | Анимированная кнопка итогов | `?preview=final`, обычный и reduced motion | Кнопка «Итоги года» без стрелки, с `results-button-sheen`; reduced motion отключает анимацию | `tests/e2e/test_site.py::test_results_button_animated_without_arrow` |
| `TC-FINAL-003` | Финальное видео без подписи «наш январь» | `?preview=final` | Элемент `.final__media-note` отсутствует в DOM, текста «наш январь» нет, видео `.final__media video` видимо, нижний отступ рамки `12px` (без пустой полосы под старую подпись) | `tests/e2e/test_site.py::test_final_media_note_removed` |
| `TC-RESULTS-011` | Доступ и навигация сводки года | `?preview=results` → прямой заход `#results/summary` → Valorant до конца → Общение до конца → «Сводка года» → благодарность → «Открыть сводку года» → «к главам» → повторный путь → обновить → Esc | До обеих глав кнопки скрыты; после них кнопка ведёт на `#results/thanks` с точной благодарностью; продолжение открывает `#results/summary` с PNG 1080×1920; возврат и Esc ведут на `#results`, после перезагрузки сводка сохраняется | `tests/e2e/test_site.py::test_results_summary_unlock_and_navigation` |
| `TC-RESULTS-012` | Скачивание сводки (без «Поделиться») | `?preview=results-summary` на 390×844 и 412×915/414×896 → «Скачать PNG» | Кнопки `[data-summary-share]` нет в DOM, в `.yr-summary__actions` ровно одна кнопка «Скачать PNG»; превью и кнопка помещаются в экран без горизонтального скролла; скачивается `nashi-itogi-2026.png` (PNG 1080×1920) | `tests/e2e/test_site.py::test_results_summary_download_only`, `tests/e2e/test_site.py::test_summary_mobile_layout_on_target_devices` |
| `TC-RESULTS-013` | Ошибка генерации сводки | `?preview=results-summary` с принудительным `toBlob → null` | Показывается «Не получилось собрать картинку. Попробуй ещё раз», превью скрыто, кнопки остаются активными после повторного нажатия | `tests/e2e/test_site.py::test_results_summary_error_state` |
| `TC-RESULTS-016` | Палитра «Контрастного постера» и иллюстрация сводки | Открыть `?preview=results-summary` и собрать настоящий PNG (light) | Винрейт `56%` сиреневый `#c2a4d8` на тёмно-сливовом блоке, число `625` белое `#fffaf7`, `2026` `#705384`, зелёного `#386c50` в тексте нет; подпись «у меня Jett · у тебя Sage»; при пустой галерее `assets/agents-duo.jpg` реально нарисован на canvas внутри белого полароида (fallback) | `tests/e2e/test_site.py::test_results_summary_poster_palette_and_illustration` |
| `TC-RESULTS-010` | Слайд «Наш винрейт» | `?preview=results-valorant`, слайд 4 | На широком экране процент слева, счёт справа; на мобильном процент сверху, счёт в три колонки снизу без наложений; полоска победы сиреневые, ничьи жёлтые, поражения розовые | `tests/e2e/test_site.py::test_valorant_winrate_slide`, `test_valorant_winrate_mobile_redesign` |
| `TC-RESULTS-008` | Плееры хайлайта | `?preview=results-valorant` → последний слайд → оба видео до конца → обновить страницу → вернуться на слайд | Оба видео с нативными контролами, без автозапуска, звук включён, постеры и файлы на месте, подписей под видео нет; точная фраза перехода; после перезагрузки показываются оба плеера; запуск одного ставит второе на паузу | `tests/e2e/test_site.py::test_valorant_highlight_players_and_pause` |
| `TC-RESULTS-003` | План из выбора главы | На выборе глав: кнопка плана скрыта → открыть Valorant → «к главам» → всё ещё скрыта → открыть Общение → «к главам» → кнопка появилась → «назад» | До просмотра обеих глав кнопки плана нет; после обеих — открывается план, `#plan`; возврат на выбор главы, `#results` | `test_final_results_plan_and_photo_open` |
| `TC-RESULTS-004` | Свайп на телефоне | `?preview=results-valorant`: свайп влево на 360px, затем вправо, затем короткий свайп | Переход ровно на 1 слайд вперёд, назад и без перехода на короткий свайп; сильный свайп не пролетает в конец | `tests/e2e/test_site.py::test_results_swipe_is_one_slide` |
| `TC-UI-003` | Слайды персонажей на iPhone 11 и OnePlus 10 Pro | Открыть `?preview=results-valorant` в 414×896 и 412×915, слайды 5 и 6 | Топ-1 персонаж (Jett / Sage) полностью виден, контент не обрезан сверху, горизонтального скролла нет | `tests/e2e/test_site.py::test_results_agent_slides_on_mobile` |
| `TC-PLAN-001` | План на Москву | Прямой заход на `#plan` после встречи → «назад» | Открывается план с заголовком «Москва, у нас есть план», возврат на финал, `#final` | `test_plan_route_persists_on_reload` |
| `TC-PLAN-002` | План и избранное до встречи | Главная → «Наши планы» → отметить даккуазы и сурикатов → обновить → «Наш выбор» → «Выбрать за нас» → «назад» | `#plan` доступен до встречи; две отметки сохраняются; фильтр показывает только их; случайный выбор берёт их; возврат на таймер | `test_plan_available_before_meeting_and_favorites_persist` |
| `TC-PLAN-003` | Пустое избранное на телефоне | Открыть `#plan` в 390×844 → «Наш выбор» без отметок | Появляется подсказка пустого состояния, сетка скрыта, горизонтального скролла нет | `test_plan_mobile_layout_and_empty_favorites` |
| `TC-PLAN-004` | Добавление и удаление пользовательского места | Добавить «Каток» с комментарием → избранное → перезагрузка → удалить → undo → удалить снова → перезагрузка | Место и избранное сохраняются; undo возвращает его; после повторного удаления запись исчезает из `countdownPlanCustom`; форма не ломает мобильную ширину | `test_custom_plan_add_favorite_delete_undo_and_reload` |
| `TC-PLAN-005` | Удаление встроенного места и ротация | Удалить даккуазы → undo → удалить снова → перезагрузка → главная | Undo возвращает пункт; повторное удаление сохраняется в `countdownPlanDeleted`; ротация начинается со следующего активного места | `test_builtin_plan_delete_undo_persist_and_side_rotation` |
| `TC-PLAN-006` | Дубликат пользовательского места | Добавить «Даккуазы» повторно | Показывается ошибка «Это место уже есть в планах», новая запись не создаётся | `test_custom_plan_rejects_duplicate_name` |
| `TC-PLAN-007` | Пользовательское место Питера | Добавить «Планетарий» → перезагрузка → удалить → undo → удалить снова → перезагрузка | Запись сохраняется и восстанавливается независимо; после повторного удаления `countdownSpbCustom` пуст, в Москве остаются 20 исходных пунктов | `test_spb_custom_plan_add_delete_undo_and_reload` |
| `TC-PLAN-008` | Встроенное место Питера | Удалить «Приставка дома» → undo → удалить снова → перезагрузка | Undo возвращает пункт; повторное удаление хранится в `countdownSpbDeleted`, «Сноуборд» остаётся видимым | `test_spb_builtin_delete_undo_and_persist` |
| `TC-PLAN-009` | Дубликат Питера | Добавить «Приставка дома» повторно | Ошибка дубликата, новая запись не создаётся | `test_spb_plan_rejects_duplicate_name` |
| `TC-PLAN-010` | Пустой план после перезагрузки | Удалить все места Москвы и открыть `#plan` | Сетка категорий скрыта, виден текст «Список пуст. Добавьте новое место.» | `test_plan_grid_empty_after_reload_when_all_plans_deleted` |

## Календарь ожидания

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-CAL-001` | Закрытое окошко | `/time` = 22.12.2026, открыть календарь, нажать окошко 23 декабря | Карточка не переворачивается, подсказка «откроется …» | `tests/e2e/test_site.py::test_calendar_locked_and_unlocked` |
| `TC-CAL-002` | Открытое окошко | `/time` = 22.12.2026, нажать окошко 21 декабря | Карточка переворачивается, виден текст «До встречи 11 дней…» | `test_calendar_locked_and_unlocked` |
| `TC-CAL-003` | Preview всех окошек | Открыть `?preview=calendar&calendar=all`, нажать последнее окошко | Все 12 дверей без `is-locked`, последняя открывается с текстом «С Новым Годом, надеюсь этот год будет ярче предыдущего» | `tests/e2e/test_site.py::test_calendar_preview_all` |
| `TC-CAL-006` | Динамический счётчик дней в заголовке календаря | `/time` = 20.12.2026, 21.12.2026, 22.12.2026, 31.12.2026, 01.01.2027 03:00 МСК; открыть карточку и календарь | В карточке и в заголовке календаря: «12 дней до встречи» → «11 дней до встречи» → «10 дней до встречи» → «1 день до встречи» → «0 дней до встречи» | `tests/e2e/test_site.py::test_calendar_days_title_changes_with_server_date` |
| `TC-CAL-007` | Вопросы и ответы в календаре | `?preview=calendar&calendar=all`, открыть окошки 23, 25, 27, 30 декабря, ответить верно и неверно, обновить страницу | 4 вопроса с вариантами: 23 — «Юра/Карина», 25 — «До 500/500–700/Больше 700», 27 — «Юра/Карина/Поровну», 30 — «Март/Май/Октябрь»; правильный вариант зелёный, ошибочный выбранный красный, точный ответ и пояснения не показываются; ответы сохраняются после перезагрузки; на десктопе есть наклон и искры | `tests/e2e/test_site.py::test_calendar_quiz_questions_and_answers` |
| `TC-CAL-009` | Старые ответы после изменения вопросов | В `localStorage` лежат открытые окошки и ответы для старых вопросов/вариантов; открыть `?preview=calendar&calendar=all` и обновить | Открытые окошки и фото-прогресс сохраняются; несовместимые ответы по 23 и 25 декабря игнорируются, варианты снова активны и на них можно ответить заново | `tests/e2e/test_site.py::test_calendar_ignores_old_answers_but_keeps_progress` |
| `TC-CAL-008` | Финальное окошко и завершение календаря | `/time` = 01.01.2027 00:30 МСК; затем `?preview=calendar&calendar=all` открыть все 12 окошек и обновить | Окошко 1 января не заблокировано в 00:30; созвездия-сердца нет; после открытия всех 12 окошко 1 января светится, внизу появляется «Все 12 окошек открыты. Самое главное уже совсем рядом. Я очень жду нашей встречи 🥰»; после перезагрузки всё сохраняется | `tests/e2e/test_site.py::test_calendar_completion_and_midnight_unlock` |

## Фото-будка

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-PHOTO-001` | Открытие фото-будки | Финальный экран → «Фото-будка» | Оверлей открыт, кнопка «Снять» видима | `tests/e2e/test_site.py::test_final_plan_and_photo_open` |
| `TC-PHOTO-002` | Выбор фото и пересъёмка | `?preview=photo`, выбрать файл, нажать «Переснять» | Появляется превью; после «Переснять» превью скрыто, снова доступна «Снять» | `tests/e2e/test_site.py::test_photo_retake` |
| `TC-PHOTO-003` | Сохранение без кода | Выбрать фото → «Сохранить» | Поля кода нет; кадр загружается в `/api/photos` без кода и появляется в галерее | `tests/e2e/test_site.py::test_photo_save_meeting_time_and_gallery` |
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
| `TC-API-002` | Галерея без кода | GET и POST `/api/photos` без заголовка кода | `200` на списке, `201` на загрузке; код не требуется | `test_photos_available_without_code` |
| `TC-API-003` | CRUD фото | Загрузить, получить список, скачать, удалить | `201 → 200 → 200 (байты) → 200 (deleted) → 404` | `test_photo_upload_list_fetch_delete` |
| `TC-API-004` | Список фото отдаёт время встречи | `POST /api/meeting` → загрузить фото → `GET /api/photos` | `meeting.epoch` совпадает с временем кнопки | `test_photos_list_includes_meeting_time` |

## Навигация и сохранение экрана

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-NAV-001` | Финал не теряется при обновлении | «Сбросить таймер» → «Встретились» → обновить страницу | Сразу финальный экран, `#final`, таймер скрыт; открытие `/` после встречи тоже ведёт на финал | `tests/e2e/test_site.py::test_meeting_final_persists_on_reload_and_root` |
| `TC-NAV-002` | План переживает обновление | Зайти на `/#plan` после встречи → обновить | Открыт план, `#plan`; «назад» возвращает финал с `#final` | `tests/e2e/test_site.py::test_plan_route_persists_on_reload` |
| `TC-NAV-006` | Итоги и глава переживают обновление | Финал → «Итоги года» → обновить → Valorant → обновить → Esc → Esc | Выбор главы `#results`; после выбора Valorant `#results/valorant` и 8 слайдов; Esc возвращает на выбор главы `#results`, второй Esc — на финал `#final` | `tests/e2e/test_site.py::test_results_route_persists_on_reload` |
| `TC-NAV-007` | Чужие хэши итогов до встречи игнорируются | Открыть `/#results`, `/#results/valorant`, `/#results/communication` до встречи | Итоги не открываются, показывается таймер, хэш очищается | `tests/e2e/test_site.py::test_results_route_before_meeting_is_ignored` |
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
| `TC-UI-001` | iPhone 11 / OnePlus 10 Pro | Открыть главную в 390×844, 412×915 и 414×896 | Нет горизонтального скролла, кнопки видны, календарь помещается, 12 мини-окошек календаря видны одной строкой под заголовком, стрелка-иконка ровно по центру круга | `tests/e2e/test_site.py::test_mobile_layout` |
| `TC-UI-002` | Выбор главы и итоги на мобильных | Открыть `?preview=results` в 390×844, 412×915 и 414×896, выбрать Общение | Нет горизонтального скролла, экран выбора и история занимают экран, листание 10 слайдов работает, возврат к выбору главы с кнопкой плана | `tests/e2e/test_site.py::test_results_mobile_layout` |
| `TC-UI-004` | Сводка на OnePlus 10 Pro и iPhone 11 | Открыть `?preview=results-summary` в 412×915 и 414×896 | PNG и кнопки целиком помещаются в viewport, горизонтального скролла нет | `tests/e2e/test_site.py::test_summary_mobile_layout_on_target_devices` |
| `TC-UI-005` | Финал и фотобудка на OnePlus 10 Pro и iPhone 11 | Открыть `?preview=final`, затем фотобудку в 412×915 и 414×896 | Нет горизонтального скролла, лист и полароид не выходят за экран, кнопка «Снять» не ниже 44px | `tests/e2e/test_site.py::test_final_and_photo_mobile_layout_on_target_devices` |
| `TC-UI-006` | Вопрос календаря на OnePlus 10 Pro и iPhone 11 | Открыть окошко 25 декабря в 412×915 и 414×896 | Оборот совпадает с размером окошка, все три ответа видны и не выходят за его границы | `tests/e2e/test_site.py::test_calendar_quiz_mobile_layout_on_target_devices` |
| `TC-UI-007` | Ротация списка желаний | Открыть главную и прокрутить к списку; подождать 4 секунды, навести курсор, затем убрать его | Показаны две записи из 20; индексы идут 0–1 → 2–3, высота не меняется; на hover ротация останавливается, после ухода продолжается 4–5 | `tests/e2e/test_site.py::test_side_plans_rotate_and_pause_on_hover` |
| `TC-UI-008` | Reduced motion в списке желаний | Открыть главную с `prefers-reduced-motion: reduce`, прокрутить к списку и ждать | Первая пара остаётся на месте без автоматической смены и потери содержимого | `tests/e2e/test_site.py::test_side_plans_reduced_motion_stays_static` |
| `TC-UI-009` | Нет активных мест Москвы | Удалить все встроенные места и открыть главную | Обе rotating-строки скрыты, виден точный текст «Нет планов? Нужно исправить!» | `test_side_plans_empty_state_when_all_plans_deleted` |
| `TC-UI-010` | Одно активное место Москвы | Оставить только даккуазы и открыть главную | Видна одна строка с даккуазами, вторая и пустое состояние скрыты | `test_side_plans_single_remaining_plan_hides_second_row` |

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


## Полароидная мастерская

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-PE-001` | Манифест и файлы библиотеки | Прочитать `window.STICKER_LIBRARY` и запросить все `src`/`preview` | 74 уникальных item (39 image, 27 video, 8 lottie), сумма отправок 270, все файлы отдаются 200 и не пустые | `tests/e2e/test_polaroid.py::test_sticker_library_manifest_and_files_exist` |
| `TC-PE-009` | Превью совпадает со стикером | Для каждого из 35 WebM/Lottie отрендерить реальный кадр источника и сравнить с `preview` | Каждая миниатюра совпадает с содержимым своего `src` (MAE < 8), исходный кадр непустой | `tests/e2e/test_polaroid.py::test_polaroid_every_preview_matches_its_source` |
| `TC-PE-010` | Поворот стикера в обе стороны | Нажать поворот по часовой, дважды против, «Назад» | Угол меняется `+15°` и `−15°`, undo возвращает предыдущее состояние | `tests/e2e/test_polaroid.py::test_polaroid_rotate_clockwise_and_counterclockwise` |
| `TC-PE-011` | Подпись «Встретились», перетаскивание и настройка | Открыть из фотобудки, кликнуть по подписи, перетащить, `+`, повернуть в обе стороны, undo | Текст начинается с «Встретились в », клик выбирает подпись (`.is-selected`), drag двигает её, `+` увеличивает масштаб, стрелки поворачивают на `±15°`, undo работает | `tests/e2e/test_polaroid.py::test_polaroid_caption_default_text_select_drag_scale_and_rotate` |
| `TC-PE-002` | Вход из фотобудки и пагинация | Без фото нажать «Оформить кадр» → выбрать фото → открыть → вкладки и «Показать ещё» | Без фото редактор закрыт и видна подсказка; с фото стартовая порция 20, «Мои»/«Твои» фильтруют по отправителю, в «Все» докручивается до 74 | `tests/e2e/test_polaroid.py::test_polaroid_booth_requires_photo_and_renders_library` |
| `TC-PE-003` | Лимит, Lottie, WebM, правки и Esc | Добавить Lottie и WebM до 4 стикеров, изменить подпись, размер/поворот/удаление, undo, Esc | Анимированные стикеры рендерят canvas/video, после 4 все кнопки библиотеки disabled; undo возвращает удалённый стикер; Esc закрывает только мастерскую, фотобудка остаётся открытой | `tests/e2e/test_polaroid.py::test_polaroid_sticker_limits_animation_controls_and_escape` |
| `TC-PE-004` | Стикеры не перекрывают подпись | Добавлять стикеры разных позиций из библиотеки с включённой подписью | Ни один видимый стикер не пересекается с блоком подписи | `tests/e2e/test_polaroid.py::test_polaroid_presets_and_added_stickers_do_not_cover_caption` |
| `TC-PE-005` | Скачивание PNG и сохранение копии | Открыть мастерскую из фотобудки → «Скачать PNG» → «В галерею» | Скачан файл PNG 1080×1350; в `/api/photos` появляется ровно одна JPEG-запись 1080×1350, запросы идут без кода | `tests/e2e/test_polaroid.py::test_polaroid_download_png_1080x1350_and_save_copy_without_code` |
| `TC-PE-006` | Вход из галереи и сохранение оригинала | Загрузить фото через API → открыть галерею → «Оформить» → изменить подпись → «В галерею» → закрыть | Редактор открывается с фото карточки; после сохранения галерея показывает 2 карточки, исходное фото не изменено, у копии сохранена подпись | `tests/e2e/test_polaroid.py::test_polaroid_from_gallery_preserves_original_and_refreshes_grid` |
| `TC-PE-007` | Перетаскивание, шаблоны, бумага, свет, undo | Перетащить стикер мышью → «Назад» → шаблоны «Плёнка/Чистый/Стикеры» → бумага, fit, свет | Позиция меняется и отменяется одним undo; шаблоны управляют стикерами и лентой, стили бумаги/fit/filter применяются | `tests/e2e/test_polaroid.py::test_polaroid_drag_templates_and_undo` |
| `TC-PE-008` | Вёрстка в двух темах и размерах | 1440×900 и 390×844 в light и dark: открыть, добавить стикер, проскроллить к «Скачать PNG», закрыть | Диалог внутри viewport, полароид сохраняет 4:5, нет горизонтального переполнения, кнопки доступны | `tests/e2e/test_polaroid.py::test_polaroid_layout_both_themes_and_sizes` |

## Общие планы и галерея без кода

| ID | Что проверяем | Шаги | Ожидаемый результат | Автотест |
|---|---|---|---|---|
| `TC-PLAN-SYNC-001` | Два устройства | Две независимые browser context → избранное на первом → добавление на втором → удаление на первом → reload | Все изменения появляются на другом устройстве и сохраняются после reload | `tests/e2e/test_site.py::test_shared_plans_sync_between_two_devices` |
| `TC-PLAN-UI-001` | Выбранное место и корзина | Выбрать Даккуазы в тёмной теме на 414px | Заливка только у кнопки места, корзина прозрачная, содержимое не пересекается | `tests/e2e/test_site.py::test_favorite_plan_does_not_overlap_delete` |
| `TC-API-PLANS-001` | Версии общего состояния | GET → PUT с baseRevision 0 → GET → повторный PUT со старой версией | Данные атомарно сохраняются, revision растёт, конфликт возвращает 409 и серверное состояние | `tests/api/test_meeting_api.py::test_shared_plans_put_get_and_revision_conflict` |
