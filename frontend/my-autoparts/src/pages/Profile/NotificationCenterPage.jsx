import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiRequest } from '../../utils/apiClient';
import { readStaleCache, writeStaleCache } from '../../utils/staleDataCache';
import { useSelector } from 'react-redux';
import { getCabinetMode } from '../../utils/cabinetMode';
import { getNotificationsBasePathForMode } from '../../utils/chatScope';
import { useAuthReady } from '../../hooks/useAuthReady';
import {
  ProfileBlock,
  profilePageShell,
  profilePrimaryBtn,
} from './profileUi';
import { resolveNotificationUrl } from '../../utils/notificationLink';
import {
  NOTIFICATION_CATEGORY_LABELS,
  formatNotificationTime,
  notificationCategory,
  notificationIcon,
} from '../../components/Notifications/notificationMeta';

const PAGE_SIZE = 30;

function NotificationRow({ notification, onOpen }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(notification)}
        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50"
      >
        <span
          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
            notification.is_read
              ? 'bg-gray-100 text-gray-400'
              : 'bg-indigo-50 text-indigo-600'
          }`}
        >
          {notificationIcon(notification)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span
              className={`truncate text-[15px] ${
                notification.is_read ? 'font-medium text-gray-700' : 'font-semibold text-gray-900'
              }`}
            >
              {notification.title}
            </span>
            <span className="shrink-0 text-[11px] text-gray-400">
              {formatNotificationTime(notification.created_at)}
            </span>
          </span>
          {notification.body ? (
            <span className="mt-0.5 line-clamp-2 block text-sm text-gray-600">{notification.body}</span>
          ) : null}
          <span className="mt-1 block text-[11px] uppercase tracking-wide text-gray-400">
            {NOTIFICATION_CATEGORY_LABELS[notificationCategory(notification)] || 'Прочее'}
          </span>
        </span>
        {!notification.is_read ? (
          <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-indigo-500" aria-label="Непрочитано" />
        ) : null}
      </button>
    </li>
  );
}

export default function NotificationCenterPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const autoserviceOrganizationId = useSelector((state) => state.publicInfo?.autoserviceOrganizationId || null);
  const { user, isReady } = useAuthReady();
  const cabinetMode = getCabinetMode(user, { autoserviceOrganizationId });
  const scopeParam = ['buyer', 'seller', 'autoservice'].includes(cabinetMode) ? cabinetMode : null;
  const canonicalPath = getNotificationsBasePathForMode(cabinetMode);

  // Канонизация пути центра уведомлений под текущий режим.
  useEffect(() => {
    if (!user) return;
    if (location.pathname === canonicalPath) return;
    navigate(`${canonicalPath}${location.search || ''}`, { replace: true });
  }, [user, canonicalPath, location.pathname, location.search, navigate]);
  const notifCacheKey = `notif-feed:${user?.organization_id || user?.id || 'boot'}:${scopeParam || ''}`;
  const [initialCache] = useState(() => readStaleCache(notifCacheKey));
  const [items, setItems] = useState(() => initialCache?.items || []);
  const [unreadCount, setUnreadCount] = useState(() => initialCache?.unreadCount || 0);
  const [loading, setLoading] = useState(() => !initialCache);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const load = useCallback(async (offset = 0, append = false) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError('');
    try {
      const scopeQs = scopeParam ? `&scope=${encodeURIComponent(scopeParam)}` : '';
      const data = await apiRequest(`/notifications/feed?limit=${PAGE_SIZE}&offset=${offset}${scopeQs}`);
      const page = Array.isArray(data?.items) ? data.items : [];
      setItems((prev) => {
        if (!append) return page;
        const known = new Set(prev.map((item) => item.id));
        return [...prev, ...page.filter((item) => !known.has(item.id))];
      });
      const nextUnread = Number(data?.unread_count) || 0;
      setUnreadCount(nextUnread);
      setHasMore(page.length >= PAGE_SIZE);
      if (!append) {
        writeStaleCache(notifCacheKey, { items: page, unreadCount: nextUnread });
      }
    } catch (err) {
      setError(err?.detail || err?.message || 'Не удалось загрузить уведомления');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [scopeParam, notifCacheKey]);

  useEffect(() => {
    if (user) load(0);
  }, [user, load]);

  const handleOpen = useCallback(
    async (notification) => {
      if (!notification.is_read) {
        setItems((prev) =>
          prev.map((item) => (item.id === notification.id ? { ...item, is_read: true } : item)),
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
        try {
          await apiRequest(`/notifications/feed/${notification.id}/read`, { method: 'POST' });
        } catch {
          /* ignore */
        }
      }
      const url = resolveNotificationUrl(notification);
      if (url) navigate(url);
    },
    [navigate],
  );

  const handleReadAll = useCallback(async () => {
    setItems((prev) => prev.map((item) => ({ ...item, is_read: true })));
    setUnreadCount(0);
    try {
      await apiRequest('/notifications/feed/read-all', { method: 'POST' });
    } catch (err) {
      setError(err?.detail || err?.message || 'Ошибка');
    }
  }, []);

  if (!isReady) {
    return (
      <div className={`${profilePageShell} animate-pulse`}>
        <div className="h-40 rounded-xl bg-gray-100" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className={profilePageShell}>
        <ProfileBlock>
          <div className="px-4 py-10 text-center">
            <p className="text-[15px] text-gray-900">Войдите в аккаунт</p>
            <Link to="/auth" className={`${profilePrimaryBtn} mt-4`}>
              Войти
            </Link>
          </div>
        </ProfileBlock>
      </div>
    );
  }

  return (
    <div className={profilePageShell}>
      <ProfileBlock>
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-3.5">
          <div>
            <p className="text-[15px] font-medium text-gray-900">Уведомления</p>
            <p className="mt-0.5 text-xs text-gray-400">
              {unreadCount > 0 ? `Непрочитанных: ${unreadCount}` : 'Все уведомления прочитаны'}
            </p>
          </div>
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={handleReadAll}
              className="shrink-0 text-sm font-medium text-brand-600 hover:text-brand-700"
            >
              Прочитать все
            </button>
          ) : null}
        </div>

        {error ? <p className="px-4 py-3 text-sm text-red-600">{error}</p> : null}

        {loading && items.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-gray-500">Загрузка…</div>
        ) : items.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-400">
              {notificationIcon({ event_type: 'other' }, 'h-6 w-6')}
            </span>
            <p className="text-sm text-gray-500">Пока нет уведомлений</p>
          </div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {items.map((item) => (
              <NotificationRow key={item.id} notification={item} onOpen={handleOpen} />
            ))}
          </ul>
        )}

        {!loading && hasMore ? (
          <div className="border-t border-gray-100 px-4 py-3 text-center">
            <button
              type="button"
              onClick={() => load(itemsRef.current.length, true)}
              disabled={loadingMore}
              className="text-sm font-medium text-brand-600 hover:text-brand-700 disabled:opacity-60"
            >
              {loadingMore ? 'Загрузка…' : 'Показать ещё'}
            </button>
          </div>
        ) : null}
      </ProfileBlock>

      <p className="mt-4 px-1 text-xs text-gray-400">
        Каналы и категории — в{' '}
        <Link to="/profile/notifications" className="text-brand-600 hover:underline">
          настройках уведомлений
        </Link>
        .
      </p>
    </div>
  );
}
