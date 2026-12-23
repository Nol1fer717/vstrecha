# vstrecha

Сайт-обратный отсчёт до встречи **1 января 2027, 06:00 MSK**.

**Живой сайт:** <https://vstrecha2027.ru/>

## Что внутри

- `countdown/` — статический сайт: HTML, CSS, чистый JavaScript. Прод-страница — `v2-midnight.html` («Полночь»).
- `countdown-api/` — небольшой API на Python stdlib: время встречи и приватная галерея фото (SQLite + файлы).
- `docs/` — документация: архитектура, логика, реализация, деплой.

## Интерактивы

- **Календарь ожидания** — 12 окошек (21–31 декабря + 1 января), открываются по серверному времени; тексты в `countdown/config.js`.
- **Фото-будка «Полароид»** — появляется на финальном экране после «Встретились»; камера/выбор фото, «Переснять» до сохранения, загрузка в приватную галерею по коду.
- **Галерея** — SQLite + файлы на сервере; время первого снимка фиксируется сервером один раз в МСК и показывается на фото и в галерее.
- **Итоги года** — свайп-история после встречи: глава про Valorant (609 матчей вместе, счёт, акты, топ персонажей Юры и Карины) и глава «Общение» (Telegram и Discord), данные в `countdown/year-results.js`.

## Локальный запуск

Открой `countdown/index.html` в браузере или подними любой статический сервер:

```bash
cd countdown
python -m http.server 8000
```

Для проверки API:

```bash
cd countdown-api
python meeting_api.py
```

## Тесты

```bash
pip install -r requirements-test.txt
playwright install chromium
pytest tests/api
pytest tests/e2e
```

- реестр тест-кейсов: `docs/test-cases.md`;
- как устроены тесты и CI/CD: `docs/testing.md`;
- workflow: `.github/workflows/ci.yml` — тесты на push/PR, деплой stage на push в `stage`.

## Деплой

Кратко: nginx отдаёт статику из `countdown/`, проксирует `/api/meeting` на Python-сервис и отдаёт `/time` с серверным временем. Подробности — в `docs/deployment.md`.

## Ветки

- `main` — production: <https://vstrecha2027.ru/> (новый VPS + Cloudflare).
- `stage` — staging: <http://201.8.90.176/> (старый VPS, порт 80).
- Фичи — в отдельных ветках, PR в `stage`, проверка, затем merge в `main`.

Подробнее: `docs/staging.md`.

## Важно

- В `countdown/config.js` зафиксирована прод-дата `2027-01-01T06:00:00+03:00`. Для локальных тестов её можно временно поменять.
- API хранит одну запись в JSON-файле; база данных не нужна.
- Пароли, SSH-ключи и токены в репозиторий не входят.
