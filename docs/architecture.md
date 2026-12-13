---
title: Архитектура Countdown to Meeting
aliases:
  - Архитектура сайта встречи
tags:
  - project/countdown-to-meeting
  - documentation/architecture
created: 2026-12-13
updated: 2026-12-13
---

# Архитектура

## Общая схема

```mermaid
flowchart LR
    U[Браузер на телефоне] -->|HTTPS| CF[Cloudflare]
    CF -->|HTTPS/HTTP| N[nginx на новом VPS]
    N -->|статические файлы| S[/var/www/countdown/]
    N -->|GET /time| T[JSON с серверным временем]
    N -->|GET/POST /api/meeting| A[Python API :8090]
    A -->|чтение/запись| J[(meeting.json)]
    S -->|config.js, countdown.js, v2-midnight.html| U
```

> [!note] Cloudflare, новый VPS, VPN не затронут
> Посетитель подключается к Cloudflare, а Cloudflare — к nginx на VPS `143.246.41.175`. Это скрывает IP VPS, который у некоторых российских операторов блокируется. VPN-сервер `201.8.90.176` не тронут: на нём по-прежнему Hysteria и проброс Naive на портах `443/tcp`, `443/udp`, `8443/udp`, `9443/udp`; сайт там слушает только `80/tcp`.

## Компоненты

| Компонент | Где | Зачем |
|---|---|---|
| Cloudflare | DNS + proxy | Скрывает IP VPS, отдаёт HTTPS посетителям |
| Статический сайт | `/var/www/countdown` | HTML, CSS, JS, видео |
| nginx | `/etc/nginx/sites-available/countdown` | Отдаёт статику, проксирует API, отдаёт `/time` |
| Python API | `/opt/countdown-api/meeting_api.py` | Хранит время первого нажатия |
| systemd | `countdown-meeting.service` | Держит API запущенным |
| JSON-хранилище | `/var/lib/countdown/meeting.json` | Одна запись: epoch + UTC ISO |
| Let's Encrypt / certbot | `/etc/letsencrypt`, `/var/www/certbot` | HTTPS-сертификат origin и автопродление |
| Obsidian docs | `Projects/countdown-to-meeting/Docs` | Эта документация |

## Поток данных

```mermaid
sequenceDiagram
    participant B as Browser
    participant N as nginx
    participant A as Python API
    participant F as meeting.json

    B->>N: GET /
    N-->>B: v2-midnight.html + config.js + countdown.js
    B->>N: GET /time
    N-->>B: {"epoch": ...}
    B->>N: GET /api/meeting
    N->>A: GET /api/meeting
    A->>F: read
    A-->>N: {"epoch": null | timestamp}
    N-->>B: тот же JSON
    Note over B: Таймер считает от серверного времени
    B->>N: POST /api/meeting (после прилёта)
    N->>A: POST /api/meeting
    A->>F: write first timestamp
    A-->>N: {"epoch": ..., "iso": ...}
    N-->>B: сохранённое время
    Note over B: Финал показывает «Встретились в HH:MM»
```

## Почему так

- **Статика + один маленький API** — сайт остаётся простым, без фреймворков и сборки.
- **nginx для `/time`** — серверное время без отдельного сервиса, минимальная задержка.
- **Python stdlib для API** — никаких зависимостей, легко читать и чинить.
- **JSON-файл вместо БД** — одна запись, один пользовательский сценарий; SQLite/Postgres здесь избыточны.
- **Отдельный VPS со свободным 443** — HTTPS без SNI-роутинга и без риска уронить VPN.
- **systemd** — автозапуск и перезапуск API после падения/ребута.

## Границы ответственности

- Фронтенд отвечает за отображение и анимации.
- nginx отвечает за статику, прокси и серверное время.
- API отвечает за правило «первое нажатие после цели побеждает».
- JSON-файл — единственный источник истины для фактического времени встречи.

## Связанные документы

- [[logic|Логика работы]]
- [[implementation|Реализация]]
- [[deployment|Деплой и эксплуатация]]
