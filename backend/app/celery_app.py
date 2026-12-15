from celery import Celery
from celery.schedules import crontab
from app.core.config import settings
import logging

# Ensure ORM relationships resolve in worker processes (no FastAPI router imports).
import app.models  # noqa: F401

logger = logging.getLogger(__name__)

celery_app = Celery(
    'autoparts',
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
    include=[
        'app.tasks.photo_tasks',
        'app.tasks.video_tasks',
        'app.tasks.avito_tasks',
        'app.tasks.chat_media_tasks',
        'app.tasks.yandex_feed_tasks',
        'app.tasks.seo_tasks',
        'app.tasks.analytics_tasks',
        'app.tasks.notification_tasks',
        'app.tasks.search_subscription_tasks',
        'app.tasks.autoservice_notification_tasks',
        'app.tasks.autoservice_caldav_tasks',
        'app.tasks.autoservice_invoice_email_tasks',
        'app.tasks.autoservice_invoice_share_tasks',
        'app.tasks.drom_tasks',
        'app.tasks.geocode_tasks',
        'app.tasks.marzvpn_tasks',
    ]
)


celery_app.conf.update(
    broker_url=settings.CELERY_BROKER_URL,
    result_backend=settings.CELERY_RESULT_BACKEND,
    task_serializer='json',
    accept_content=['json'],
    result_serializer='json',
    timezone='UTC',
    enable_utc=True,
    task_track_started=True,
    task_time_limit=600,  # Увеличено до 10 минут для обработки видео
    worker_prefetch_multiplier=1,  # Брать по 1 задаче на воркер (важно для больших задач!)
    broker_transport_options={
        'visibility_timeout': 3600,
        'socket_connect_timeout': 3,
        'socket_timeout': 3,
    },
    broker_connection_retry_on_startup=True,
    # HIGH PERFORMANCE OPTIMIZATIONS
    worker_max_tasks_per_child=50,  # Перезапускать воркеры каждые 50 задач (предотвращает утечки памяти)
    task_acks_late=True,  # Подтверждать задачи ПОСЛЕ выполнения (надежность)
    task_reject_on_worker_lost=True,  # Повторять при падении воркера
    worker_send_task_events=True,  # Отправлять события для мониторинга
    # Оптимизация для параллельной обработки
    task_compression='gzip',  # Сжимать данные задач (быстрее передача)
    result_expires=3600,  # Истечение результатов через 1 час (экономия памяти)
    broker_pool_limit=100,  # Увеличить пул соединений с брокером
    beat_schedule={
        "analytics-monthly-query-review": {
            "task": "analytics.run_monthly_query_review",
            "schedule": crontab(day_of_month=1, hour=3, minute=0),
        },
        # Напоминания клиентам о записи на завтра — ежедневно в 10:00 МСК (07:00 UTC)
        "autoservice-booking-reminders": {
            "task": "autoservice.send_booking_reminders",
            "schedule": crontab(hour=7, minute=0),
        },
        # CalDAV: reconcile коллекций Radicale со списком записей — каждые 5 минут
        "autoservice-caldav-sync-all": {
            "task": "autoservice.sync_caldav_all",
            "schedule": crontab(minute="*/5"),
        },
        # Переадресация ответов клиентов на счета — каждые 3 минуты
        "autoservice-forward-invoice-replies": {
            "task": "autoservice.forward_invoice_replies",
            "schedule": crontab(minute="*/3"),
        },
        # Прайс-листы Drom сверяются APScheduler'ом в gunicorn-лидере
        # (main.py, job drom_reconcile_price_lists) — в beat не дублируем.
        # marzvpn.verify_keys_authenticity — отдельный beat бота (redis db/2),
        # чтобы не дублировать с marzban-vpn-bot-celerybeat.
    },
)


logger.info(f"Celery broker URL: {settings.CELERY_BROKER_URL}")
logger.info(f"Celery result: {settings.CELERY_RESULT_BACKEND}")
