# Devin: памятка по проекту «Свой Гараж»

Этот файл — долгосрочная память для Devin. Здесь собраны команды, соглашения, критичная бизнес-логика и правила безопасности, специфичные для проекта. Если в процессе работы выясняется что-то важное и постоянное, дополняй этот файл.

## 1. Общие сведения

- **Название:** Свой Гараж
- **Репозиторий:** `C:\Users\khram\OneDrive\Рабочий стол\autoparts`
- **Git remote:** `https://github.com/mreglen/autoparts.git`
- **Текущая ветка:** `celery_update`
- **Стек:** React SPA + FastAPI + PostgreSQL + Redis + Celery
- **Продакшен:** `https://svoygarage.ru`
- **Публичный API путь:** `https://svoygarage.ru/server/api`
- **Backend внутри:** `127.0.0.1:8080`

## 2. Структура проекта

```text
autoparts/
├── backend/                 # FastAPI + SQLAlchemy + Pydantic + Alembic
│   ├── app/
│   │   ├── main.py          # точка входа, schema patches
│   │   ├── models/          # SQLAlchemy модели
│   │   ├── routers/         # FastAPI endpoints
│   │   ├── services/        # бизнес-логика
│   │   ├── schemas/         # Pydantic-схемы
│   │   ├── utils/           # утилиты и хелперы
│   │   ├── db/              # database.py, schema_patches.py
│   │   └── celery_app.py    # Celery
│   ├── requirements.txt
│   └── .env.example
├── frontend/my-autoparts/   # React 19, Redux Toolkit, React Router 7, Tailwind
│   ├── src/
│   │   ├── pages/           # страницы
│   │   ├── components/      # компоненты
│   │   ├── redux/           # store/slices
│   │   ├── hooks/           # кастомные хуки
│   │   └── utils/           # хелперы
│   ├── package.json
│   └── .env.example
├── scripts/
│   ├── deploy/update.sh     # единый production deploy
│   └── devin-guard.ps1      # PreToolUse-хук: блокирует деструктивные команды
├── .devin/
│   ├── config.json          # permissions (allow/ask/deny)
│   ├── hooks.v1.json        # lifecycle-хуки
│   ├── mcp_config.local.json # MCP-серверы (gitignored, ключи)
│   └── skills/              # /deploy, /verify, /review, /new-endpoint, /new-autoservice-page
└── docs/ops/                # systemd units, nginx, pgbouncer, backup
```

## 3. Локальный запуск

### 3.1 Подготовка окружения

```bash
cp backend/.env.example backend/.env
cp frontend/my-autoparts/.env.example frontend/my-autoparts/.env
```

Отредактируй `backend/.env` и `frontend/my-autoparts/.env` локальными значениями.

### 3.2 Backend

```bash
cd backend
python -m venv venv
# Windows PowerShell:
.\venv\Scripts\Activate.ps1
# Linux/macOS:
# source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8080
```

### 3.3 Celery worker

```bash
cd backend
# Windows: activate venv
.\venv\Scripts\Activate.ps1
celery -A app.celery_app worker --loglevel=info
```

### 3.4 Frontend

```bash
cd frontend/my-autoparts
npm ci
npm start
```

- Frontend: `http://localhost:3000`
- API: `http://127.0.0.1:8080`

## 4. Тестирование и сборка

### Backend

```bash
cd backend
python -m unittest tests.test_backup_service        # пример
python -m unittest tests.<module>
```

### Frontend

Сборщик — **Vite 7** (миграция с CRA/react-scripts). Тесты — **Vitest** (jsdom, `jest.`→`vi.`).

```bash
cd frontend/my-autoparts
npm test            # vitest run (watch: npm run test:watch)
npm run build       # vite build → build/ + inject-sw-precache
npm start           # vite dev на :3000
```

Особенности конфига (`vite.config.js`):

- JSX живёт в `.js`-файлах — esbuild настроен `loader: 'jsx'` для `src/**/*.js(x)`, переименование в `.jsx` не требуется.
- Env-переменные: `VITE_API_BASE_URL`, `VITE_BACKEND_BASE_URL`, `VITE_SENTRY_DSN` (через `import.meta.env.*`, НЕ `process.env`).
- `build.outDir: 'build'` — деплой rsync'ит `build/` в `/var/www/my-autoparts` без изменений путей.
- `build.sourcemap: true` — deploy-скрипт грепает `assets/*.js.map` для проверки чанков.
- На сервере требуется Node ≥20 — `update.sh` сам ставит Node 22 через `ensure_nodejs()`.

Сборка может завершаться с предупреждениями (stale Browserslist и т.п.) — не ошибки, если exit 0.

### E2E

```bash
cd frontend/my-autoparts
npx playwright test
```

## 5. Деплой

### 5.1 Инфраструктура

- **Сервер:** `/home/fast/autoparts`
- **Backend venv:** `/home/fast/autoparts/backend/venv`
- **Frontend build:** `/var/www/my-autoparts`
- **Backend сервис:** `kroan.service`
- **Celery сервис:** `celery.service`
- **Unit Gunicorn:** `docs/ops/kroan.service`

### 5.2 Production update

Запускать только от root, только после коммита и пуша в текущую ветку, и только по явному запросу пользователя.

```bash
sudo update
```

`update` — это `/usr/local/bin/update`, синхронизируемый из `scripts/deploy/update.sh`.

Доступные опции:

```text
--frontend-only  Только git pull + сборка/выкладка frontend
--backend-only   Только git pull + pip + перезапуск kroan/celery
--skip-frontend  Не собирать frontend
--skip-backend   Не перезапускать kroan/celery
--rollback       Откат к предыдущему успешному SHA
--nginx          Обновить nginx-конфиги из репозитория и reload nginx
```

### 5.3 Что делает update

1. `git fetch origin <branch>` + `git reset --hard origin/<branch>` + `git clean -fd`.
2. Сохраняет `backend/.env` и `frontend/.env`, остальное локальное сбрасывается.
3. `pip install -r requirements.txt` (если изменился requirements).
4. `npm ci` + `npm run build` и rsync в `/var/www/my-autoparts`.
5. `systemctl restart kroan.service`, затем `celery.service`.
6. Health-checks через curl, проверка gunicorn/pgbouncer/nginx.

### 5.4 Проверка после деплоя

- Открыть `https://svoygarage.ru` и нажать `Ctrl+F5`.
- `systemctl is-active kroan.service`
- `systemctl is-active celery.service`
- `curl -s -o /dev/null -w '%{http_code}' https://svoygarage.ru/server/api/auth/public-site-config`

### 5.5 Сборка мобильного APK

- В админке `/admin-settings` → «Приложение» → «Сборка APK» запускается удалённая сборка через EAS Build (`POST /admin/mobile-app/build/start`, статус `GET /admin/mobile-app/build/status`).
- Джоб: `backend/app/services/mobile_app_build_service.py` → `scripts/mobile/eas_build_apk.py` (EAS-профиль `apk` в `mobile/app/eas.json`, internal distribution + autoIncrement versionCode). State/лог: `backend/var/mobile-app-build-job.json`, `mobile-app-build.log`.
- Готовый APK кладётся в `frontend/my-autoparts/public/downloads/` (переживает деплои — `*.apk` в `.gitignore`, `git clean -fd` его не трогает) и зеркалится в `/var/www/my-autoparts/downloads/` для мгновенной отдачи; `site_settings.mobile_apk_*` обновляются автоматически → `/api/mobile/meta` отдаёт новую версию.
- Требуется `EXPO_TOKEN` в `backend/.env` (update.sh сам дописывает его при `sudo EXPO_TOKEN=... update`). EAS собирает код из репозитория — перед сборкой увеличить `version` в `mobile/app/app.json`, закоммитить и задеплоить.
- Локальная Windows-сборка APK — `powershell -File mobile\build-apk.ps1 [-Bump]` (зеркалит исходники в `C:\s`, Gradle + keystore из `mobile/keys/`). Нюансы (выяснено 15.12.2026 при сборке 1.0.11):
  - После добавления новых нативных зависимостей обязательно `npm ci` в `C:\s` перед сборкой (robocopy исключает node_modules; autolinking Expo подхватывает пакеты из свежих node_modules при gradle-сборке).
  - Скрипт не делает `expo prebuild` — использует готовый `C:\s\android`; обычные expo-пакеты без config-plugin'ов подхватываются автолинкингом.
  - Полный цикл после долгого перерыва (выяснено 21.12.2026, 1.0.19): robocopy-синк → `npm ci` в `C:\s` → `npx expo prebuild --platform android --clean --no-install` (CI=1) → создать `C:\s\android\local.properties` (`sdk.dir=C\:\\Users\\khram\\AppData\\Local\\Android\\Sdk`, prebuild --clean его удаляет) → `build-apk.ps1`. Без prebuild в APK не попадают виджеты/expo-updates/новые плагины. Логи писать в `C:\s\*.log` (в корень `C:\` писать нельзя).
  - `build-apk.ps1` исключает из robocopy только корневые `node_modules/android/...` по полному пути (раньше имя `android` вырезало `src/widgets/android`), а versionCode после свежего prebuild берёт не меньше major*10000+minor*100+patch (1.0.19 → 10019), иначе APK не обновится поверх установленного.
  - Сборка идёт ~20-25 минут; запускать с логом в файл (`Start-Process -RedirectStandardOutput`), иначе потеряешь вывод при смерти шелла.
- Ручная публикация APK на прод (если собран локально): скопировать в `/var/www/my-autoparts/downloads/` (отдача nginx по `/downloads/<name>`, владелец www-data) И в `frontend/my-autoparts/public/downloads/` на сервере (иначе rsync --delete при следующем деплое удалит из веб-рута). Затем обновить `site_settings`: `mobile_apk_version`, `mobile_apk_url` — ПОЛНЫЙ url `https://svoygarage.ru/downloads/sg-autoservice-X.apk` (относительный `/downloads/...` приложение склеивает с `public_base_url` = `.../server` → 404!), `mobile_apk_notes`. Обновление — python через `get_or_create_site_settings` (как `publish_apk` в eas_build_apk.py).
- EAS-сборка на сервере вручную: запускать ТОЛЬКО от пользователя fast (`sudo -u fast env HOME=/home/fast EXPO_TOKEN=...`) — от root git clone внутри eas-cli падает с кодом 128 (dubious ownership, репозиторий принадлежит fast). И сначала дать fast запись в `/var/www/my-autoparts/downloads` (по умолчанию www-data:www-data 775 — скрипт упадёт на copy2 до обновления site_settings).

- **SSH к продакшен-серверу с машины разработчика (настроено 21.12.2026):**
  - Подключаться ТОЛЬКО по алиасу: `ssh svoygarage "команда"`, `scp <file> svoygarage:/tmp/...` (root, ключ `~/.ssh/id_ed25519_svoygarage`). Прямой `root@195.24.65.251` без ключа не работает; `fast@` — тоже (permission denied). Для sudo-команд на сервере от root ограничений нет; тяжёлые/файловые операции — через `sudo -u fast` где логично.
  - На машине включён VPN с TUN-адаптером (`happ-tun`), и весь трафик уходит в туннель — сервер рвёт такое соединение на banner exchange. В `~/.ssh/config` у хостов `svoygarage` и `195.24.65.251` прописан `ProxyCommand` = `~/.ssh/direct-connect.py`, который подбирает IP физического адаптера (Wi-Fi), биндит к нему сокет и идёт в обход VPN. НЕ добавлять статичный `BindAddress` — он устаревает при смене сети.
  - Как работает скрипт: берёт IPv4 интерфейсов с default route из `route print` (по метрике), для каждого делает bind+connect и ждёт SSH-баннер (таймаут ~4-6 с), первый успешный используется. Рабочий IP кэшируется в `~/.ssh/.direct-connect-cache` — с кэшем подключение ~1 с, при смене сети один раз ~8 с. Если ни один адаптер не ответил, идёт обычный connect (fallback, чтобы не умерло без VPN-проблемы).
  - Диагностика: ошибки скрипта — `%TEMP%\ssh-direct.log`; проверка `ssh -o BatchMode=yes svoygarage "echo ok"`; время соединения мерить `Measure-Command { ssh svoygarage "echo ok" }`. Проверено: ssh и scp проходят, пробан на сервере отсутствует.
  - Перенос на другой хост: добавить в config тот же `ProxyCommand C:/Users/khram/AppData/Local/Programs/Python/Python312/python.exe C:/Users/khram/.ssh/direct-connect.py %h %p` (python обязателен — стоит в `C:\Users\khram\AppData\Local\Programs\Python\Python312`). ControlMaster/ControlPersist на этом ssh НЕ работает (getsockname failed) — не включать.

### 5.4.1 Push-уведомления (Expo Push) — креды настроены 17.12.2026

- **iOS**: APNs key 34A97VP9AT загружен в EAS и привязан к ru.svoygarage.autoservice. Резервная копия AuthKey_34A97VP9AT.p8 — хранить в mobile/keys/.
- **Android**: Firebase-проект svoygarage-bdc92, service account (FCM v1) загружен в EAS (googleServiceAccountKeyForFcmV1). JSON-ключ — в mobile/keys/. Клиентский google-services.json в приложение НЕ нужен (push идёт через Expo Push API).
- Загрузка/замена — через Expo GraphQL (api.expo.dev/graphql, Bearer EXPO_TOKEN, UA eas-cli): мутации applePushKey.createApplePushKey + iosAppCredentials.setPushKey / androidAppCredentials.createFcmV1Credential. Это НЕ тратит квоту сборок.
- Без этих кредов expo push-токены регистрируются, но доставка молча падает — если push перестал доходить, проверять в первую очередь.

### 5.5.1 OTA-обновления JS-бандла (expo-updates / EAS Update)

- В `mobile/app` подключён `expo-updates`: `app.json` → `updates.url` (projectId из `extra.eas`), `runtimeVersion: { policy: "appVersion" }`, каналы в `eas.json` (`production`/`apk` → channel `production`).
- **Железное правило:** при любом нативном изменении (новый пакет с нативным кодом, permissions, плагины в app.json, иконки/splash) — обязательно бампать `version` в `app.json` и пересобирать IPA/APK. runtimeVersion = version защищает старые сборки от несовместимого JS.
- Публикация JS-обновления: `cd mobile/app && npm run update:ota` (= `eas update --channel production --platform all`). Тратится только MAU-квота Expo Update (1000 устройств/мес на free), НЕ сборки. Запускать только по явному запросу пользователя.
- Публиковать имеет смысл только когда в проде есть сборка с expo-updates внутри: старые сборки без него канал просто не видят. Первая такая сборка — отдельное решение (новый IPA в TestFlight + новый APK).
- В приложении проверка идёт при холодном старте (ON_LOAD) + компонент `OtaUpdatePrompt` (`mobile/app/src/components/OtaUpdatePrompt.tsx`) предлагает перезапуск сразу после фоновой загрузки. В dev/Expo Go механизм молчит (гарды на `__DEV__`/`Updates.isEnabled`).
- Существующий контур версий `/api/mobile/meta` (`shared/app/appUpdate.ts`) остаётся для НАТИВНЫХ force-update (App Store/APK). OTA и этот контур дополняют друг друга, не заменяют.
- Локальная Windows-сборка APK (`mobile/build-apk.ps1`): перед первой сборкой с expo-updates один раз выполнить `npx expo prebuild` в зеркале `C:\s`, чтобы нативный модуль попал в android-проект.
- Новые нативные модули, появившиеся в версии N+1, импортируем только lazy `require` в try/catch (паттерн `otaUpdate.ts`/`sentry.ts`, `BookingFormScreen` → `expo-contacts` с 1.0.19) — иначе OTA-бандл падает на старых сборках, где модуля ещё нет. UI-фичу гардим на наличие модуля.

### 5.5.2 Виджеты-календарь (сотрудники) — добавлено 18.12.2026, версия 1.0.16

- Показывают записи на осмотр и заказ-наряды из `/autoservice/planner/month` (месяц, список дня, время, имя клиента). Тап по записи → deep link `sgautoservice://order/:id` / `booking/:id`.
- Данные: приложение пишет снимок (без токенов) через `src/widgets/sync.ts` → `store.ts`: AsyncStorage (Android, headless JS) + App Group UserDefaults `group.ru.svoygarage.autoservice` (iOS, ключ `widget.snapshot.v1`). Триггеры: вход, AppState (active/background), входящий push, выход чистит (`useWidgetSync` в `RootNavigator.AppShell`). Без запуска приложения данные не обновляются.
- Общая логика и тесты: `mobile/app/src/widgets/model.ts` (+ `__tests__`). Состояние листания Android хранится по `widgetId`; iOS — одно общее в App Group.
- Android: `react-native-android-widget` (виджеты `SgCalendarSmall/Medium/Large`, `SgAgenda`, конфиг в `app.json`, разметка в `src/widgets/android/widgets.tsx`, обработчик кликов `taskHandler.ts`, регистрация в `index.ts`). Файлы с виджетами начинаются с `"use no memo"`.
- iOS: `@bacons/apple-targets`, SwiftUI-код в `mobile/app/targets/widget/` (WidgetKit + AppIntents, iOS 17+). Bundle id расширения `ru.svoygarage.autoservice.widget`, App Group `group.ru.svoygarage.autoservice` (регистрируется при первой EAS-сборке iOS с интерактивным логином в Apple). Swift локально не компилируется (разработка на Windows) — ошибки видны только в EAS Build (каждая неудачная попытка тратит квоту iOS-билдов, см. 5.6.1).
- Нативное изменение: бамп `version` + пересборка IPA/APK; OTA не подходит. Для локальной Windows-сборки APK один раз `npx expo prebuild --platform android` в зеркале `C:\s`.

### 5.6 App Store Connect (iOS)

- **Bundle ID:** `ru.svoygarage.autoservice` (уже создан в Apple Developer → Identifiers)
- **SKU:** `svoygarage-autoservice-001` (записан для учёта)
- **Сборка:** EAS Build для iOS → `eas build --platform ios` → загрузи `.ipa` в App Store Connect
- **Apple ID приложения (ascAppId):** `6838751049` — карточка создана (App Information: русский, категория Бизнес)
- **Team ID:** `VZY44M5L4F`; **Submit-аккаунт:** `khramtsov.ilia.a@gmail.com` — всё прописано в `mobile/app/eas.json → submit.production.ios`, `eas submit --platform ios` работает из коробки.
- **App Store Connect форма:** privacy policy URL — `https://svoygarage.ru/privacy` (страница есть на сайте); в App Review нужен **демо-аккаунт** (логин+пароль сотрудника с правами, завести заранее и не менять пароль — при реджекте попросят снова); age rating 4+.
- **Демо-аккаунт App Review** (наполнен данными 18.12.2026): `apple@svoygarage.ru` / `TestPassword123!`, user_id=63, org `TSTAPP` = «Автосервис "Свой Гараж"» (бывш. «Тестовый автосервис для Apple»). Пользователь — «Кузнецов Алексей Сергеевич», `is_director=true`, `cabinet_autoservice_enabled=true`. В организации: 4 зоны, 4 сотрудника (2 исполнителя), 15 работ, 9 клиентов, 9 авто, 12 позиций склада, 13 заказ-нарядов (pending→completed по ноябрю–декабрю, с оплатами и начислениями ЗП), 7 записей на осмотр, 2 подрядчика, 3 расхода. Сид-скрипт — `tmp/seed_apple_demo.py` (копия лежит на сервере в `backend/seed_apple_demo.py`, идемпотентный). **Важно:** у директора `has_autoservice_permission` возвращает True на любой код, включая `inspections.own` → список записей фильтруется «только свои»; поэтому всем записям TSTAPP проставлен `created_by_user_id=63` и карточке 32 назначены все зоны в `employee_work_zones`.
- **Обновления на iOS:** APK-флоу погашен — `APK_UPDATE_SUPPORTED` в `mobile/app/shared/app/appUpdate.ts`; force-update по `mobile_min_app_version` открывает `APP_STORE_URL = https://apps.apple.com/app/id6838751049`. Опциональных «скачай новую версию» на iOS нет.
- **app.json iOS:** `userInterfaceStyle: "light"` (тёмной темы нет), `infoPlist.ITSAppUsesNonExemptEncryption: false` (не спрашивать про шифрование при каждом upload).
- **Кодировка app.json:** `mobile/build-apk.ps1 -Bump` читает файлы с `-Encoding UTF8` — НЕ убирать: без этого PowerShell 5.1 читает UTF-8 как CP1251 и каждый бамп наращивает mojibake в поле `name` (было испорчено 3 раза подряд до фикса 17.12.2026).
- **Настройки автообновления:** таблица `site_settings` (`mobile_min_app_version`, `mobile_apk_version`, `mobile_apk_url`, `mobile_apk_notes`) → `/api/mobile/meta` (публичный)
- **Модель устройства в отчётах (20.12.2026):** Apple machine-id сдвинут относительно маркетинга (`iPhone18,3` = iPhone 17, читается как «iPhone 18»). expo-device маппит по нативной таблице и для новых моделей отдаёт сырой id; sentry-cocoa — всегда сырой id. Поэтому своя таблица живёт в `mobile/app/shared/app/deviceModelNames.ts` (чинится OTA) и зеркально в `backend/app/utils/device_names.py` (`normalize_device_info` — вызывается в `/auth/login` и `issue_auth_token_pair`, чинит строки от старых сборок). В Sentry — `beforeSend` правит `contexts.device.model` + тег `device_model` (`src/telemetry/sentry.ts`). При выходе новых iPhone/iPad — пополнять ОБЕ таблицы (источники id: everymac.com, appledb.dev).

### 5.6.1 Квота EAS Build (iOS) — КРИТИЧНО

- **Лимит:** на тарифе Expo доступно всего **15 iOS-билдов в месяц**. Каждый `eas build --platform ios` расходует квоту, даже если билд упал с ошибкой.
- **ЖЕЛЕЗНОЕ ПРАВИЛО:** Devin НИКОГДА не запускает `eas build` (любую платформу, но особенно iOS) без ЯВНОГО подтверждения пользователя в текущем диалоге. Это относится и к EAS Build из `mobile_app_build_service.py`/админки, и к ручным командам, и к `eas submit` после билда. Если в задаче «нужен новый билд» — сначала остановиться и спросить.
- **Перед каждым билдом** проверять остаток квоты и сообщать пользователю, сколько билдов осталось. Если остаток ≤3 — предупреждать отдельно.
- **После каждого билда** обновлять счётчик ниже в этом файле (дата, сколько использовано/осталось).

**Счётчик iOS-билдов (обновлять после каждого билда!):**
- Месяц: декабрь 2026. Использовано: **8 из 15**, осталось: **7** (17.12.2026: билды 5 и 7 после включения Push-capability; №7 FINISHED и ушёл в TestFlight. 18.12.2026: билд №9 ERRORED на npm ci — локальный npm 11 создал lock без опционального peer `typescript@5.9.3` от `@expo/require-utils` (@bacons/apple-targets); EAS ставит npm 10.9.9. Фикс: `npx npm@10.9.9 install --package-lock-only` — всегда регенерировать lock npm 10 перед eas build. Билд №10 ERRORED на SwiftCompile — имя `accentColor` внутри SwiftUI View разрешается в `View.accentColor(_:)`, а не в глобалку; переименовано в `sgAccentColor`/`sgBrandColor`. Билд №11 запущен).

**Как проверить фактическое использование** (Expo не отдаёт квоту напрямую, считаем созданные билды за месяц):

```python
# token из backend/.env EXPO_TOKEN, аккаунт khram4uk, appId 28b0c566-2cf1-471a-9261-4fb55531ef9d
# POST https://api.expo.dev/graphql, headers: Authorization Bearer + UA eas-cli
query = '''{ app { byId(appId: "28b0c566-2cf1-471a-9261-4fb55531ef9d") {
  builds(filter: { platform: IOS }, limit: 30, offset: 0) { id status platform createdAt } } } }'''
# считать билды с createdAt в текущем месяце (все статусы, включая ERRORED — квота тратится)
```

- Альтернатива без квоты: локальная сборка Android APK (`mobile/build-apk.ps1`) и OTA-обновления (`eas update`) квоту билдов **не тратят** (у OTA отдельный MAU-лимит). Поэтому для Android предпочитать локальную сборку, а iOS-билды делать только при реальной необходимости нативных изменений.

### 5.7 Фичефлаги и системные заметки

- `NEW_PARTS_SEO_SYNC_ENABLED=false` (backend `.env`) — выключает генерацию новых Rossko SEO-карточек: APScheduler не регистрирует джобы `new_parts_seo_sync_batch`/`seo_rossko_seed_precheck`/`seo_tecdoc_harvest`/`seo_rossko_seed_populate*`, а сами celery-таски возвращают `{skipped: 'disabled'}` (гасит backlog из очереди). `refresh_new_parts_seo_cards` НЕ выключается — существующие карточки продолжают обновлять цены/остатки, страницы работают. Данные не удаляются. Установлено на проде 12.12.2026 для снижения CPU-нагрузки.
- Schema-patches в `main.py` выполняются под `pg_advisory_lock(7451217)` — воркеры gunicorn накатывают их последовательно (раньше дедлоки на конкурентных UPDATE/CREATE INDEX роняли бут в restart-цикл). Патч `ensure_repair_order_numbers_per_org` считается применённым, если существует `uq_repair_orders_org_order_number_year`.
- Серверный journald ограничен `SystemMaxUse=300M` (`/etc/systemd/journald.conf`); snap `refresh.retain=2`.
- Диагностика нагрузки: `docs/ops/server-load-2026-12-12.md`.

### 5.8 Отправка счетов на оплату по email (переадресация ответов)

- **Поток:** страница счёта `RepairOrderInvoicePrintPage` → кнопка «Поделиться» (неактивна, если у организации не заполнена почта переадресации — таб «Почта» в `/autoservice/settings`) → модалка `InvoiceShareModal` (email/тема/текст редактируются, PDF генерируется в браузере через `renderPrintSheetPdfBlob` из `downloadPrintPdf.js`) → `POST /autoservice/repair-orders/{id}/invoice/send-email` (multipart, PDF до 10 МБ). Письмо уходит с `EMAIL_FROM` (support@svoygarage.ru), Reply-To туда же — ящик автосервиса клиенту не виден.
- **Переадресация ответов:** APScheduler-джоб `invoice_reply_forward_tick` в gunicorn-лидере (НЕ celery beat — для autoparts beat не поднят, вся периодика идёт через APScheduler в `main.py`) каждые 3 мин забирает UNSEEN из ящика по IMAP (`app/services/invoice_reply_forwarder.py`), сопоставляет по `In-Reply-To`/`References` (message_id из таблицы `autoservice_invoice_emails`) или маркеру `sg-inv-*` в теле/теме, пересылает с вложениями на `autoservice_settings.forwarding_email`, помечает письмо `\Seen` и пишет `replied_at`. Несвязанные письма НЕ трогаем (остаются непрочитанными для живой поддержки).
- **Конфиг:** `IMAP_HOST/PORT/USER/PASSWORD` в backend `.env`; если не заданы — fallback на SMTP-креды с заменой `smtp.`→`imap.`. `INVOICE_REPLY_FORWARD_ENABLED=false` выключает конвейер. Задержка переадресации — до 3 минут.
- Лёгкий `GET /autoservice/invoice-email-config` (пермишен orders, не settings) — для блокировки кнопки «Поделиться» у сотрудников без доступа к настройкам.
- Тесты: `python -m unittest tests.test_invoice_reply_forwarder`.

### 5.9 Отправка счетов через Telegram/MAX/SMS

- **Каналы:** модалка `InvoiceShareModal` разбита на табы Email/Telegram/MAX/SMS. Email — как раньше; TG/MAX — создание диплинка бота (+QR через `qrcode.react`); SMS — ссылка на PDF через `sms_gateway` (платно, ~3-6 руб).
- **Платформенное ограничение:** боты TG/MAX не могут написать клиенту первым — только deep link `/start inv_<token>`. Сотрудник копирует ссылку из модалки и шлёт клиенту любым способом. Ответы клиентов НЕ переадресуются (MVP) — бот отвечает заглушкой.
- **Хранение:** PDF в `backend/var/invoice_shares/<token>.pdf` (НЕ в `uploads/` — тот отдаётся nginx напрямую и обходил бы проверку срока). Таблица `autoservice_invoice_shares` (token unique, channel, expires_at +30 дн, status pending/delivered/expired). Публичная выдача `GET /api/invoice-share/<token>` (без JWT, 410 по истечении).
- **Боты:** один платформенный бот на мессенджер, токены/username в `site_settings` (`telegram_invoice_bot_*`, `max_invoice_bot_*`), настройка в админке `/admin/sms` таб «Мессенджеры» (`AdminSmsPage` → `admin_messengers.py`: GET/PUT `/admin/messengers/settings`, POST `.../telegram/register-webhook` / `.../max/register-webhook` — регистрация webhook через setWebhook/subscriptions, username подтягивается из getMe). Вебхуки `POST /webhooks/telegram/invoice-bot` (проверка `X-Telegram-Bot-Api-Secret-Token` — производный sha256 от токена) и `POST /webhooks/max/invoice-bot` (secret в query, подписывается при регистрации). MAX API: `platform-api2.max.ru`, файл в два шага (`POST /uploads` → url → токен → `POST /messages` с attachment type=file); для прода нужен сертификат Минцифры на сервере и пройденная модерация бота.
- **Периодика:** очистка просроченных PDF — APScheduler-джоб `invoice_share_cleanup_tick` (04:30 UTC) в `main.py` (НЕ celery beat — он не поднят на проде; логика в `cleanup_expired_invoice_shares` из `app/tasks/autoservice_invoice_share_tasks.py`).
- **Ссылки:** `PUBLIC_BASE_URL` на проде = `https://svoygarage.ru/server` — публичный URL строится как `{base}/api/invoice-share/<token>` (nginx `/server/api/` → backend `/api/`); webhook — `{base}/webhooks/...` (nginx `/server/` → backend `/`).
- **Telegram — long polling, НЕ webhook:** Telegram-серверы не достукиваются до хостинга (таймауты доставки, webhook сбрасывается). `services/invoice_telegram_polling.py` — daemon-поток в scheduler-leader-процессе (запуск в `main.py` после `scheduler.start()`), offset в `backend/var/tg_invoice_offset.json`; при конфликте 409 сам удаляет webhook. Webhook-роутер оставлен как fallback, оба пути используют общий `process_telegram_update` (`services/invoice_bot_chats.py`). Чаты клиентов копятся в `autoservice_invoice_bot_chats` — по ним работает прямая отправка `POST /autoservice/repair-orders/{id}/invoice/send-bot` (кнопка «Отправить счёт» в TG-табе модалки, список `GET /autoservice/invoice-bot-chats`).
- Тесты: `python -m unittest tests.test_invoice_shares`.

## 6. Соглашения по коду

### 6.1 Общие

- Не добавлять и не удалять комментарии без явной просьбы.
- Писать компактный код: убирать дублирующие `else`, излишнюю вложенность.
- Не пытаться угадать доступность библиотеки — проверять `package.json`, `requirements.txt` или соседние файлы.
- При добавлении зависимостей предпочитай версии, опубликованные более 7 дней назад. Избегай плавающих диапазонов (`latest`, `*`, `>=x` без upper bound).
- Никогда не коммить секреты, API-ключи, пароли.

### 6.2 Python / FastAPI

- SQLAlchemy 2.0 style ORM.
- Pydantic v2.
- Все сущности, привязанные к организации, обязаны фильтроваться по `organization_id`.
- `order_number` в `repair_orders` — строка (`String(32)`), nullable, сравнивать только со строками.

### 6.3 Frontend / React
- **Загрузка списков без «дёргания» (SWR-паттерн):** при возврате на страницу данные должны показываться мгновенно из кеша, а обновление идти в фоне. Скелетон — только когда данных нет совсем (`loading && items.length === 0`), никогда не заменять показанные строки скелетоном/спиннером при повторном запросе. Ошибка сети НЕ должна стирать уже показанные данные (не делать `setItems([])` в catch). Для страниц с локальным state используется `utils/staleDataCache.js` (`readStaleCache`/`writeStaleCache`, sessionStorage, ключ обязан включать organization_id/user id и параметры запроса — фильтры, период, поиск). Для redux-страниц данные уже переживают навигацию — достаточно правильного условия скелетона.

- React 19, Redux Toolkit, React Router 7, Tailwind.
- Компактные таблицы: 12px, узкие строки, `text-ellipsis` для длинных имён.
- Действия строки по возможности переносить в модальное окно.
- **Эталон десктопных таблиц — `/autoservice/warehouse`:** все таблицы в ПК-версии должны выглядеть одинаково — узкие строки (`py-2`), `text-xs`, `table-fixed`, uppercase-заголовки `text-xs`, без кнопок действий в строках (строка кликабельная, действия — в модалке). Столбцы могут отличаться, стиль — нет.
- Не писать табличные классы вручную — использовать общие `autoserviceList*Class` из `frontend/my-autoparts/src/utils/warehouseListUi.js` (`autoserviceListTableClass`, `autoserviceListTheadRowClass`, `autoserviceListThClass`, `autoserviceListTbodyClass`, `autoserviceListTrClass`/`autoserviceListTrClickableClass`, `autoserviceListTdClass` и т.д.).
- Оповещения о результате действий (успех/ошибка сохранения, удаления, запуска операции и т.п.) — только через общий `Toast` (`frontend/my-autoparts/src/components/UI/Toast.jsx`, default export): выезжает сверху справа, сам скрывается через `durationMs` (default 6000), `onClose` обязан очистить message-state. Пример: `<Toast message={error} variant="error" onClose={() => setError('')} />`, для успеха `variant="success"`. Inline-баннеры для таких уведомлений не делать. Inline остаются только: ошибки полей форм, блокирующие состояния (страница не может отрендериться без данных), постоянные предупреждения и индикаторы процесса («Загрузка…», «Сохранено» в тулбаре).
- Не коммитить source maps и build-артефакты (они в `.gitignore`).
- Несколько значений в одной ячейке таблицы (исполнители работы) — выводить строкой через запятую в одном `<td>`, не раскладывать по `inline-block`-элементам: колонка от этого разъезжается, а в печати (`RepairOrderPrintPage`) те же значения уже идут через `', '`.

### 6.4 TV-страница планировщика `/autoservice/planner-tv`

- Скрытая страница для вывода планировщика на телевизор: нигде не упоминается в меню/навигации, доступна только по прямой ссылке после авторизации (`RequireAuth` передаёт `from`, `Authorization` возвращает обратно).
- Маршрут вынесен на верхний уровень `App.js` (рядом с `/auth`), ВНЕ `MainLayout`/`ProfileWithMenuLayout` — нет шапки, меню, подвала. `CookieBanner` скрыт для этого пути.
- Компонент `AutoservicePlannerTVPage.jsx`: тёмная тема (neutral-950), полный экран (`h-screen overflow-hidden`), read-only — никаких кнопок создания/редактирования, модалки заказа/осмотра только просмотр.
- Навигация пультом/клавиатурой: ◀ ▶ — смена недели, ▲ ▼ — фокус по позициям (плоский список из `assignPlannerLanes`, `data-tv-key` + `scrollIntoView`), Enter — открыть просмотр, Escape/Backspace/BrowserBack — закрыть/снять фокус. Пульты ТВ шлют обычные keydown-события стрелок.
- Автообновление данных каждые 2 мин, часы в шапке обновляются раз в 15 сек.
- **Лёгкий клон для старых ТВ-браузеров:** `frontend/my-autoparts/public/tv/index.html` — самодостаточная статика (vanilla JS, ES5, без React-бандла), доступна на `https://svoygarage.ru/tv/` (и `/tv/index.html`). **Верстка без CSS Grid/flex/sticky/`inset`** — старые ТВ-браузеры (Chromium <57) их не поддерживают: только float + absolute-позиционирование полос (`left%`/`width:calc(x% - 8px)`/`top:lane*66px`), высота `.tv-main` считается в JS (`fitLayout`), модалки центрируются `transform: translate(-50%,-50%)`. CSS-переменные использовать можно (подтверждено на ТВ). React-версия остаётся на `/autoservice/planner-tv` — обе работают параллельно. Своя авторизация: `POST /server/api/auth/login` (form-urlencoded!), refresh через `/server/api/auth/refresh` (JSON `{refresh_token}`), токены в localStorage (`tv_planner_access`/`tv_planner_refresh`). Раскладка полос — порт `assignPlannerLanes` в vanilla JS; те же клавиши пульта. Nginx: `location = /tv`, `/tv/`, `/tv/index.html` в `docs/nginx/svoygarage.conf` (no-cache); без `--nginx`-деплоя URL тоже откроются через `location /`, но могут кэшироваться.

## 7. Критичная бизнес-логика

### 7.1 Rossko

- Показывать только предложения с доставкой. Склады только с самовывозом (`pickup`) исключаются.
- Админ-выбор складов в `/admin/rossko` — не whitelist, а список предпочтительных складов для визуального выделения жирным.
- Доставка определяется по наличию полного окна `deliveryStart` + `deliveryEnd`.
- При сетевой ошибке или неполном ответе корзина сохраняет уже выбранное количество и последнее известное окно доставки, не сбрасывает позицию.

### 7.2 Заказ-наряды (repair orders)

- **`expire_on_commit=False` + stale-коллекции:** `SessionLocal` создан с `expire_on_commit=False`, поэтому после `db.commit()` уже загруженные в сессию коллекции (`order.shop_parts` и т.п.) НЕ перечитываются — удалённая/изменённая позиция оставалась бы в ответе (воспроизведено: возврат позиции отдавал её же с `qty=0` → повторный возврат давал 400, а после F5 позиция «возвращалась»). Поэтому `_get_org_order_or_404` начинается с `db.expire_all()` — не убирать. По той же причине аудит после коммита (`log_autoservice` в return/detach-эндпоинтах) обёрнут в `_log_autoservice_safe` — ошибка записи аудита не должна валить уже применённую операцию. Регрессионный тест: `backend/tests/test_repair_order_return_endpoint.py`.
- `order_number` — строка, нумерация `1, 2, 3…` внутри каждой организации.
- Уникальность по паре `(organization_id, order_number)`.
- Разные организации могут иметь одинаковый `order_number` (например, №16 у каждой организации).
- Глобально заказ идентифицируется по `id`.
- Текущая аллокация номера в `app/utils/repair_order_number.py` неатомарна: при одновременном создании двух заказов одной организацией возможен `IntegrityError`.
- `discount_percent` (Decimal 0–100) хранится на заказе и на клиенте (`autoservice_clients.discount_percent`); при создании заказа без явной скидки подставляется скидка клиента. `grand_total` везде считается через `_discount_factor` (router) / `_order_grand_total` (economics) — не дублировать логику.
- `repair_orders.markup_percent` (Numeric(6,2), nullable) — своя наценка конкретного заказ-наряда; `NULL` = общая (`site_settings.autoservice_new_parts_markup_percent` → `autoservice_markup_percent()` в `app/utils/org_markup.py`). Это метаданные-значение по умолчанию: реальная цена позиции считается по `repair_order_shop_parts.markup_percent`; установка/сброс наценки заказа на фронте применяет её ко всем позициям исполнителя. Патч колонки — `ensure_repair_orders_markup_column`.
- Подписи дат в UI: «Дата начала» (`scheduled_at`) и «Дата конца» (`scheduled_end_at`) — колонки БД не переименованы. Колонка `repair_orders.shipping_date` («дата поступления запчастей») удалена из БД (`drop_repair_orders_shipping_date`); датой приходной накладной из заказ-наряда всегда служит `date.today()`. Новое необязательное поле `repair_orders.inspection_scheduled_at` («Дата записи на осмотр», nullable) при создании заказа из записи на осмотр автоподставляется из `preferred_date`+`preferred_time` (backend-fallback в `create_repair_order` и prefill в форме), либо заполняется вручную `datetime-local`. В планировщике день этой даты внутри полосы заказ-наряда окрашивается зелёным: `assignPlannerLanes` считает `inspectionIdx`, `plannerInspectionSegment` отдаёт left/width в %, полоса остаётся цельной (абсолютный оверлей внутри `overflow-hidden` кнопки). Оверлей — только цвет (`bg-success-600`, сплошной — тот же зелёный, что и полосы записей; полупрозрачный `success-600/55` давал бирюзу над `bg-brand-400` у заказа в работе), `aria-hidden`, он идёт ПЕРВЫМ ребёнком кнопки, а текст полосы (время + имя) рисуется одним слоем поверх него: вариант «зелёная часть несёт собственную подпись» был убран, потому что на многодневных полосах ширина сегмента = один день, и подпись обрезалась посередине, а её хвост из жёлтой части («:43») оставался виден. Дата и время осмотра при этом уходят в `title` полосы через `plannerInspectionTitleLabel` («… · Осмотр 29.10 14:00»; полночь считается «времени нет», часы не печатаются). У однодневного заказ-наряда, у которого день осмотра совпадает с этим днём, `plannerInspectionSegment` отдаёт `{ leftPercent: 50, widthPercent: 50 }` — левая половина полосы остаётся цветом статуса заказа, правая красится цветом записи; текст при этом не меняется и не дублируется. Закрытый заказ-наряд зелёного сегмента не получает вовсе: `plannerInspectionSegmentFor` в `AutoservicePlannerPage.jsx` возвращает `null` для статусов `completed`/`cancelled` после `normalizeRepairOrderStatus` (легаси `ready`/`issued` тоже считаются закрытыми) — метка служит планированию, а закрытому заказу она не нужна; вместе с сегментом из подсказки полосы уходит и «Осмотр …», т.к. `itemTitle` строится от того же `segment`. Тесты: `AutoservicePlannerPage.test.jsx` («у закрытого заказа зелёная метка записи не показывается», плюс проверка, что класс сегмента ровно `bg-success-600` — альфа-вариант тест обязан валить). В карточке заказа: значение «Дата записи на осмотр» в `RepairOrderViewModal.jsx` (`MetaItem`) красится `text-success-700` — тем же зелёным, что и подписи «Осмотр» в планировщике и в списке поиска, а не обычным `text-ink`; само поле остаётся в общей паре с «Датой начала», подпись поля не окрашиваем.
- Вид планировщика переключается двумя иконками с ползунком внутри серой плашки (`PlannerViewModeSwitch` в `AutoservicePlannerPage.jsx`), **сейчас переключатель и месячный режим скрыты по просьбе заказчика** константой `PLANNER_MONTH_VIEW_ENABLED = false` (там же, в шапке файла): `readPlannerViewMode()` всегда даёт `week`, а `WeekToolbar` не рендерит `PlannerViewModeSwitch`. Всё остальное (`PlannerMonthCalendar`, `/planner/month`, `localStorage['plannerViewMode']`) оставлено на месте и возвращается одним флагом. Переключатель виден и на десктопе, и на мобильном: `week` — обычная сетка с полосами (мобильный вариант — `MobileDayPlanner` с однодневным списком), `month` — календарь на месяц без строк зон (`PlannerMonthCalendar`: 7 колонок, в каждой клетке число и под ним тонкие полоски по числу позиций дня, цвет из `plannerItemBarColor`, максимум 5 + «+N», дни соседних месяцев приглушены, выходные подсвечены). Выбор хранится в `localStorage['plannerViewMode']` (старое значение `compact` читается как `week`). Данные месяца — `GET /autoservice/planner/month?month_start=YYYY-MM-01` (`PlannerMonthResponse`: Monday-выровненная сетка `grid_start`…`grid_end`, в `days[].orders` позиции дня по всем видимым зонам + лёгкий `zones[]`-справочник для модалок); тело выборки общее с `/planner/week` через `_planner_zone_rows`. Стрелки и «Сегодня» в тулбаре листают недели в `week` и месяцы в `month` (`shiftPeriod`/`goToday`), выбор даты (`jumpToDate`) выставляет и `weekStart`, и `monthStart`. Иконка календаря в `WeekToolbar` — не пикер, а кнопка `goToday` («Перейти на текущую неделю»); ручной выбор даты живёт на подписи периода: `<label title="Выбрать дату">` с невидимым `input[type=date]`, растянутым по тексту (`absolute inset-0`), на мобильном подпись `flex-1`+`truncate`, на десктопе `md:flex-none md:min-w-[9rem]`. Клик по клетке месяца открывает `PlannerDayModal` — позиции дня, сгруппированные по рабочим зонам (`plannerMonthZoneSections` по `work_zone_id`/`work_zone_name`, без зоны — «Без рабочей зоны»), клик по строке открывает карточку заказа/записи. Заказ-наряд без валидной «Даты конца» тянется полосой от `scheduled_at` до текущего дня в обоих открытых статусах — `pending` и `in_progress` (`OPEN_ORDER_STATUSES` в `autoservicePlannerLayout.js`, `plannerItemEndDate`); в `done`/`completed` полоса строго по датам. Бэкенд `/planner/week` и `/planner/month` отдаёт такие заказы без проверки пересечения с диапазоном (`RepairOrder.status.in_(("in_progress", "pending"))` в `_planner_zone_rows`), иначе просроченный заказ просто исчезал бы из вида.
- Мёртвые эндпоинты `GET /repair-orders/staff-options` и `POST /repair-orders/{id}/approve` удалены (P3): статус `review` выходит только через PATCH status → cancelled, либо через правку заявки собственником.
- **Статус `review` («На проверке») упразднён (18.12.2026, svg-7):** заказы уровня `own` создаются сразу `pending` с `order_number` и принимают `scheduled_end_at`/`inspection_scheduled_at`/`work_zone_id` (раньше всё молча обнулялось — отсюда расхождение «дата осмотра в форме ≠ в просмотре» и невидимость в планировщике). own может редактировать даты и зону; ограничения остаются только на `discount_percent`/`markup_percent`/`assignee_user_ids`/`shop_parts`. Существующие review-заказы переведены в `pending` патчем `ensure_repair_orders_review_status_cleared` (вызывается в `main.py` startup). scope=`review` и гард в `patch_repair_order_status` оставлены для легаси-совместимости — после миграции не возвращают ничего.
- **Осмотры из заказ-нарядов в планировщике:** `inspection_scheduled_at` заказа рисуется отдельным блоком `kind="inspection"` с `order_id` (`planner_order_inspection_item`), тап открывает `OrderDetail`, а не `BookingDetail`. В `_planner_zone_rows` фильтр заказов расширен OR-условием по `inspection_scheduled_at` в диапазоне; те же блоки добавлены в `/planner/search`.
- **Инвалидация кэша планировщика в приложении:** мутации заказов (`createOrder`/`updateOrder`/`patchOrderStatus`) и записей на осмотр (`createBooking`/`patchBooking`) сбрасывают entities `["...","planner","dashboard"]` — без этого новый заказ-наряд появлялся в планировщике только по TTL (10 мин).
- `/autoservice/orders` — один список без вкладок: `GET /autoservice/repair-orders` вызывается с `scope=all`, а отбор идёт фильтрами `status` (повторяемый параметр, `list[str]`) и `work_zone_id` (повторяемый). В панели фильтров оба — чекбоксовые дропдауны `PillMultiSelect`. Значение по умолчанию — `pending,in_progress,done,review`; пустая выборка = все статусы. «Черновик» (`draft`) — локальный статус из `repairOrderFormDraft`: выбирается вместе с остальными статусами, на бэкенд не отправляется; при одном только `draft` (`draftOnly`) список показывает исключительно черновики без колонок дат, иначе черновики идут первыми, а заказы — ниже. Глубокая ссылка `?status=review` (`AutoserviceDashboardAttentionModal`) читается один раз при инициализации состояния. Сортировка — параметры `sort_by` (`scheduled_at` по умолчанию | `scheduled_end_at`) и `sort_dir` (`desc` по умолчанию, `asc`/`desc`), `NULL` у даты окончания всегда в конце (`nulls_last`), tiebreaker — `id desc`. В шапке таблицы два кликабельных заголовка (`SortableDateTh`): «Дата начала» и «Дата конца», повторный клик по активному столбцу разворачивает направление. В дропдауне «Рабочая зона» последним идёт пункт «Не назначено» (`value: 'none'`) — общий хелпер `buildOrderZoneFilterOptions` из `src/utils/autoserviceOrderZoneFilter.js` используется и на десктопе, и в мобильной панели фильтров; бэкенд принимает `work_zone_id` как `list[str]` и на `none` добавляет `RepairOrder.work_zone_id IS NULL` через `or_` вместе с выбранными зонами, нечисловое значение отвечает 400. Третий такой же дропдаун — «Оплата» (`payment=unpaid|partial|paid`, те же три значения, что рисует колонка «Оплата»): `grand_total` считается только на Python (`_order_grand_total` + `_payment_status` из `services/autoservice_order_economics.py`), поэтому при активном фильтре оплаты бэкенд берёт все подходящие под остальные фильтры заказы, отбирает по статусу оплаты и уже из них режет страницу (`total` — длина отобранного списка, SQL `offset/limit` не используется); заказ на 0 ₽ без оплат считается «Оплачено» — то же правило, что и в колонке. Черновики при активном фильтре оплаты скрываются (`viewDrafts`), им статус оплаты не выставить.
- Конфликты планировщика: `GET /autoservice/planner/conflicts?work_zone_id&start&end&exclude_order_id|exclude_booking_id` — фронт спрашивает перед сохранением заказа/записи и показывает ConfirmDialog.
- Поиск в планировщике: заголовок «Планировщик» (`h1`) убран, на его месте `PlannerSearchBox` в шапке (`AutoservicePlannerPage.jsx`) — ищет по клиенту и автомобилю. Бэкенд `GET /autoservice/planner/search?q=` (min 2, max 80 симв.): заказ-наряды (все статусы кроме `cancelled`/`review`) и записи на осмотр (`confirmed`/`processed`) в окне −90/+270 дней, ILIKE по `AutoserviceClient.name`, `GarageVehicle.make/model/plate` и `inspection_bookings.name/vehicle_make/vehicle_model`, SQL-лимит 100, видимость зон как у `_place_item` (`_search_zone_visible`), сортировка по близости к «сейчас», ответ ≤20 позиций той же схемы `PlannerRepairOrder`. Фронт: debounce 250 мс + guard от stale-ответа (`requestIdRef`), под полем выпадающий список (клиент, статус/«Осмотр», авто · зона, `дд.мм · чч:мм`). Выбор строки → `jumpToDate(iso)` + подсветка; состояние `highlight` (`key` = `plannerItemKey(item)` = `kind-id`, `dayIso`) сбрасывается при ручной смене недели/месяца/«Сегодня»/выборе даты. Затемнение — поэлементное `opacity` (не overlay, иначе полоса не могла бы «выходить» из тёмной ячейки): неделя — `opacity-45` на ярлыке зоны и ячейках, `opacity-30` на чужих полосах, `ring-2 ring-ink` на найденной; месяц — `opacity-40` на чужих днях, `bg-brand-50/70 ring-2 ring-inset ring-ink` на нужном; мобильный — `opacity-40`/`ring-2 ring-offset-1`. Клик по затемнённому (полоса, ячейка, день, мобильная строка) → `clearPlannerHighlight()` (пустой запрос + снятая подсветка), модалка и контекстное меню при этом не открываются. Если подсвеченной позиции нет в текущем диапазоне — подсветка гасится (`highlightExists`/`activeHighlight`), планировщик не остаётся целиком тёмным. Полосы недельной сетки и мобильные строки помечены `data-planner-key`; после выбора страница доматится к этой позиции (`scrollIntoView({ block: 'center', inline: 'nearest' })`) в эффекте, который срабатывает, когда `loading` снова станет `false` (переход в другую неделю), и живёт только пока `highlight.key === pendingFocusKey`. Открытый список (`data-planner-search="dropdown"`, состояние `open` поднято на страницу как `searchDropdownOpen`) закрывается только если полоса попала под его прямоугольник — иначе остаётся открытым для следующего выбора. Тесты: `src/pages/Autoservice/AutoservicePlannerPage.test.jsx`.
- Шапка недели планировщика («Зона» + Пн–Вс) прижимается скриптом, а не CSS `sticky`: обёртка `overflow-x-auto` принудительно делает `overflow-y` равным `auto`, поэтому sticky внутри неё не вышел бы за её границы, а новый внутренний скролл-контейнер не нужен — вертикальный скролл остаётся единым страничным. `PlannerWeekGrid` при scroll/resize пишет на сетку `--sg-planner-head-shift = plannerHeadShift({ chromeHeight, gridTop, gridHeight, headHeight })` (утилита в `autoservicePlannerLayout.js`, смещение ограничено высотой сетки), и все 8 ячеек шапки получают `transform: translateY(var(--sg-planner-head-shift, 0px))`. `chromeHeight` меряется невидимым `fixed`-зондом с высотой `var(--sg-mobile-header-h)` / `lg:var(--sg-desktop-header-h)` (шапка приложения прибитая, её перекрывать нельзя). Смещение пишется СИНХРОННО в обработчике `scroll` (`{ capture: true, passive: true }`), без `requestAnimationFrame`: rAF-отложенная запись отстаёт на кадр, и в щель между прижатой шапкой и шапкой приложения проезжают полосы заказ-нарядов (выглядело как «шапка прозрачная»). Значение округляется вниз (`Math.floor`) — лишний пиксель перекрывает непрозрачная шапка приложения (`z-50`), а не остаётся щелью. Проверено в браузере: в покое верхний край шапки стоит ровно на 106px (=высоте приложения), полосы под ней не видны; ниже сетки шапка уходит вместе с ней за счёт клампа `gridHeight - headHeight`. Ячейки шапки — grid-элементы, `z-index` работает без `position`: `z-20` у дней, `z-30` у «Зоны» (она ещё и `sticky left-0`); фоны сделаны непрозрачными (`bg-danger-50` вместо `bg-danger-50/60`). Шапка недели НЕ затемняется при подсветке поиска — `opacity-45`/`opacity-30` получают только ярлыки зон, ячейки дней и полосы.
- «Новый заказ-наряд» обязан открываться пустым. Черновик создания лежит в sessionStorage по ключу `sg:repair-order-form:create:<token>` — токен выдаёт `newRepairOrderDraftToken()` на каждую навигацию на `/autoservice/orders/new` (`repairOrderFormDraft.js`), поэтому брошенные черновики больше не перетекают один в другой. restore происходит только когда в navigate-state явно передан `draftToken`: его подставляет `openDraft` на `/autoservice/orders` (`withBackTo(location, { draftToken: draft.createToken || '' })`, `createToken` приходит из `listRepairOrderFormDrafts`), при `draftToken: ''` читается старый общий ключ без токена. Позиции из `repair_order_purchase_draft` и из корзины применяются только при `fromPurchaseImport` / `fromCartImport` в navigate-state — раньше любой новый заказ подхватывал незавершённый импорт. Инициализация создания привязана к `location.key` (`createInitKeyRef`), а не к флагу «один раз на жизнь компонента»: `/autoservice/orders/new` и `/autoservice/orders/:orderId/edit` рендерятся одним и тем же элементом `AutoserviceStaffRoute section="order-form"`, React переиспользует инстанс при навигации между ними, и без ключа навигации форма показывала данные ранее открытого заказ-наряда (поэтому же в create-ините сбрасываются `orderNumber`/`orderStatus`/`orderVatRateState` и обновляются `plannerPrefillRef`/`vehiclePrefillRef`). Эффект записи черновика не срабатывает, пока `createInitKeyRef.current !== location.key`, чтобы в момент навигации в новый слот не попал снимок прошлой формы. Тесты: `src/pages/Autoservice/AutoserviceOrderFormCreate.test.jsx`, `src/utils/repairOrderFormDraft.test.js`.
- Сортировка в `/autoservice/inspections`: `GET /autoservice/inspection-bookings` принимает `sort_by` (`created_at` по умолчанию | `preferred_date`) и `sort_dir` (`asc`/`desc`, по умолчанию `desc`), оба валидируются через `Query(pattern=...)`; порядок задаёт `_booking_order_by` — при сортировке по дате визита `preferred_date` + `preferred_time` (`NULLS LAST` для времени), tiebreaker везде `id desc`. Порядок «по умолчанию» не изменился (дата подачи, desc), поэтому стрелка в шапке столбца «Дата» неактивна (`aria-sort="none"`) до первого клика; первый клик = дата визита desc, второй = asc. Заголовок — общий компонент `src/components/Autoservice/SortableDateTh.jsx` (вынесен из страницы заказов, используется и там, и тут), выбранная сортировка переживает перезаход через `usePersistedPageFilters` под ключом `sgPageFilters:autoservice-inspections`. Сортировка только в десктопной таблице — мобильные карточки её не читают (как на `/autoservice/orders`). Тесты: `src/pages/Autoservice/AutoserviceInspectionsPage.test.jsx`.
- Детальные права на рабочие зоны (`employee_work_zones.can_view/can_edit/can_caldav`, модалка «Рабочие зоны» карточки сотрудника; включение edit/caldav автоматически включает view): admin/директор/продавец и сотрудники с трио глобальных прав `autoservice.planner.view/edit/caldav` видят все зоны и строку «Без рабочей зоны»; остальные — только назначенные зоны (`planner_zone_rights` в `app/utils/autoservice_access.py`). `/autoservice/planner/week` фильтрует зоны по `can_view` на бэкенде; фронт берёт права из `GET /autoservice/planner/employee-work-zones` (хук `usePlannerWorkZonePermissions`), кнопки создания/редактирования в планировщике отключены без `can_edit` зоны. CalDAV экспортирует только записи из зон с `can_caldav` (`_caldav_visible_bookings`), задача `sync_calendar_to_bookings` требует хотя бы один `can_caldav`. Права назначения меняются `PATCH /organizations/{org_id}/employee-cards/{card_id}/work-zones/{assignment_id}`.
- Строка «Без рабочей зоны» в планировщике — псевдозона с теми же тремя правами: та же таблица `employee_work_zones`, но `work_zone_id IS NULL` (уникальность держит частичный индекс `uq_employee_work_zone_employee_unassigned`, обычный UNIQUE-констрейнт на NULL не работает). Ключ `None` в `planner_zone_rights`, элемент `work_zone_id: null` в `employee-work-zones`, `canEditZone(null)` на фронте, первый ряд в модалке («Без рабочей зоны» есть всегда, даже когда зон нет). Колонка скрыта без её `can_view`; `_place_item` в `autoservice_planner.py` разводит «нет зоны» (→ псевдозона) и «зона скрыта» (→ не показывать), иначе заказы из скрытых зон утекали бы в эту колонку.
- Платежи имеют soft-delete (`cancelled_at`) — во всех агрегатах долга/оплат исключать их (`AutoservicePayment.cancelled_at.is_(None)`).
- Рабочий стол сотрудника — `GET /autoservice/dashboard/summary` (один запрос, блоки по правам, `own` не видит `review_orders`/`debt`). Статистика клиентов — `services/autoservice_client_stats.py`, сериализаторы планировщика — `services/autoservice_planner_items.py` (переиспользуются планировщиком и дашбордом).
- Публичная `/autoservice` (визитка) скрыта из роутера — файл `AutoservicePublicPage.jsx` оставлен нетронутым; моб. вкладка «Сервис» ведёт на `/dashboard/autoservice` и видна только сотрудникам автосервис-организации/админу.
- Записи на осмотр: создание заказ-наряда из записи **удаляет** запись (`create_repair_order`: `db.delete(booking)` вместо прежнего `status='processed'`; FK на `inspection_bookings` в схеме нет, `sms_messages.inspection_booking_id` — простой int). После коммита — `request_org_sync(org_id)` (чтобы .ics перезаписался сразу, не ждать beat) и аудит-событие `inspection_booking_deleted` с `details.repair_order_id`. Label/id захватываются до delete+commit (атрибуты после коммита expired). `client_id`/`garage_vehicle_id` больше не проставляются — записи просто нет. Связи `repair_orders.inspection_booking_id` в схеме нет и не планируется; «зелёный сегмент» в планировщике держится на `repair_orders.inspection_scheduled_at`. В планировщик (`_planner_zone_rows`, недели и месяца) statuses `confirmed` **и** `processed` оставлены — вторые сейчас не создаются, это только исторические строки до смены поведения; но такие исторические строки больше не дублируют заказ — `services/autoservice_inspection_duplicates.py` вырезает из планировщика и из `/planner/search` записи, уже закрытые заказ-нарядом: тот же `client_id` (обязательно непустой у обеих сторон, по имени не сверяем) **и** `repair_orders.inspection_scheduled_at` == `preferred_date`+`preferred_time` посекундно (без времени = 00:00; микросекунды нормализуются), статус заказа не `cancelled`. Ключ — `covered_inspection_slots(db, org, start_day, end_day)` → `{(client_id, slot): "№ <order_number>"}`, применяет `filter_covered_bookings`. Разовая чистка старых строк в БД: `backend/scripts/cleanup_duplicate_inspection_bookings.py` (по умолчанию только отчёт, `--apply` удаляет с аудит-событием `inspection_booking_deleted` и `request_org_sync` для .ics, `--org` — одна организация). Объединение визуальное — зелёный сегмент дня записи внутри полосы заказа. В «Сегодня» дашборда, «Записях» и CalDAV — только `confirmed`. Заметка записи переходит в «Комментарий сотрудника» заказа на фронте: `onCreateOrder` в `AutoservicePlannerPage.jsx`, `AutoserviceInspectionsPage.jsx`, `AutoserviceDashboardPage.jsx` кладёт `staffComment: booking.notes` в navigate-state, `AutoserviceOrderFormPage.jsx` в create-init эффекте берёт его в `initial.staffComment` (восстановление черновика при `inspectionBookingId` пропускается, иначе prefill затирается). Сотрудник с правом `autoservice.inspections.confirm` («Записи: подтверждение заявок») создаёт записи сразу подтверждёнными и может подтверждать чужие «new»; без него — запись остаётся «Новая заявка» в «Записях». Клиентские заявки (`source='client'`) всегда идут через «Записи».
- SMS: два шлюза, активный задаётся `site_settings.sms_provider` (`smsgold`/`smsc`) — переключатель в админке `/admin/sms`. Диспетчер — `app/services/sms_gateway.py::send_sms`. SMS Gold (`smsgold_client.py`): POST `web.smsgold.ru/http2/` с `action=send`, XML; `cost` = разница баланса (`action=balance`) до/после. SMSC (`smsc_client.py`): цена из `cost=3`. Креды в `site_settings` (`smsgold_*`/`smsc_*`, пароли в API наружу не отдаются). Каждая отправка пишется в `sms_messages` (колонка `provider` — каким шлюзом). Ручная отправка из карточки записи: `POST /autoservice/inspection-bookings/{id}/sms`, право `autoservice.planner`. Авто-напоминания — следующий этап.
- CalDAV-синк записей на осмотр → Календарь/Напоминания iPhone (`app/services/autoservice_caldav.py`): Radicale на проде (`127.0.0.1:5232`, nginx `/caldav/`, инструкция `docs/ops/radicale-setup.md`). Backend пишет `.ics` напрямую в `CALDAV_STORAGE_DIR` (по умолчанию `/var/lib/radicale/collections/collection-root`), коллекции `inspection-events` (VEVENT) + `inspection-tasks` (VTODO); htpasswd `/etc/radicale/users` (apr1-md5, в БД пароль не хранится, username `u<user_id>`). Включается `CALDAV_SYNC_ENABLED=true` в backend/.env. Синк: точечный `autoservice.sync_caldav_org` при create/patch/delete записи + beat `autoservice.sync_caldav_all` каждые 5 мин; алерты VEVENT за 15 мин, за 1 час, накануне 20:00; VTODO — один VALARM ровно в DUE (абсолютный UTC `TRIGGER;VALUE=DATE-TIME`, ранние/несколько будильников нельзя — iOS Reminders подменяет дату задачи временем самого раннего; записи без времени — без будильника); TZ Asia/Yekaterinburg (UTC+5, TZID — только IANA-имя, «Europe/Yekaterinburg» не существует и ломает iOS). Статусы в ленте: только confirmed (как планировщик), глубина −30 дн. API `/autoservice/calendar-sync` (status/connect/regenerate/DELETE), UI — вкладка «iPhone» в настройках автосервиса. В DESCRIPTION и VEVENT, и VTODO последней строкой пишется «Рабочая зона: <имя>» (`_description`, зона через `joinedload(work_zone)`), без зоны — «не назначено»; в SUMMARY (название) зона не попадает. Правка подхватывается уже выгруженными записями автоматически: `sync_caldav_all` по beat раз в 5 минут перезаписывает .ics, устройство обновляет запись по тому же UID (дубликатов нет, локальные правки текста в заметке перетираются сервером).

- «Дата записи на осмотр» вне полосы заказ-наряда: `assignPlannerLanes` (`autoservicePlannerLayout.js`) считает `inspectionDayIdx` для любой даты в пределах недели; если день вне `[startIdx, endIdx]`, полосе заказа выделяется отдельная линия `entry.inspectionMarker = { dayIdx, lane }` (маркеры раскладываются ПОСЛЕ всех полос, поэтому полосы приоритетнее), а `PlannerZoneWeekRow` рисует вторую кнопку `bg-success-600` на всю дату со временем осмотра и именем клиента (`data-planner-key="<key>-inspection"`, клик открывает заказ). Маркер и подпись `Осмотр дд.мм чч:мм` в `title` не рисуются для закрытых заказов (`completed`/`cancelled` + легаси `ready`/`issued` через `normalizeRepairOrderStatus`) — то же правило, что у `plannerInspectionSegmentFor`. На мобильном день осмотра добавляет заказ в список дня через `plannerOrderHasInspectionDay` (чип «Осмотр» + время осмотра вместо «с дд.мм»); в `monthItemsByDay` то же условие (месячный вид сейчас скрыт флагом). Тесты: `autoservicePlannerLayout.test.js`, `AutoservicePlannerPage.test.jsx`.

- Печать документов заказ-наряда (заказ-наряд/счёт/УПД/чек, `RepairOrder*PrintPage.jsx`) — единый путь `printDocumentSheet`/`downloadPrintSheetPdf` из `src/utils/downloadPrintPdf.js`. «Печать» = скрытый iframe A4: в его документ копируются `<style>`/`<link>` страницы + `attachA4PrintStyles` (`@page margin:0`, лист 210/297мм). **Важно:** правила `@media print` в `index.css`, привязанные к `html.repair-order-print-root`/`html.upd-print-root`, в iframe НЕ действуют (у него свой `<html>` без классов) — они нужны только для прямого Ctrl+P на странице; всё, что обязано сработать на бумаге (`tr { break-inside: avoid }`, `thead` повторяется на каждой странице, `footer`/`.upd-foot` целиком), держится в `attachA4PrintStyles`. Встроенный `<style>@page` в print-страницах — `margin:0`, как в iframe (при margin:10мм лист 210мм обрезался справа). «Скачать PDF» = html2canvas(×3) → jsPDF: картинка режется на страницы по границам строк (`tr`, `footer`, `.upd-foot` — верх элемента как точка разрыва, допуск ~3px), порог 0.5мм отсекает фантомную пустую страницу. Таблица УПД — `table-layout:fixed`, все 16 ширин заданы в `<colgroup>` явно: колонки под `colSpan` («Единица», «Страна») без `<col>` делили остаток поровну с «Наименованием» и сдавливали его до ~8%. Значения реквизитов в клон переносит `copyFormValues` → `flattenFormFields` (input → span с подчёркиванием).

### 7.3 Автосервис / склад

- `warehouse` показывает закупочную цену; `expenses` — продажную.
- Для `warehouse` таблиц компактный стиль: `Наименование`, `Кол-во`, `Цена`, `Сумма`.
- `Сумма = Цена × Кол-во`.
- Возврат доступен внутри модали позиции.
- **Важно:** в модели `AutoserviceWarehouseItem` есть колонка `return_reserved_qty` (денормализованное поле) и property `computed_return_reserved_qty` (сумма по `receipts`). Никогда не использовать `item.return_reserved_qty` как property — это колонка, не требует lazy load. Если нужно вычисляемое значение → `item.computed_return_reserved_qty`. Конфликт имён (колонка vs property) ранее вызывал ошибку 500 при редактировании shop-parts, если relationship `receipts` не был загружен.
- `/autoservice/finance` — табы «Поступления»/«Расходы» (`AutoserviceFinancePage.jsx`); активный таб и фильтр вида расхода (`all`/`salary`/`other`) персистятся в `pageFilterStorage` вместе с периодом. Расходы (`autoservice_expenses`, типы `salary`/`other`, soft-delete): список и маппинг в `services/autoservice_expense_service.py` (`list_autoservice_expenses`, `autoservice_expense_row`, `expense_type_label`, `user_short_name`), Excel — `GET /autoservice/finance/expenses.xlsx` (`autoservice_finance_expenses_xlsx.py`, листы «Сводка»/«Расходы»). PATCH расходов обязан идти через `payload.model_fields_set` — `employee_id: null` и `description: null` только так реально очищаются; при `type != 'salary'` `employee_id` обнуляется всегда. Инфо о зарплате сотрудника — `GET /autoservice/finance/expenses/employee-payroll/{id}?year&month` (месяц берётся из `expense_date` записи, не из фильтра страницы). Для `percent_work`/`daily_rate` — накопительный баланс: «Начислено» = все начисления по заказ-нарядам до конца выбранного месяца, «Выдано» = все зарплатные расходы до той же даты, «Осталось» = реальный долг (месячный срез терял начисления, штампованные прошлым месяцем по `_order_accrual_timestamp`); для `fixed` — оклад и выплаты за выбранный месяц. Pull-to-refresh перечитывает данные активного таба.
- `/autoservice/reports` — на каждой вкладке одна строка тулбара (`ReportsToolbar` в `AutoserviceReportsPage.jsx`): поле поиска, справа кнопка «Фильтры» (`warehousePillButtonClass`, `aria-expanded`), ещё правее — типовой «Экспорт в Excel» (`ReportsExportButton` = `warehousePrimaryButtonClass` + `ml-auto`); поэтому кнопка выгрузки стоит в одной точке на всех разделах и не плывёт по странице. Панель под кнопкой свёрнута по умолчанию и на десктопе, и на мобильном (`filtersOpen` в странице), поэтому период с/по, «Статус» и «Оплата» экономики, месяц и «Скрыть нулевые остатки» остатков, период Росско открываются только по клику. Общий `MobileCollapsibleFilters` на странице больше не используется — он сворачивает только на мобильном; модалки и другие страницы его по-прежнему держат. Счётчик строк («N заказ-нарядов за период», «N позиций») — отдельной строкой под панелью, экспорт туда не возвращается. На «Зарплатах» поиска нет, поэтому в тулбаре только месяц и экспорт, кнопки «Фильтры» там нет.
- Отчёт «Экономика» (`build_order_economics_report`, `GET /autoservice/reports/order-economics` + `.xlsx`) группирует заказ-наряды по **дате закрытия**, а не по дате записи: SQL-`CASE` в запросе и `_order_report_date` в строке совпадают — `completed` (включая легаси `ready`/`issued`) → `status_completed_at`, `cancelled` → `status_cancelled_at`, остальные → `scheduled_end_at`, fallback `scheduled_at`. Переоткрытый заказ (вышел из `completed`, начисления снесены) возвращается к дате конца/записи — устаревший `status_completed_at` у него не считается. Эта же дата отдаётся полем `report_date` в строке и показывается в колонке «Дата» страницы и «Дата закрытия» в xlsx. Период сводки ЗП умышленно другой — `min(scheduled_end_at, status_completed_at)` (раздел 7.6), не унифицировать.

### 7.4 Организации

- Почти все сущности привязаны к `organization_id`.
- Запросы к заказ-нарядам, складам, клиентам и т.д. всегда должны включать фильтр по `organization_id`.

### 7.5 Сессии и токены

- Access JWT живёт `ACCESS_TOKEN_EXPIRE_MINUTES` (30 мин), фронт молча обновляет его через `POST /auth/refresh` при 401 (`apiClient.js`).
- `REFRESH_TOKEN_EXPIRE_DAYS` (default 365) — при каждом refresh продлевается sliding-окно, активный пользователь не разлогинивается.
- Планировщик в `main.py` раз в час вызывает `cleanup_expired_sessions` — удаляет только мёртвые сессии (истёк `refresh_expires_at`, `is_active=False` >24ч, легаси без refresh >24ч). Не возвращать очистку по `last_activity` — это разлогинивает пользователей через сутки неактивности.
- `cleanup_old_user_sessions` — максимум 5 сессий на пользователя с одного IP (на логине).

### 7.6 Начисления ЗП (payroll)

- Начисления **материализуются** в `autoservice_payroll_accruals` — отчёты (`/autoservice/reports/payroll`) и страница сотрудника (`/autoservice/my/payroll`) читают эту таблицу по `accrued_at`, а не считают на лету.
- Создаются при переходе заказа в `completed` (`accrue_order_payroll`), удаляются при выходе из `completed`, удалении заказа и удалении оплаты (`clear_order_accruals`).
- Закрытые заказы (`completed`/`cancelled`) редактировать нельзя: PATCH `repair-orders/{id}` и `.../shop-parts/{id}/manual` отвечают 400. Ветка пересчёта начислений при правке работ завершённого заказа в коде осталась, но сейчас недостижима — при возврате такой правки начисления пересчитываются с тем же `_order_accrual_timestamp`.
- Изменение работ заказа идёт только через `_replace_works` в PATCH — других путей нет.
- Месяц в отчёте = **дата конца** заказ-наряда, но **не позже** факта закрытия: `_order_accrual_timestamp` (роутер заказ-нарядов) отдаёт `min(scheduled_end_at, status_completed_at)`, и этот момент приходит в `accrue_order_payroll` и `accrue_order_contractor_payouts` вместо `server_default`. Работа, сданная 31.10 и закрытая 02.11, остаётся в октябрьской сводке; `min` нужен, чтобы досрочно закрытый заказ с плановой датой конца в будущем не уводил начисление в будущий месяц. Если дату конца не выставили вручную, `record_repair_order_status_timestamp` заполняет её моментом закрытия — тогда правило совпадает с «по дате закрытия». Тесты: `OrderAccrualTimestampTests`. Легаси-начисления, записанные до правила (`accrued_at = now()`), разово переносит `backend/scripts/align_payroll_accrual_dates.py` (по умолчанию только отчёт, `--apply` — запись, `--org` — одна организация): трогает исключительно строки, у которых месяц `accrued_at` ≠ месяц `scheduled_end_at`, потому что внутри месяца остаются расхождения в несколько часов от старых naive-UTC дат конца.
- Колонки `scheduled_end_at` и `status_*_at` в `repair_orders` объявлены в модели как `Column(DateTime)`, но на проде созданы schema-патчами как **TIMESTAMPTZ** (`ensure_repair_order_status_timestamps`, патч лифта): psycopg2 отдаёт их **смещёнными** (+03), тогда как `datetime.now()`, записанный в этом же запросе, — наивный. Любое сравнение/`min()` между ними падает `TypeError: can't compare offset-naive and offset-aware datetimes` (ловил закрытие №119, HTTP 500). Перед сравнением обе величины прогонять через `_normalize_dt` (`app/services/autoservice_work_zone_helpers.py`, он же используется в create/PATCH) — тест `test_mixed_awareness_dates_compare`.
- Отчёт и Excel показывают дату начисления отдельным полем `end_at` (`compute_org_monthly_payroll` → `_end_at`, берётся из `accrued_at` строки начисления — это и есть ключ группировки, поэтому поле всегда совпадает с месяцем в плитке): колонка «Дата конца» в раскрытой строке сотрудника на `/autoservice/reports/payroll` (десктоп + мобильный `ReportField`), лист «По заказ-нарядам» в `payroll.xlsx`, «· дата конца дд.мм.гггг» в `/autoservice/my/payroll`. В карточке заказа (`RepairOrderViewModal`) рядом с «Датой начала»/«Датой конца» выводится ещё и «Дата закрытия» (`status_completed_at` добавлен в `RepairOrderStaffView`) — там она нужна как факт, в отчёте ЗП она не участвует.
- Метки статусов (`status_*_at`) пишутся `datetime.now()` — wall-clock, **не** naive-UTC: колонки объявлены `Column(DateTime)`, а сессия БД и ОС на проде живут в `Europe/Moscow`, так что UTC-значение означалось бы как МСК и уехало на 3 часа назад (тест `test_default_timestamp_is_local_wall_clock` это и сторожит). Уже закрытые на проде строки с уехавшим `status_completed_at` в прошлом остаются как есть.
- `salary_type == "fixed"` (оклад в месяц) **не** участвует в позаказных начислениях: `accrue_order_payroll` не создаёт `work_percent`-строки для таких исполнителей, а отчёты (`compute_org_monthly_payroll`, `compute_employee_stats`), инфо для выдачи (`employee-payroll/{id}` — там «Начислено» = `salary_amount`, без этого оклад вообще не попадал в сумму) и экономика заказов (`_preview_order_payroll`, `_batch_payroll_totals`) их старые начисления игнорируют. Начисления для fixed в базе могли остаться с периода до правила — чистить не обязательно, все читатели их отфильтровывают.

### 7.7 Прайс-лист Drom

- Файл `backend/uploads/drom/<organization_id>/export.xlsx` (публично `https://svoygarage.ru/server/uploads/drom/<org>/export.xlsx`) — **накапливаемый upsert по артикулу**: `POST /organizations/{org}/drom/autoload/export` только добавляет/обновляет строки, сам он ничего не удаляет. Отсюда «в прайс попадают позиции, выписанные через /stock-out» — строка остаётся с тем количеством, которое было на момент выгрузки.
- Выписанные позиции убирает `app/services/drom_price_list.py::reconcile_drom_price_list` (артикул совпал с товаром этой организации при `quantity <= 0` → строка удаляется из файла, при включённой `auto_sync_enabled` отправляется `quantity=0` в Drom API); артикулы сверяются без регистра и лишних пробелов (`_article_key`); строки с артикулами, которых нет в базе, не трогаются (защита вручную загруженных прайсов, в отчёте — `unknown_rows`); товары со ссылкой `product_drom_listing_link` и остатком > 0 дописываются/обновляются — так вернувшаяся на склад позиция (возврат из расхода) снова попадает в прайс. Если под **все** строки файла нашлись выписанные товары, файл не меняется.
- Список организаций для сверки (`_price_list_org_ids`) — каталог `uploads/drom/*` **плюс** distinct `organization_id` из `organization_drom_autoload_cache`, `organization_drom_integration` и `product_drom_listing_link`, поэтому прайс по пути из `cache.saved_path` (вне `uploads/drom`) тоже обрабатывается. Товар, удалённый из базы, оставляет в файле осиротевшую строку — её правят только вручную (`/settings/integration/drom/nomenclature`).
- Запуск: Celery beat `drom-reconcile-price-lists` каждые 15 минут и точечная задача `drom.reconcile_price_list(org_id)` (`app/tasks/drom_tasks.py`), плюс разовая сверка при деплое (`scripts/deploy/update.sh`, `backend/scripts/reconcile_drom_price_lists.py`, `--org <id>` для одной организации). Ручная кнопка «Сверить с остатками» на `/settings/integration/drom/nomenclature` вызывает `POST /organizations/{org}/drom/autoload/reconcile` (синхронный `def`-route, отвечает `{rows, removed, refreshed, unknown_rows, removed_articles, skipped, sync, items}`) и показывает итог через `Toast`.

### 7.8 Уведомления

- Единая in-app лента — таблица `user_notifications`, пишется в `deliver_user_notification` (`app/tasks/notification_tasks.py`) для **любого** события, push/email — отдельные каналы по `notification_prefs` (категории `orders/messages/search/other/autoservice`, см. `EVENT_TO_CATEGORY` в `app/services/notification_service.py`).
- `dispatch_user_notification(..., in_app_only=True)` — только строка ленты без push/email; используется в `broadcast_to_chat`/`broadcast_to_organization` (`app/routers/websocket.py`) для **онлайн**-получателей: сообщение чата теперь всегда попадает в ленту (раньше — только когда юзер офлайн), а push/email уходят только офлайн. Отправитель сообщения уведомление не получает (проверка по `sender_id` в цикле broadcast).
- Чат-уведомления агрегируются: для `chat_message`/`avito_messenger` `_upsert_chat_feed_row` обновляет существующее **непрочитанное** уведомление того же чата (`data.chatId`/`data.avitoChatId`) вместо новой строки — в ленте одна строка на чат с последним сообщением.
- Фильтр ленты по кабинету — параметр `categories` у `GET /notifications/feed` (`NotificationSlice.js`, `MODE_CATEGORIES`): автосервис → `autoservice,messages`; продавец/покупатель/админ → все категории (staff-события автосервиса не-стаффу не приходят, клиентские записи видны всем). В ответе item есть вычисляемое поле `category`.
- Фронт: `NotificationCenterModal` (колокольчик в шапке, поллинг 20 с + мгновенный `fetchNotifications` по WS `message`/`avito_messenger_refresh` из `ChatSlice`, throttle 3 с + задержка 600 мс под Celery), вкладки по категориям, «Непрочитанные», «Показать ещё» (`loadMoreNotifications`, offset). Страница `/profile/notification-center` — та же серверная лента с пагинацией (локальная localStorage-история push больше не используется).

## 8. Типичные ошибки

### 8.1 Заказ-наряды

```python
# Неправильно:
RepairOrder.order_number == 16

# Правильно:
RepairOrder.order_number == "16"
```

### 8.2 Gunicorn

После обновления backend stale workers могут не перезагрузиться по `HUP`. Использовать:

```bash
systemctl restart kroan.service
```

### 8.3 Frontend build

- `Adjacent JSX elements must be wrapped in an enclosing tag` — проверить структуру `&&` условий.
- `'stats' is not defined` — удалить использование переменных, которые больше не вычисляются.

### 8.4 Проверка frontend после деплоя

Использовать `Ctrl+F5`, чтобы сбросить кэш браузера.

### 8.5 Мобильная раскладка: `min-h-dvh` + `flex-1`

- На мобильном скролл живёт в `#root` (`html.mobile-shell`: `body` fixed, `#root { height:100%; overflow-y:auto }`).
- `MobileShellFrame` использует `min-h-dvh` (не `h-dvh`) — высота shell **неопределённая**, поэтому `flex-1` (`flex-basis:0%`) у детей резолвится в `content`, и колонка растёт по контенту вместо ограничения вьюпортом.
- Поэтому «прибитые» экраны (активный чат в `ChatsHubPage`) делаются через `max-lg:fixed max-lg:inset-0` на панели — не через `h-full`/`flex-1`-цепочку.
- Shell на мобильном — `flex-col` контейнер: у прямых детей с `mx-auto` и `width:auto` авто-маргины отключают `stretch`, элемент сжимается до `fit-content` и центрируется. Поэтому `<main>` обязан иметь `w-full` (иначе страницы с узким контентом — настройки, записи — получают широкие боковые отступы).

## 9. Безопасность и процесс

- **Коммиты и push — СТРОГО и ОБЯЗАТЕЛЬНО только по явному разрешению пользователя в чате.** Без разрешения правки остаются в рабочем дереве. Разрешение одноразовое — на конкретный коммит/пуш, на следующий спрашивать снова. По умолчанию после прогона проверок спрашивать «коммитить?».
- **Закрытие задач доски svg-N (MCP `set_task_status` → `done`) — только когда пользователь написал в чате «можешь завершать задачу».** Обязательный пункт перед этим — прогнать релевантные проверки и тесты (backend `python -m unittest ...`, mobile `tsc + eslint + prettier + jest`) и убедиться, что они зелёные. Без прогона тестов задачу завершать нельзя. Пока разрешения нет — задача остаётся `in_progress`.
- **Никогда** не запускать production `update` без явного запроса пользователя.
- **Никогда** не делать `rm -rf`, force-push, `git reset --hard` на локальных пользовательских изменениях, rewrite history, удалять ветки.
- Не трогать базу данных destructive-операциями без подтверждения.
- Сохранять несвязанные рабочие изменения (`scripts/ops/health-monitor.sh`, `.requirements.sha256` и другие пользовательские правки).
- Секреты только в `.env`/секрет-менеджер, никогда в Git.
- Перед деплоем убедиться, что нужные изменения закоммичены и запушены.
- Git: коммиты с чистым сообщением, фокус на «почему», а не «что». Не обновлять `git config`.

### 9.1 Nginx / сервер-харденинг (аудит 23.12.2026)

- **Правило `add_header`:** любой `add_header` внутри location ОТМЕНЯЕТ наследование всех server-level `add_header` (HSTS/nosniff/XFO теряются молча). Поэтому в каждый location со своим `add_header` (Cache-Control, X-Cache-Status) обязателен `include /etc/nginx/snippets/svoygarage-security-headers.conf;` — исходник `docs/nginx/svoygarage-security-headers.conf`, копируется при `update --nginx`. Новый location с `add_header` без этого include = регрессия.
- **Uploads:** в `/server/uploads/` и `/uploads/` стоит `if ($uri ~* \.(svg|html?|xml|xhtml|js|mjs|php\d?|phtml|shtml|wasm)$) { return 403; }` — защита от stored XSS через загруженные файлы (SVG исполняет скрипты в origin сайта). При добавлении новых разрешённых типов в backend-upload'ы не забывать этот список.
- **IP-vhost `195.24.65.251:443`** — полностью `return 444` (проксировал API без лимитов/заголовков; по логам ходили только сканеры). Легитимные клиенты — только по домену. `/sub/` (Marzban Happ) живёт на домене и на порту 2086 — на IP умер, это ок.
- **`:80`**: `default` site = ACME webroot (`/.well-known/acme-challenge/` → `/var/www/html`) + `return 444`; для `svoygarage.ru` — ACME + 301 на https. Certbot renew (webroot) не сломан — acme-location есть в обоих блоках.
- **PostgreSQL** слушает только `localhost` (приложение ходит через pgbouncer :6432); pg_hba: local peer + `host all all 127.0.0.1/32` + `::1/128` scram-sha-256. Правило `0.0.0.0/0 md5` убрано — раньше БД была открыта всем с паролем, держалась только на UFW.
- **UFW:** открыты только 22/80/443/2086 (nginx+ssh+marzban-sub) и 8443/2053/2083 (xray VLESS). Postgres 5432/pgbouncer 6432/redis 6379/radicale 5232/backend 8080 — localhost-only по `ss -tlnp`.
- **OS-updates:** `unattended-upgrades` включён (security auto-install). Ручной `apt upgrade` от 23.12.2026 обновил ~310 пакетов; `reboot-required` по libc6/apparmor/dbus.
- Снапшот конфигов до харденинга: `/root/sec-backup-*` на сервере + `svoygarage.bak.sec-hardening-20261223` в sites-available.
- Полный отчёт и план: `docs/ops/security-audit-2026-12-23.md`.

## 10. Ссылки и ключевые файлы

- `README.md` — быстрый старт
- `backend/.env.example`
- `frontend/my-autoparts/.env.example`
- `scripts/deploy/update.sh`
- `docs/ops/kroan.service`
- `backend/app/utils/repair_order_number.py`
- `backend/app/models/repair_order.py`
- `backend/app/db/schema_patches.py`
- `mobile/build-apk.ps1` — сборка release APK (см. ниже)
- `mobile/app/src/app/appUpdate.ts` — self-update APK в приложении

## 11. Мобильное приложение (`mobile/`)

- **Сборка APK:** `powershell -File mobile\build-apk.ps1` из корня репо (НЕ из `mobile\app` — путь относительный). Скрипт синхронизирует `mobile/app` в `C:\s` (ASCII-путь — кириллица/пробелы в `OneDrive\Рабочий стол` ломают prebuild/Gradle), патчит `signingConfigs.release` и `versionCode`/`versionName` в `android/app/build.gradle`, запускает `gradlew assembleRelease`. Результат — `mobile/releases/sg-autoservice-<version>.apk`. Флаг `-Bump` сам поднимает patch-версию в `app.json` и `versionCode` в build.gradle; `-SkipSync` — сборка без копирования исходников.
- **Подпись:** релизный keystore `mobile/keys/sg-release.jks` + `keystore.properties` (gitignored, не коммитить). Релиз подписан им, НЕ debug-ключом — не удалять `mobile/keys/`.
- **Self-update:** `GET /api/mobile/meta` отдаёт `latest_apk {version,url,notes}` и `min_supported_app_version` из `site_settings` (`mobile_apk_*`). Заполняется в админке «Настройки → Приложение». Приложение при старте (после входа) и по кнопке «Проверить обновление» в «Настройки → О приложении» сравнивает версии, скачивает APK в кэш и открывает системный share/install. «Минимальная версия» — блокирующее обновление.
- **Хостинг APK:** положить файл в `/var/www/my-autoparts/downloads/` на сервере — nginx отдаст его как `https://svoygarage.ru/downloads/<file>.apk`; этот URL прописать в админке.
- **Хранилище токенов:** `src/auth/tokenStore.ts` — SecureStore с таймаутом 3с + зеркало в AsyncStorage (на части устройств SecureStore зависает — была причина «вечной загрузки»).
- **Проверки mobile:** `cd mobile/app && npx tsc --noEmit && npx eslint src App.tsx && npx jest && npx prettier --check "src/**/*.{ts,tsx}" App.tsx`.
- **VIN-каталог и мультикорзины (клиентская часть):** поиск по VIN живёт в `src/api/laximo.ts` (публичные `/public/laximo/*`: by-vin → кандидаты → features → quick-groups | categories → units → details → OEM → `/rossko/GetSearch`). Экраны `ClientVin*` (стек в `RootNavigator`), вход — автодетект VIN в строке `ClientSearchScreen` (`normalizeVinForLookupOrNull` из `utils/vehicleLookup.ts`) и кнопка «Подобрать запчасти по VIN» в `ClientVehicleScreen`. Корзины — как на сайте: `new_parts_baskets` у `/cart/`, CRUD `POST/PATCH/DELETE /cart/new-parts/baskets`, `POST /cart/new-parts/move`, `basket_id` в add/checkout; корзина под авто — `buildVinBasketName` (utils/vinBasket.ts) + `ensureShopBasketByName` (api/partsShop.ts). Удалять непустую корзину backend не даёт — сначала удалить позиции; дефолтную переименовать/удалить нельзя (переименование дефолтной на бэке создаёт новую дефолтную — в UI скрыто).
- **Prettier в mobile:** часть старых файлов (`ClientCartScreen`, `ClientSearchScreen`, `ClientCheckoutScreen`, `ClientPartDetailScreen`, `partsShop.ts`, `RootNavigator`) не отформатирована по prettier — `prettier --check` на них падает до любых правок. Новые файлы форматировать `prettier --write`, в старых править точечно без глобального форматирования (иначе шумный diff).
- **Панель навигации по полям + защита от клавиатуры (21.12.2026):** `shared/components/ui/FieldNav.tsx` — `FieldNavProvider` (стрелки «пред/след поле» + галочка свернуть; iOS — `InputAccessoryView` по `nativeID`, Android — плавающий бар `bottom:0` в сжатом окне, в Modal — `bottom:kbHeight`), `useFieldNavInput` (авто-регистрация в ближайшем провайдере), `useKeyboardReveal` (scrollRef+offset+scrollTo для досролла поля). Подключено автоматически: `AppTextInput` сам регистрируется (`editable={false}` — пропускается в навигации), `Screen` и `Sheet` (Modal!) рендерят провайдер + `automaticallyAdjustKeyboardInsets` (iOS-пустое место под клавиатуру); `LoginScreen` — вручную (у него свой layout). ChatThread без провайдера — один многострочный ввод. Новые библиотеки НЕ добавлялись — чистый JS, едет по OTA.
- **Мёртвая зона тапов от отрицательных margin (23.12.2026):** элемент с `marginTop: -N`, наезжающий на блок ВЫШЕ родительского контейнера (напр. карточка над шапкой-градиентом, когда карточка в ScrollView, начинающемся ниже шапки), вылезает за границы родителя — в эту полосу касания не доставляются (Android и iOS клипают hit-test по бандам родителя). Лечится переносом обоих блоков в ОДИН ScrollView — нахлёст остаётся в границах. Так устроен LoginScreen после переделки: градиент+карточка внутри общего скролла, KAV убран, `automaticallyAdjustKeyboardInsets` на обеих платформах (без KAV двойной компенсации нет).

### 11.1 Приложение продавца (`mobile/seller`) и shared-пакет

- **Shared-код лежит в `mobile/app/shared/`** (api, auth, offline, realtime, storage, theme, components/ui, screens, utils). В автосервисном приложении на старых путях `mobile/app/src/...` оставлены тонкие re-export-шимы; импорт из shared — `@sg/shared/...` (paths в tsconfig + watchFolders в metro). Shared внутри `mobile/app` нарочно: так node_modules резолвятся подъёмом по дереву у обоих приложений.
- **`mobile/seller`** — отдельное Expo-приложение «Свой Гараж · Продавец» (slug `sg-seller`, bundle `ru.svoygarage.seller` Android+iOS). Проверки: `cd mobile/seller && npx tsc --noEmit && npx eslint .`.
- **Гейт по виду организации** в обоих приложениях: после входа `canUseApp(user, kind)` из `shared/auth/appKind` (флаги профиля `organization_is_autoservice` / `organization_is_seller_business` + `cabinet_*_enabled`, админ — везде). Несоответствие → shared `WrongAppScreen` («вы зарегистрированы как X — вам подходит приложение Y»).
- **Модули seller:** заказы (б/у `/sales/used-parts-orders`, новые `/sales/new-parts-orders`, Avito `/sales/avito-orders` + transitions), запчасти (`/products`, `/pending-products` + фото через `POST /upload/photo` → temp_path → `photos[]`), склад (`/stock-ins`, `/stock-outs`, `/inventory/sessions`, `/storage-cells`, скан QR → `/products/label-resolve/{code}`), чаты (`/chats`), уведомления, «Ещё».
- **Склад backend — по одной позиции на запись:** `POST /stock-ins/` и `POST /stock-outs/` принимают ОДИН товар (product_id + storage_location_id + quantity + sale_price; у stock-out ещё organization_id/user_id/movement_date/reason). sale_price>0 = продажа, 0 = списание. Инвентаризация: `POST /inventory/sessions` (storage_location_id, scope_type), строки `count_lines` с `counted_qty`, массовое обновление `POST .../lines/bulk`, завершение `POST .../complete` (`apply_adjustments`).
- **BLE-термопринтер:** `mobile/seller/src/printing/` — `ble.ts` (react-native-ble-plx, первая writable-характеристика, чанки 128b), `escpos.ts` (CP866-энкодер кириллицы + ESC/POS: текст + QR через `GS ( k`, отрез), `printerStore.ts` (выбранный принтер в AsyncStorage). Данные этикетки — `GET /printers/label-data?source=product|pending&id=` (бренд/артикул/имя/код/цена/qr_url/ячейки, без рендера PDF).
- **Дистрибуция:** `mobile/meta?app=seller` читает `site_settings.mobile_seller_*` (колонки добавлены через `ensure_site_settings_mobile_app_columns`). Админ-сборка: `POST /admin/mobile-app/build/start` принимает `{"app": "seller"}` → `scripts/mobile/eas_build_apk.py --app seller` (state `mobile-seller-app-build-job.json`, APK `sg-seller-<v>.apk`). Локально: `mobile\build-apk.ps1 -App seller`. EAS-проект создан: `@khram4uk/sg-seller` (projectId в `mobile/seller/app.json` → `extra.eas.projectId`).
- **EAS Build seller (рабочий путь):** `cd mobile/seller && EXPO_TOKEN=<token> npx eas build --platform android --profile apk --non-interactive`. EAS заливает весь git-репозиторий (shared-код `mobile/app/shared` попадает в архив автоматически). APK: `mobile/releases/sg-seller-<version>.apk`.
- **Локальная Windows-сборка seller — известные грабли:** (1) `expo prebuild` обязательно в ASCII-каталоге (`C:\s-seller`), node_modules должен быть ФИЗИЧЕСКОЙ копией, не junction на OneDrive — junction вызывает зависание prebuild на 100% CPU; (2) `build-apk.ps1 -App seller` сам копирует `mobile/app/shared` → `C:\app\shared` (Metro резолвит `../app/shared`); (3) Gradle может упасть на `checkReleaseDuplicateClasses`/загрузке с dl.google.com — перезапуск помогает; (4) CMake/ninja падает с `mkdir ... No such file or directory` на codegen-путях >260 символов — **решено**: `Sdk\cmake\3.22.1\bin\ninja.exe` заменён на longPathAware ninja 1.12.1 (оригинал — `ninja.exe.bak` рядом); LongPathsEnabled=1 уже стоит в реестре. Если SDK обновят — ninja откатится и ошибка вернётся.
- **update.sh** ставит `npm ci` в `mobile/app` и `mobile/seller` (цикл `setup_mobile_app_dir`).

### 11.2 Приложение водителя эвакуатора (`mobile/evacuator`)

- Отдельное Expo-приложение «Эвакуатор» (slug `evak-driver`, bundle `ru.svoygarage.evacuator`), самодостаточное: свои `src/ui.tsx`/`src/theme.ts`, shared-код не использует. Иконки — `src/icons.tsx` (lucide-react-native; эмодзи оставлены только в выборе категории расхода). Проверки: `cd mobile/evacuator && npx tsc --noEmit`.
- **Self-update:** `src/update/` (`appUpdate.ts` + `AppUpdatePrompt` в App.tsx) — та же схема, что у autoservice/seller: `GET /api/mobile/meta?app=evacuator` читает `site_settings.mobile_evak_*` (колонки в `ensure_site_settings_mobile_app_columns`), скачивание+установка APK через expo-file-system/intent-launcher, в `app.json` — `REQUEST_INSTALL_PACKAGES`.
- **Автопубликация обновления (все 3 приложения):** (а) EAS — `POST /admin/mobile-app/build/start {"app":"evacuator"}` → `eas_build_apk.py --app evacuator` сам кладёт APK в `downloads/` и пишет `mobile_evak_apk_*` (EAS-проект `@khram4uk/evak-driver`, projectId в app.json; в админке «Приложение» — чипы Автосервис/Продавец/Эвакуатор); (б) локальная сборка — в админке кнопка «Загрузить APK» → `POST /admin/mobile-app/apk/upload` (multipart: file, app, [version], [notes]) → `publish_local_apk()` в `mobile_app_build_service` валидирует (PK-сигнатура, версия из имени `sg-evak-X.Y.Z.apk` или поля), кладёт в `frontend/my-autoparts/public/downloads/` + `/var/www/my-autoparts/downloads/` и заполняет `site_settings`. Ручная правка site_settings не нужна.
- **Сборка:** `powershell -File mobile\build-apk.ps1 -App evacuator` (зеркало `C:\e`, APK → `mobile/releases/sg-evak-<v>.apk`). Первая сборка требует `expo prebuild -p android` в BuildDir + `android/local.properties` с `sdk.dir=`; новый шаблон RN уже содержит `signingConfigs.release` — патч скрипта срабатывает только на старом шаблоне.
- **Расчёт маршрута (`/evak/geo/route`, backend `evak_geo.py`):** OSRM на данных OSM + Nominatim; точки без координат геокодятся сервером, fallback «прямая x1.3» кешируется 5 мин (не 24ч), OSRM-результаты — 24ч, retry OSRM 2 раза. Известное ограничение: в промзонах/новостройках OSM-граф разорван и расстояние завышается в 1.5-2 раза относительно Яндекса (пример: Индустрии 64 → Фруктовая 17: OSRM 8.6 vs Яндекс 5.6). Решено (12.2026): поправочные коэффициенты НЕ применять — на здоровых участках OSRM совпадает с Яндексом 1-в-1, равномерная поправка ломает точные маршруты. Системный вариант при необходимости — 2ГИС Routing API (~6700 руб/мес за 10 тыс. маршрутов) как основной провайдер с OSRM-фолбэком.

---

Последнее обновление: 2026-11-13
