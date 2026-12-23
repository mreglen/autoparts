# Аудит безопасности платформы «Свой Гараж»

**Дата:** 2026-12-23
**Объём:** backend (FastAPI), frontend (React), мобильное приложение (Expo), nginx, серверная инфраструктура — по коду репозитория.
**Статус:** аудит + серверный харденинг выполнены 23.12.2026 — см. §7 «Статус исправлений».

---

## 1. Коротко

Защита в проекте уже есть и неплохая: Argon2, серверные сессии с ротацией refresh-токенов, двухуровневый rate-limit, проверка вебхуков, шифрование секретов интеграций, грамотный nginx-конфиг с TLS 1.2/1.3 и security-заголовками.

**Главная проблема — цепочка XSS → захват аккаунта → RCE на сервере:**

```
Загрузка .svg/.html через uploads (разрешено)
        +
nginx отдаёт /uploads/ без nosniff (add_header не наследуется)
        +
токены в localStorage (access + refresh на 365 дней)
        =
скрипт крадёт токен любого, кто открыл ссылку.
Админский токен → POST /api/admin/deploy-update → sudo update = RCE.
```

Второй серьёзный пробел — **IP-vhost** (`https://195.24.65.251`) обходит все nginx rate-limit'ы и security-заголовки.

---

## 2. Что уже защищено

| Слой | Что сделано | Где |
|------|-------------|-----|
| Пароли | Argon2id | `backend/app/core/security.py` |
| Сессии | JWT + `user_sessions` в БД, session_token в токене, ротация refresh, SHA-256 хэш refresh в БД | `backend/app/core/auth.py` |
| Брутфорс | 40 попыток/15 мин на пару логин+IP; лимиты на register/password | `backend/app/routers/auth.py:74` |
| Rate limit | Redis fixed-window middleware + nginx `limit_req` зоны | `backend/app/middleware/rate_limit_middleware.py`, `docs/nginx/http-ddos-limits.conf` |
| Вебхуки | ЮKassa — статус перечитывается из API; Telegram — secret_token через compare_digest; Avito — webhook secret | `new_parts_payment_service.py:437`, `telegram_invoice_webhook.py:37` |
| Internal API | prerender/page-check — токен + `internal` + `deny all` | `app/core/internal_access.py`, `svoygarage.conf:487` |
| CORS | Белый список из env; `/docs` выключен на проде | `main.py:532-549`, `config.py:154` |
| Секреты | Fernet-шифрование в БД (Avito, Yandex, Google, Laximo, OpenRouter); `.env` в .gitignore | `config.py:42-75` |
| Path traversal | `/media/{path}` — resolve + проверка parents | `main.py:1191` |
| MCP | Bearer-авторизация `McpTokenVerifier` | `app/mcp_server/server.py:67` |
| Админка | `get_current_admin_user` на всех admin-эндпоинтах, аудит-лог действий | `auth.py:237` |
| Мобильное | Токены в expo-secure-store (Keychain/Keystore) | `mobile/app/shared/auth/tokenStore.ts` |
| Nginx | TLS 1.2/1.3, HSTS, nosniff, X-Frame-Options, microcache, закрытые dotfiles | `docs/nginx/svoygarage.conf` |
| Сервер | UFW, fail2ban (задокументировано), SSH по ключу | `docs/ops/ddos-protection.md` |

---

## 3. Уязвимости

### 🔴 Критично

#### 3.1 Stored XSS через загрузку файлов

**Что:** три эндпоинта позволяют загрузить исполняемый контент:

| Эндпоинт | Проблема | Файл |
|----------|----------|------|
| `POST /upload/photo`, `/upload/video` | `.svg` в списке разрешённых расширений | `upload.py:121` |
| `POST /purchases/returns/{id}/attachments` | `content_type=image/*` пропускает `image/svg+xml`, расширение из имени файла | `order_returns.py:143-154` |
| `POST /chats/{id}/messages/upload-media` | расширение берётся из `file.filename` без проверки → `x.html`, `x.svg` | `chats.py:684-689` |

**Почему срабатывает:** nginx отдаёт `uploads/` через `location ^~ /server/uploads/` и `/uploads/` (`svoygarage.conf:542,842`). В этих location есть свой `add_header Cache-Control` → по правилам nginx **все server-level заголовки (nosniff, X-Frame-Options, HSTS) не наследуются**. SVG отдаётся как `image/svg+xml` → JS исполняется в origin `svoygarage.ru`.

**Итог:** скрипт читает `localStorage.token`/`refresh_token` → захват любого аккаунта, включая админа → `POST /api/admin/deploy-update` запускает `sudo update` → выполнение кода на сервере.

#### 3.2 Path traversal через `organization_id` в upload

`upload.py:160,327`: `temp_dir = os.path.join("uploads", "temp", organization_id)` — `organization_id` берётся из запроса как свободная строка. Проверки принадлежности организации нет.

- `../../` → запись файла в произвольную директорию (имя — uuid, расширение контролирует атакующий).
- IDOR: можно грузить в чужие org-папки.

Для сравнения, в `drom_integration.py:609` есть `_ensure_org_access` — здесь его нет.

#### 3.3 IP-vhost обходит все лимиты

`svoygarage.conf:863-960`: server-блок `server_name 195.24.65.251` проксирует `/server/api/` **без `limit_req`, `limit_conn`, security-заголовков и deny-правил** для prerender. Прямой запрос на IP обходит rate-limiting nginx (брутфорс, скраппинг) и не получает защитные заголовки.

### 🟠 Высоко

#### 3.4 Токены в localStorage + JWT в URL WebSocket

- `apiClient.js:103-122` — access и refresh (365 дней!) в `localStorage` → любая XSS = угнанная сессия на год.
- `websocket.py:339` — токен передаётся `?token=` в URL → попадает в access-логи nginx и историю браузера.

#### 3.5 Пароль открытым текстом на email

`send_welcome_email(..., password=data.password)` — `auth.py:289-295, 543-549`, шаблон `email.py:146`. Пароль навсегда в почтовом ящике.
Попутный баг: в `register/confirm` передаётся `pending.password`, которого нет в модели `PendingUser` — вероятно AttributeError/500.

#### 3.6 Смена пароля/email не отзывает сессии

`change_password` (`auth.py:397`) меняет хэш, но все активные сессии и refresh-токены остаются живы. Угнанная сессия переживает смену пароля.
То же при смене email через `PUT /users/me` (`users.py:47-57`) — и сам email меняется без подтверждения паролем.

### 🟡 Средне

| # | Проблема | Где | Риск |
|---|----------|-----|------|
| 3.7 | Пароль мин. 6 символов, нет 2FA — даже для админов (деплой = RCE) | `auth.py:403` | Брутфорс/утечка пароля админа = сервер |
| 3.8 | Self-registration продавца: `is_seller` → org + `is_director` без модерации | `auth.py:480-501` | Фейковые витрины |
| 3.9 | Код верификации 6 цифр; в флоу `verify-code→complete` срок действия не проверяется | `email.py:123`, `auth.py:448-460` | Старые коды живут вечно |
| 3.10 | User enumeration: «пользователь не найден/уже существует» | `auth.py:427,615` | Раскрытие базы email |
| 3.11 | Детали ошибок сливают пути ФС (`{str(e)}` в HTTP-ответ) | `upload.py:192,371` | Info disclosure |
| 3.12 | `refresh_expires_at` = 365 дней | `config.py:10` | Долгоживущие угнанные сессии |
| 3.13 | `/caldav/` (Radicale htpasswd) без rate-limit | `svoygarage.conf:743` | Брутфорс паролей CalDAV |
| 3.14 | Нет CSP-заголовка | `svoygarage.conf` | Нет defence-in-depth от XSS |
| 3.15 | Бэкапы только weekly и на том же сервере | `config.py:170` | RPO 7 дней, копии не offsite |
| 3.16 | `passlib` импортирован, не используется | `auth.py:3` | Мёртвая зависимость |
| 3.17 | Temp-файлы в `uploads/temp/` публичны до обработки | `main.py:1184` | Сырые оригиналы доступны по URL |

### ⚪ Низко

- `get_current_user` пропускает проверку сессии, если `session_token` отсутствует в JWT — старые/«внесессионные» токены не отзываются до `exp` (`auth.py:205`).
- `UserUpdate.password` тихо игнорируется (нет колонки `password`) — пользователь думает, что сменил пароль (`users.py:53`, `schemas/user.py:35`).
- `mass-set` по `UserUpdate` — ролей нет, привилегий не поднять (проверено: `is_service_executor` не колонка User, реальный флаг на `OrganizationEmployee`), но email меняется без пароля — см. 3.6.
- Таймаут/entropy кодов сброса — 6 цифр + 5 попыток/час — приемлемо, но можно перейти на одноразовые ссылки.
- `eventlet`/`gevent` в requirements — вероятно мёртвые зависимости.
- SSRF-поверхность минимальна: `requests.get(feed_url)` — host_url задаёт только админ (`yandex_feeds.py:713`).

---

## 4. Что проверить руками на сервере (по коду не видно)

Проверено 23.12.2026 по SSH:

- [x] `redis.conf` — Redis слушает `127.0.0.1`/`::1` + `requirepass` задан. ОК.
- [x] `sudo ufw status` — активен; снаружи открыты только 22/80/443/2086 (nginx+ssh+marzban-sub) и 8443/2053/2083 (xray). Конфликт `9001 DENY` vs `9001/tcp ALLOW` устранён (ALLOW удалён — на порту ничего не слушает).
- [x] `fail2ban-client status` — jails `nginx-req-limit` + `sshd` активны (833 бана на момент аудита).
- [x] `SECRET_KEY` — длинный случайный, не дефолт.
- [x] Права на uploads — `fast:fast 755`, www-data писать не может.
- [x] `unattended-upgrades` — установлен и включён; `apt upgrade` прогнан (~310 пакетов, остался 1 fwupd; pending reboot по libc6/apparmor/dbus).
- [x] `*_CREDENTIALS_SECRET` — `YANDEX_CREDENTIALS_SECRET`, `YANDEX_YOOKASSA_SECRET` заданы.
- [x] PostgreSQL — `listen_addresses='localhost'`; pg_hba: local peer + `127.0.0.1/32` + `::1/128` scram-sha-256 (было `0.0.0.0/0 md5` — БД с паролем была доступна всем, держалась только на UFW).

---

## 5. План исправлений (по приоритету)

### Срочно (закрывает цепочку XSS→RCE)

1. **Uploads — убрать исполняемый контент:**
   - `upload.py`: убрать `.svg` из allowed_extensions.
   - `order_returns.py`: белый список расширений `{.jpg,.jpeg,.png,.webp,.gif}` + проверка по сигнатуре файла, не только content_type.
   - `chats.py`: белый список расширений на каждый media_type; `.html`, `.svg`, `.htm` запретить всегда.
2. **Nginx — вернуть заголовки на uploads:**
   ```nginx
   location ^~ /server/uploads/ {
       alias /home/fast/autoparts/backend/uploads/;
       add_header X-Content-Type-Options "nosniff" always;
       add_header Content-Disposition "attachment";  # для всех, кроме image/video — см. ниже
       # либо: отдавать attachment только для .svg/.html/.txt
   }
   ```
   Лучше — вынести uploads на отдельный поддомен `static.svoygarage.ru` (тогда XSS в нём не добирается до кук/токенов основного домена).
3. **IP-vhost:** заменить содержимое на `return 444;` (или редирект на домен) — закрывает обход лимитов.
4. **`upload.py` organization_id:** использовать только `current_user.organization_id`; если параметр передан — проверять совпадение и sanitize `^[a-zA-Z0-9_-]+$`.

### Следом

5. **Сессии:** при смене пароля — деактивировать все `user_sessions` кроме текущей; при смене email — все. Убрать пароль из welcome-письма. `REFRESH_TOKEN_EXPIRE_DAYS` → 30–90.
6. **Токены:** перевести веб на HttpOnly+Secure+SameSite=Lax cookie (CSRF закрывается SameSite); WS-токен из `?token=` → `Sec-WebSocket-Protocol`.
7. **2FA (TOTP) для `is_admin`** — одна утечка пароля сейчас = деплой-доступ к серверу.
8. **CSP** заголовок + `Cache-Control: no-store` на авторизованных JSON.
9. Парольная политика ≥8–10 символов; проверка email при смене через код.
10. Оффсайт-бэкапы (object storage / другой хост), шифрование архивов.

### На потом

- Rate-limit на `/caldav/`; истечение verification-кодов во всех флоу; убрать user enumeration («если email существует — код отправлен»); sanitize `organization_id` везде где используется в путях; Cloudflare/anti-DDoS у провайдера для L3/L4 (в `ddos-protection.md` честно отмечено: гигабитные атаки приложением не остановить).
- Чистка: удалить `passlib` импорт, прибрать `print()`-дебаг в upload.py (сливает пути в stdout-логи).

---

## 6. Примечания

- Зависимости свежие: `fastapi 0.121.2`, `starlette 0.49.3`, `pillow 12.1.1`, `python-jose 3.5.0`, `requests 2.32.5` — известных критичных CVE на этот срез нет. Периодически прогонять `pip-audit` / `npm audit` в CI.
- Архитектурно хорошие решения: админские deploy/backup/MCP-эндпоинты все за `get_current_admin_user` + аудит; секреты интеграций в БД зашифрованы; webhook-флоу не доверяет payload.
- Главный структурный риск — не отсутствие защиты, а **пробелы на стыках**: uploads-nginx-location без заголовков, IP-vhost без лимитов, org_id без проверки владения. Это типичные «дыры между слоями», а не слабая криптография.

---

## 7. Статус исправлений (23.12.2026)

### ✅ Сделано (серверный харденинг по SSH)

| Пункт | Что сделано | Проверка |
|---|---|---|
| **3.3 IP-vhost** | Весь блок `server_name 195.24.65.251` → `return 444` (TLS-handshake остаётся, контент не отдаётся) | `curl https://195.24.65.251/...` → connection closed |
| **Заголовки на uploads и SPA** (часть 3.1) | Сниппет `/etc/nginx/snippets/svoygarage-security-headers.conf` include'ится server-level + во все 21 location со своим `add_header` | `/index.html`, `/server/uploads/...` теперь отдают HSTS/nosniff/XFO (проверено curl) |
| **XSS через uploads** (часть 3.1) | `if ($uri ~* \.(svg\|html?\|xml\|xhtml\|js\|mjs\|php\d?\|phtml\|shtml\|wasm)$) → 403` в `/server/uploads/` и `/uploads/` — исполняемый контент не отдаётся даже если загружен | `curl .../x.svg` → 403; обычная картинка → 200 |
| **`:80` без редиректа** | Новый server-block `svoygarage.ru:80` = ACME webroot + 301→https; `default` site = ACME + `return 444` (больше не отдаёт заглушку nginx) | `http://svoygarage.ru/x` → 301; `http://<ip>` → 444 |
| **`/caldav/` без лимита** | `limit_req zone=sg_api_heavy burst=20` — защита htpasswd Radicale от брутфорса | — |
| **Postgres `0.0.0.0`** | `listen_addresses='localhost'`; pg_hba → local peer + `127.0.0.1/32` + `::1/128` scram-sha-256 | `ss -tlnp`: 5432 только localhost |
| **UFW-конфликт** | Удалены мёртвые `ALLOW 9001/tcp` (v4+v6); остались DENY 9000/9001/6379 | `ufw status numbered` |
| **OS-патчи** | `unattended-upgrades` установлен+включён; `apt upgrade` прогнан (остался 1 fwupd) | — |
| **Синк репо↔сервер** | `/sub/` (Marzban Happ) перенесён из живого конфига в `docs/nginx/svoygarage.conf`; `/tv/` и apk-upload блоки из репо применены на сервер; `update.sh` теперь копирует security-headers сниппет при `--nginx` | `nginx -t` OK, `/sub/` → 404 от Marzban (прокси жив) |
| Снапшоты/откат | `/root/sec-backup-*` + `sites-available/svoygarage.bak.sec-hardening-20261223` | — |

### ⏳ Осталось из срочного (нужны правки кода — отдельной итерацией)

- **3.1 (backend):** убрать `.svg` из `upload.py` allowed_extensions; белые списки расширений в `order_returns.py`/`chats.py`. Nginx-уровень дыру уже закрыл, но backend-валидация нужна как defence-in-depth.
- **3.2 Path traversal `organization_id`** в `upload.py` — открыт.

### ⏳ Из плана «Следом» / «На потом» — не делалось (по решению пользователя: без крупных изменений)

- Отзыв сессий при смене пароля/email; убрать пароль из welcome-письма; `REFRESH_TOKEN_EXPIRE_DAYS` → 30–90.
- Токены → HttpOnly-cookie; WS-токен из `?token=` → subprotocol; CSP; 2FA для админов.
- Оффсайт-бэкапы; истечение verification-кодов; user enumeration; удаление `passlib`.
- SSH (`PermitRootLogin yes` + `PasswordAuthentication yes`) — **осознанно не трогали по решению пользователя**; риск частично смягчён fail2ban (jail sshd активен).
- `AVITO_WEBHOOK_SECRET` не задан → эндпоинт отвечает 503 (безопасно; при включении интеграции задать секрет).
- Pending reboot после `apt upgrade` (libc6/apparmor/dbus) — согласовать окно.
