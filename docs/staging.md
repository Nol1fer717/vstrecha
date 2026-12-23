---
title: Staging на старом VPS
aliases:
  - Staging vstrecha2027
tags:
  - project/countdown-to-meeting
  - documentation/deployment
created: 2026-12-13
updated: 2026-12-13
---

# Staging на старом VPS

## Схема

- `main` → production: <https://vstrecha2027.ru/> (новый VPS `143.246.41.175` + Cloudflare).
- `stage` → staging: <http://201.8.90.176/> (старый VPS, порт 80).
- Фичи — в отдельных ветках, PR в `stage`, проверка, затем merge в `main`.

## Почему старый VPS

- Он открывается с телефона без VPN, в отличие от IP нового VPS.
- На нём `443/tcp` занят VPN, поэтому staging работает по HTTP на `80`. При желании можно позже добавить `stage.vstrecha2027.ru` через Cloudflare (proxy → `201.8.90.176:80`).
- `meeting.json` на stage отдельный: нажатия на stage не влияют на production.

## Деплой stage

```bash
git checkout stage
scp -r countdown/* root@201.8.90.176:/var/www/countdown/
ssh root@201.8.90.176 "chown -R www-data:www-data /var/www/countdown && nginx -t && systemctl reload nginx"
```

> [!note] Сброс localStorage после релиза
> Версия сборки — это заголовок `Last-Modified` файла `countdown/build.js`, который обновляется при каждом деплое. При первом открытии сайта после релиза `countdown.js` делает `HEAD`-запрос к `build.js`, видит новую версию, очищает старые ключи `countdown*` в `localStorage` (календарь, ответы, итоги, хайлайт, фото, stage-таймер) и один раз перезагружает страницу.

Если менялся `countdown-api/`:

```bash
scp countdown-api/meeting_api.py root@201.8.90.176:/opt/countdown-api/meeting_api.py
ssh root@201.8.90.176 "systemctl restart countdown-meeting"
```

`config.js` на stage можно временно перевести на тестовую дату, чтобы проверить финальные экраны. Не мержить тестовую дату в `main`.

## Деплой production

```bash
git checkout main
scp -r countdown/* root@143.246.41.175:/var/www/countdown/
ssh root@143.246.41.175 "chown -R www-data:www-data /var/www/countdown && nginx -t && systemctl reload nginx"
```

> [!note] Сброс localStorage после релиза
> На production работает тот же механизм: `HEAD`-запрос к `countdown/build.js` читает обновлённый `Last-Modified` после деплоя и очищает старые ключи `countdown*` в `localStorage` при первом открытии сайта. На stage файлы при каждом деплое получают новое время изменения в GitHub Actions, поэтому версия там меняется автоматически.

Проверка:

```bash
curl -I https://vstrecha2027.ru/
curl -sS https://vstrecha2027.ru/time
curl -sS https://vstrecha2027.ru/api/meeting
```

## Правила

- Секреты, пароли и `credentials-*` не коммитить.
- В `main` всегда прод-дата `2027-01-01T06:00:00+03:00`.
- Stage-дата — только в `stage` или локально.
- Перед merge в `main` проверить мобильную вёрстку и финальные экраны на stage.

## Связанные документы

- [[deployment|Деплой и эксплуатация]]
- [[README|Документация: обзор]]
