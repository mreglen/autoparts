# Отчёт по нагрузке сервера svoygarage (195.24.65.251) — 12.12.2026

Снимок: load average 3.8–3.9 на 4 vCPU (~95% ядер под нагрузкой), RAM 7.8G (занято ~3G, свободно 437Mi + 4.9G кэш), swap почти не используется. Диск 90G — занято 39G (43%).

## Что грузит CPU

| Процесс | CPU | Что делает |
|---|---|---|
| postgres (autoparts) | до ~43% на сессию | Тяжёлые SELECT'ы по `new_parts_seo_cards` (192k строк / 263MB) и `seo_rossko_seed_queue` (83k / 595MB) |
| celery worker (solo) | ~22% постоянно | `seo.run_new_parts_sync_batch`: батч ~490 сек, обрабатывает ~22 позиции за проход |
| gunicorn ×3 | ~15% каждый | API; в логах slow request `GET /api/admin/server-stats` ~7.7с |
| pgbouncer | ~8% | прокси к PG, спам connect/close в syslog |
| marzban-vpn-bot, alert-bot, tor | 2–4% | фоновые сервисы VPN/алертов |

### Корень проблемы с нагрузкой

Таск `seo.run_new_parts_sync_batch` запускается по расписанию с `batch_interval_minutes=2`, но один батч выполняется ~490 секунд (>8 мин). Задачи приходят быстрее, чем завершаются → celery работает без перерыва, а каждый проход дёргает большие SELECT'ы по SEO-таблицам → postgres жрёт CPU. При этом результат почти нулевой: `created: 0, processed: 22`.

Варианты снижения нагрузки (без удаления данных):
- увеличить `batch_interval_minutes` в `seo_new_parts_sync_settings` (сейчас 2) до 10–15 — нагрузка упадёт кратно;
- посмотреть, почему батч работает 490с при `rossko_delay_sec=0.2` — вероятно внутри прохода есть тяжёлые запросы/задержки не по настройке;
- добавить индексы/кэш для повторяющихся SELECT по `new_parts_seo_cards` (count/full scan на 263MB).

## Что занимает диск и что можно чистить

Легенда безопасности: ✅ безопасно · ⚠️ с осторожностью · ❌ рискованно

| Где | Размер | Эффект | Безопасность | Комментарий |
|---|---|---|---|---|
| `backend/backups/` | 5.5G (17 дампов с окт.) | ~4G | ⚠️ | Удалять старые, оставить 2–3 последних. Это единственные дампы БД+uploads — не удалять всё! Лучше настроить ротацию. |
| `/var/lib/snapd` | 4.4G | ~2–3G | ⚠️ | Удалённые(disabled) ревизии snap: `snap list --all \| awk '/disabled/{print $1,$3}'` → `snap remove --revision`. На сервере GUI-снапы (firefox, gnome-*) вообще не нужны, но полное удаление snapd лучше не делать вслепую. |
| `/var/log/journal` | 2.7G | ~2.4G | ✅ | `journalctl --vacuum-size=300M` — чистит архив журналов, активный лог остаётся. |
| `/var/log/syslog*` | ~2.5G | ~2G | ✅/⚠️ | Спамит UFW BLOCK (58k строк за сессию) и pgbouncer. Старые syslog.N.gz удалить/отротейтить; заодно уменьшить логирование UFW (`ufw logging off` или направить в ufw.log). |
| `~fast/.cache` | 1.6G | ~1.2G | ⚠️ | `ms-playwright` 1.2G — браузеры для Playwright. Если на сервере playwright не гоняется — удалять смело. `dotslash` 395M. `pip` 39M — safe. |
| `~fast/.npm` | 1.4G | 1.4G | ✅ | `npm cache clean --force` — кэш, перекачается при сборке. |
| `/root/.vscode-server` + `~fast/.vscode-server` | ~2.6G | до 2.6G | ⚠️ | IDE-серверы VS Code/Devin. Удаление безопасно, но при следующем входе через редактор скачаются заново. |
| `backend/uploads/temp/` | 568M (671 файл >7 дней) | ~560M | ⚠️ | Временные файлы загрузок/импорта. Удалять только старые (`-mtime +7`), свежие могут быть активными загрузками. |
| `/var/cache/apt` | 520M | ~520M | ✅ | `apt clean` — 100% безопасно. |
| `/root/.devin-server` | 691M | ~690M | ⚠️ | Агент Devin на сервере. Переустановится при подключении. |
| docker/containerd | ~640M | ~100–500M | ⚠️ | `docker system prune` для неиспользуемых образов (есть 1 висячий на ~101M). containerd 537M — смотреть что использует (возможно marzban). |
| `.git` | 728M | ~200–300M | ✅ | `git gc --aggressive --prune=now` — сожмёт объекты. |
| БД: `seo_rossko_seed_queue` | 595MB | до ~500MB | ⚠️ | Пурж обработанных строк очереди — только через осмысленный DELETE (не трогать pending). |
| БД: `new_parts_seo_sync_log` | 85MB | ~60MB | ⚠️ | Логи синхронизации старше N дней можно удалить. |

## Что уже сделано

- Устранён restart-цикл `kroan.service` (40 падений из-за дедлока schema-patches между 3 воркерами gunicorn): патч `ensure_repair_order_numbers_per_org` стал идемпотентным + весь блок патчей под `pg_advisory_lock`. Деплой `40dd4233` — бэкенд готов за 10с, все health-check 200.
- Запущен `backend/clean_quick.sh` — почищены `__pycache__`/`*.pyc` в `backend/app`.

## Быстрый безопасный набор команд (~6–8G)

```bash
journalctl --vacuum-size=300M
apt clean
npm cache clean --force            # от fast и от root
rm -rf /home/fast/.cache/ms-playwright /home/fast/.cache/dotslash
find /home/fast/autoparts/backend/uploads/temp -type f -mtime +14 -delete
# backups: оставить 2 последних db- и uploads-дампа
cd /home/fast/autoparts && git gc --aggressive --prune=now
```
