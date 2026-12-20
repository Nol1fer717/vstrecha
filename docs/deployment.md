---
title: Деплой и эксплуатация Countdown to Meeting
aliases:
  - VPS сайта встречи
tags:
  - project/countdown-to-meeting
  - documentation/deployment
created: 2026-12-13
updated: 2026-12-13
---

# Деплой и эксплуатация

> [!danger] Секреты
> Пароли, SSH-ключи и токены здесь не хранятся. Доступ к VPS — отдельно. Эта заметка может синхронизироваться через Obsidian.

## Серверы

### Новый VPS (актуально)

- ОС: Ubuntu 24.04
- Публичный адрес: `143.246.41.175`
- Сайт: <https://vstrecha2027.ru/> (Cloudflare)
- Запасной вход: <https://143-246-41-175.sslip.io/>, <http://143.246.41.175/>
- nginx слушает `80/tcp` и `443/tcp`
- UFW открывает только `22`, `80`, `443`
- 1 vCPU / 1 ГБ RAM / 96 ГБ, swap 1 ГБ
- Сертификат: Let's Encrypt, автопродление через `certbot.timer`

### Старый VPS (VPN, 201.8.90.176)

- ОС: Ubuntu 24.04
- Публичный адрес: `201.8.90.176`
- Сайт: <http://201.8.90.176/>
- nginx слушает `80/tcp`
- VPN-сервисы на `443/tcp`, `443/udp`, `8443/udp`, `9443/udp` **не трогать**

## Куда что положено

Пути одинаковые на обоих VPS; на новом дополнительно есть certbot.

| Что | Путь |
|---|---|
| Статика сайта | `/var/www/countdown` |
| Конфиг nginx | `/etc/nginx/sites-available/countdown` |
| Симлинк nginx | `/etc/nginx/sites-enabled/countdown` |
| API | `/opt/countdown-api/meeting_api.py` |
| systemd unit | `/etc/systemd/system/countdown-meeting.service` |
| Время нажатия | `/var/lib/countdown/meeting.json` |
| Секреты API (код галереи, stage-флаги) | `/etc/countdown/photo.env`, `chmod 600` (в git не хранится) |
| ACME challenge | `/var/www/certbot/.well-known/acme-challenge/` |
| Сертификат | `/etc/letsencrypt/live/143-246-41-175.sslip.io/` |
| Логи API | `journalctl -u countdown-meeting` |

## Обновление статики

Локально (новый VPS):

```powershell
scp -r "C:\Users\yura\Documents\VPN_server_kit_for_friend\countdown\*" root@143.246.41.175:/var/www/countdown/
```

Старый VPN-сервер (только если нужно оставить его как зеркало):

```powershell
scp -r "C:\Users\yura\Documents\VPN_server_kit_for_friend\countdown\*" root@201.8.90.176:/var/www/countdown/
```

На сервере:

```bash
chown -R www-data:www-data /var/www/countdown
nginx -t
systemctl reload nginx
```

> [!warning] Не заливай локальный `config.js` с тестовой датой
> На сервере должна остаться цель `2027-01-01T06:00:00+03:00`. Локально сейчас может стоять тестовая `2026-12-13T00:00:00+03:00`.

## API: первый деплой

```bash
install -d -o root -g root -m 0755 /opt/countdown-api
install -d -o www-data -g www-data -m 0750 /var/lib/countdown

# загрузить meeting_api.py и countdown-meeting.service
systemctl daemon-reload
systemctl enable --now countdown-meeting
systemctl status countdown-meeting --no-pager
```

## nginx

Активный конфиг:

```nginx
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;

    root /var/www/countdown;
    index v2-midnight.html;

    charset utf-8;
    server_tokens off;

    add_header X-Robots-Tag "noindex, nofollow" always;
    add_header Referrer-Policy "no-referrer" always;

    location ^~ /api/ {
        client_max_body_size 8m;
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

    location = /config.js {
        add_header Cache-Control "no-store, no-cache, must-revalidate";
        add_header X-Robots-Tag "noindex, nofollow" always;
        try_files $uri =404;
    }

    location / {
        add_header Cache-Control "no-store" always;
        try_files $uri $uri/ =404;
    }
}
```

Проверка:

```bash
nginx -t
systemctl reload nginx
curl -sS http://127.0.0.1/time
curl -sS http://127.0.0.1/api/meeting
```

> [!tip] Если `/time` внезапно отдаёт 404
> Проверь `nginx -T` и сделай `systemctl restart nginx`. В одном из деплоев reload не подхватил новый location, помог restart.

### HTTPS на новом VPS

На новом VPS конфиг состоит из трёх `server`-блоков:

1. `:80` `default_server` — статика, API, `/time`, ACME; запасной вход по IP.
2. `:80` для `143-246-41-175.sslip.io` — ACME и `301` на HTTPS.
3. `:443` — тот же сайт, API и `/time`, сертификат Let's Encrypt.

Ключевые строки:

```nginx
ssl_certificate /etc/letsencrypt/live/143-246-41-175.sslip.io/fullchain.pem;
ssl_certificate_key /etc/letsencrypt/live/143-246-41-175.sslip.io/privkey.pem;
```

Выпуск и продление:

```bash
ufw allow 443/tcp
certbot certonly --webroot -w /var/www/certbot \
  -d 143-246-41-175.sslip.io \
  --non-interactive --agree-tos --register-unsafely-without-email
systemctl list-timers certbot.timer
certbot renew --dry-run
```

Проверка:

```bash
curl -I https://143-246-41-175.sslip.io/
curl -sS https://143-246-41-175.sslip.io/time
curl -sS https://143-246-41-175.sslip.io/api/meeting
```

> [!warning] 443 в UFW
> Если HTTPS не открывается снаружи, а локально работает — проверь `ufw status`. В первом деплое `443/tcp` не был открыт, и HTTPS не отвечал.

## Проверка API

До цели:

```bash
curl -sS http://127.0.0.1/api/meeting
# {"epoch": null}

curl -sS -X POST http://127.0.0.1/api/meeting
# 403 {"error": "too_early", "target": 1798772400.0}
```

После цели первый POST сохраняет время, повторный возвращает то же самое.

## Сброс времени встречи

Только если нужно перетестировать:

```bash
rm -f /var/lib/countdown/meeting.json /var/lib/countdown/meeting.json.tmp
curl -sS http://127.0.0.1/api/meeting
# {"epoch": null}
```

## Изменение даты встречи

Нужно поменять в двух местах:

1. `countdown/config.js` → `targetISO`
2. `/etc/systemd/system/countdown-meeting.service` → `Environment=TARGET_ISO=...`

Затем:

```bash
systemctl daemon-reload
systemctl restart countdown-meeting
nginx -t && systemctl reload nginx
```

## Диагностика

| Симптом | Что смотреть |
|---|---|
| Сайт 404 | `ls /var/www/countdown`, `nginx -T` |
| `/time` 404 | location в active config, restart nginx |
| `/api/meeting` 502 | `systemctl status countdown-meeting`, `journalctl -u countdown-meeting` |
| POST 403 | Это нормально до цели |
| Время не сохраняется | API, права на `/var/lib/countdown`, `meeting.json` |
| Таймер врёт | `/time`, device clock fallback, системное время сервера |
| План не открывается | JS-ошибка в консоли, `data-plan-open`, `showPlan` |
| Видео чёрное | первый кадр, кэш, `assets/final.mp4` |
| HTTPS не открывается | `ufw status`, `ss -tlnp \| grep 443`, срок сертификата |
| Домен не резолвится | DNS у регистратора, `dig @8.8.8.8`, блокировка у провайдера |

## Логи

```bash
journalctl -u countdown-meeting -n 50 --no-pager
tail -n 50 /var/log/nginx/error.log
tail -n 50 /var/log/nginx/access.log
```

## Домен и HTTPS

### Основной вход

- <https://vstrecha2027.ru/> — Cloudflare, HTTPS.
- <https://143-246-41-175.sslip.io/> — временный/запасной, Let's Encrypt до 13.03.2027, продлевается автоматически.
- <http://143.246.41.175/> — запасной вход без HTTPS.
- `sslip.io` не входит в Public Suffix List, поэтому это только запасной вариант: лимиты Let's Encrypt общие, имя некрасивое.

### Домен vstrecha2027.ru (Cloudflare)

- Домен: `vstrecha2027.ru`, зона активна в Cloudflare (Free).
- NS: `ivan.ns.cloudflare.com`, `margaret.ns.cloudflare.com`.
- A-записи: `@` и `www` → `143.246.41.175`, **Proxied** (оранжевое облако).
- SSL/TLS: **Full** — посетитель идёт по HTTPS к Cloudflare, Cloudflare — по HTTPS к origin.
- Публичный DNS отдаёт IP Cloudflare (`188.114.96.3`, `188.114.97.3`, `104.21.0.188`, `172.67.128.52`), а не IP VPS.
- Причина: IP нового VPS `143.246.41.175` блокируется у некоторых российских операторов; Cloudflare скрывает origin.
- Проверка: `curl -I https://vstrecha2027.ru/` → `200`, `server: cloudflare`; `/time` и `/api/meeting` работают.
- Старый `201.8.90.176` пока отдаёт копию; после проверки перенаправить на домен, чтобы время нажатия не писалась в два места.

### Почему не freemyip

`freemyip.com` и все его поддомены не резолвятся через DNS российских провайдеров (SERVFAIL); через `8.8.8.8` резолвятся. Запись `dovstrechi.freemyip.com` технически указывает на новый VPS, но как основной адрес не используется.

### Старый VPN-сервер

На `201.8.90.176` порты `443/tcp`, `443/udp`, `8443/udp`, `9443/udp` заняты VPN. Сайт там слушает только `80/tcp`; HTTPS на нём не настраиваем.

## Интерактивы: календарь и фото-будка

### Календарь ожидания

- Контент: `countdown/config.js` → `calendar[]` (12 дверей: 21–31 декабря + 1 января).
- Окошки открываются по серверному времени; последняя дверь — в `2027-01-01T06:00:00+03:00`.
- Preview на stage: `http://201.8.90.176/?preview=calendar&calendar=all` (все двери открыты для просмотра).
- Обычный вход: `http://201.8.90.176/` → кнопка «Календарь ожидания».

### Фото-будка и галерея

- Кнопка «Фото-будка» на финальном экране (после «Встретились»); выбран вариант «Полароид».
- На HTTPS камера открывается через `getUserMedia`; на HTTP (stage) — нативный выбор фото через `capture="user"`.
- «Переснять» доступно до сохранения; загрузка идёт только по кнопке «Сохранить» и требует код галереи.
- API:
  - `GET /api/photos` — список фото и `first_shot`;
  - `POST /api/photos` — сохранить фото (JSON data URL, JPEG/PNG, до 4 МБ);
  - `GET /api/photos/<id>` — файл фото;
  - `DELETE /api/photos/<id>` — удалить фото;
  - все запросы требуют заголовок `X-Photo-Code`.
- Хранилище: SQLite `/var/lib/countdown/photos.db` + файлы `/var/lib/countdown/photos/`.
- `first_shot_epoch` / `first_shot_at` фиксируются сервером **один раз** при сохранении первого фото (МСК, `+03:00`) и дальше не меняются. Подпись на полароиде и в галерее берёт именно это время; у каждого фото также хранится свой `created_at`.
- Секретный код: `/etc/countdown/photo.env` (`PHOTO_CODE=...`), `chmod 600`; в git не хранится. В unit только `EnvironmentFile=-/etc/countdown/photo.env`.
- Nginx: `client_max_body_size 8m;` и проксирование `location ^~ /api/`.
- Preview на stage: `http://201.8.90.176/?preview=photo`, `?preview=final`, `?preview=gallery`.
- Код для stage и production разный и задаётся в `/etc/countdown/photo.env` на соответствующем сервере; на production в этом файле только `PHOTO_CODE` (без `ALLOW_EARLY` и `STAGE_RESET_ENABLED`).

## Локальные превью

- `countdown/iphone-preview.html`
- `countdown/oneplus-preview.html`
- `countdown/phones-final.html`

Это только для проверки вёрстки, на сервер их не нужно заливать.

## Связанные документы

- [[architecture|Архитектура]]
- [[logic|Логика работы]]
- [[implementation|Реализация]]
- [[content|Контент и тексты]]
