# Перенос проекта на другой ПК

Инструкция по переезду: забрать проект на втором компьютере, сделать там мерж, вернуться и продолжить работу здесь.

## 0. Текущее состояние (уже сделано)

- Ветка `celery_update` полностью запушена в `origin` (`https://github.com/mreglen/autoparts.git`), рабочее дерево чистое.
- Локальные stash'и перенесены на GitHub как ветки (сами stash'и остались в этом репо):

  | Ветка | Содержимое |
  |---|---|
  | `wip/stash-0-email-invoice` | email-настройки автосервиса, печать инвойсов |
  | `wip/stash-1-cabinets` | большой WIP: уведомления, mobile |
  | `wip/stash-2` | «фыв» |
  | `wip/stash-3-warehouse-price` | закупочные цены на складе |
  | `wip/stash-4-gh-desktop` | мусорный stash GitHub Desktop на master |

## 1. Что git НЕ переносит — скопировать вручную

Скопировать (флешка / зашифрованный архив / облако) по тем же путям в клоне:

| Файл | Размер | Зачем |
|---|---|---|
| `backend/.env` | 4K | конфиг backend: БД, Redis, EXPO_TOKEN и пр. |
| `frontend/my-autoparts/.env` | 1K | конфиг frontend |
| `frontend/my-autoparts/.env.local-backend` | 1K | вариант env под локальный backend |
| `frontend/my-autoparts/.env.production` | 1K | прод-вариант env |
| `.devin/mcp_config.local.json` | 4K | ключи MCP-серверов — без него в Devin на новом ПК не поднимутся svoygarage/penpot |
| `mobile/keys/` | ~5K | keystore, APNs key (.p8), Firebase JSON — для сборок APK/EAS |

Опционально (нужны только для работы с реальными данными):

| Папка | Размер | Зачем |
|---|---|---|
| `backend/uploads/` | ~126M | загруженные файлы (картинки и пр.) |
| `backend/var/` | 1K | state джобов (например, mobile-app-build-job.json) |

> Эти файлы в `.gitignore` и в репозиторий не попадут — не пытаться их коммитить.

## 2. На втором ПК

```bash
# ВАЖНО: клонировать в папку ВНЕ OneDrive!
git clone https://github.com/mreglen/autoparts.git
cd autoparts
git checkout celery_update
```

Затем:

1. Скопировать файлы из раздела 1 по тем же путям.
2. Открыть папку в Devin Desktop (Open Folder).
3. Установить зависимости по AGENTS.md:

```bash
# Backend
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1        # Windows
pip install -r requirements.txt

# Frontend
cd ..\frontend\my-autoparts
npm ci
```

4. Если нужны изменения из stash'ей:

```bash
git stash apply wip/stash-1-cabinets   # любая из wip/stash-*
```

5. Делать мерж как обычно, результат — `git push origin <ветка>`.

## 3. Возврат на этот ПК

```bash
git pull
```

После того как wip-ветки станут не нужны — подчистить remote и локальные ссылки:

```bash
git push origin --delete wip/stash-0-email-invoice wip/stash-1-cabinets wip/stash-2 wip/stash-3-warehouse-price wip/stash-4-gh-desktop
git branch -D wip/stash-0-email-invoice wip/stash-1-cabinets wip/stash-2 wip/stash-3-warehouse-price wip/stash-4-gh-desktop
```

## 4. Предупреждения

- **OneDrive:** этот репозиторий лежит в `OneDrive\Рабочий стол`. На втором ПК клонировать строго в папку вне OneDrive — иначе частичная синхронизация может побить `.git`.
- **Секреты:** `.env` и `mobile/keys/` переносить только безопасным способом, никогда не коммитить.
- **БД:** на втором ПК потребуется своя PostgreSQL/Redis (или доступ к внешней) — строки подключения в `backend/.env`.
