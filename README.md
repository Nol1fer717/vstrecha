# vstrecha

Сайт-обратный отсчёт до встречи **1 января 2027, 06:00 MSK**.

**Живой сайт:** <https://vstrecha2027.ru/>

## Что внутри

- `countdown/` — статический сайт: HTML, CSS, чистый JavaScript. Прод-страница — `v2-midnight.html` («Полночь»).
- `countdown-api/` — небольшой API на Python stdlib. Сохраняет время первого нажатия кнопки «Встретились» в JSON-файл.
- `docs/` — документация: архитектура, логика, реализация, деплой.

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
