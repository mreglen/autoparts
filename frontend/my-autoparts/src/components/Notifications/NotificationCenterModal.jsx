import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import Modal from '../UI/Modal';
import Button from '../UI/Button';
import { parseServerDate } from '../../utils/serverDate';
import { resolveNotificationUrl } from '../../utils/notificationLink';
import {
  closeNotificationCenter,
  fetchNotifications,
  loadMoreNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  openNotificationCenter,
  setHighlightId,
} from '../../redux/slices/NotificationSlice';
import {
  NOTIFICATION_CATEGORY_LABELS,
  NOTIFICATION_CATEGORY_ORDER,
  formatNotificationTime,
  notificationCategory,
  notificationIcon,
} from './notificationMeta';

const POLL_INTERVAL_MS = 20000;
const TOAST_DURATION_MS = 6000;

function sortedNotifications(items) {
  return [...items].sort((a, b) => {
    const da = parseServerDate(a.created_at)?.getTime() || 0;
    const db = parseServerDate(b.created_at)?.getTime() || 0;
    return db - da;
  });
}

export default function NotificationCenterModal() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { token, user } = useSelector((state) => state.auth);
  const { modalOpen, items, unreadCount, status, highlightId, loadingMore, hasMore } = useSelector(
    (state) => state.notifications,
  );
  const [toast, setToast] = useState(null);
  const [activeCategory, setActiveCategory] = useState('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const seenIdsRef = useRef(null);
  const toastTimerRef = useRef(null);
  const highlightTimerRef = useRef(null);

  useEffect(() => {
    if (!token || !user) return undefined;
    dispatch(fetchNotifications());
    const timer = window.setInterval(() => dispatch(fetchNotifications()), POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [dispatch, token, user]);

  useEffect(() => {
    if (modalOpen) {
      dispatch(fetchNotifications());
      setActiveCategory('all');
      setUnreadOnly(false);
    }
  }, [dispatch, modalOpen]);

  useEffect(() => {
    if (!token || !user) {
      dispatch(closeNotificationCenter());
    }
  }, [dispatch, token, user]);

  // Автоочистка подсветки через 2 секунды
  useEffect(() => {
    if (highlightId !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => dispatch(setHighlightId(null)), 2000);
      return () => window.clearTimeout(highlightTimerRef.current);
    }
  }, [highlightId, dispatch]);

  useEffect(() => {
    if (seenIdsRef.current === null) {
      seenIdsRef.current = new Set(items.map((item) => item.id));
      return;
    }
    const fresh = sortedNotifications(items).filter((item) => !seenIdsRef.current.has(item.id));
    items.forEach((item) => seenIdsRef.current.add(item.id));
    if (fresh.length > 0 && !modalOpen) {
      setToast({ item: fresh[0], count: fresh.length });
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), TOAST_DURATION_MS);
    }
  }, [items, modalOpen]);

  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  const categories = useMemo(() => {
    const present = new Set(items.map((item) => notificationCategory(item)));
    return NOTIFICATION_CATEGORY_ORDER.filter((key) => present.has(key));
  }, [items]);

  const visibleItems = useMemo(() => {
    let list = sortedNotifications(items);
    if (activeCategory !== 'all') {
      list = list.filter((item) => notificationCategory(item) === activeCategory);
    }
    if (unreadOnly) {
      list = list.filter((item) => !item.is_read);
    }
    return list;
  }, [items, activeCategory, unreadOnly]);

  if (!token || !user) return null;

  const handleItemClick = (notification) => {
    dispatch(setHighlightId(notification.id));
    if (!notification.is_read) {
      dispatch(markNotificationRead(notification.id));
    }
    const url = resolveNotificationUrl(notification);
    if (url) {
      dispatch(closeNotificationCenter());
      navigate(url);
    }
  };

  const handleToastClick = () => {
    setToast(null);
    dispatch(openNotificationCenter());
  };

  return (
    <>
      {toast ? (
        <button
          type="button"
          onClick={handleToastClick}
          className="fixed left-4 top-4 z-[90] flex max-w-sm items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-left shadow-sg-lg transition hover:bg-surface-subtle"
        >
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
            {notificationIcon(toast.item)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-ink">{toast.item.title}</span>
            <span className="block text-xs text-ink-muted">
              {toast.count > 1 ? `Новых уведомлений: ${toast.count}` : 'Новое уведомление'}
            </span>
          </span>
        </button>
      ) : null}

      <Modal
        open={modalOpen}
        onClose={() => dispatch(closeNotificationCenter())}
        title="Уведомления"
        size="lg"
        className="sm:h-[560px]"
        headerActions={unreadCount > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => dispatch(markAllNotificationsRead())}
          >
            Прочитать все
          </Button>
        ) : null}
      >
        {items.length > 0 ? (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                activeCategory === 'all'
                  ? 'bg-brand-600 text-white'
                  : 'bg-surface-subtle text-ink-soft hover:bg-surface-muted'
              }`}
            >
              Все
            </button>
            {categories.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveCategory(key)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  activeCategory === key
                    ? 'bg-brand-600 text-white'
                    : 'bg-surface-subtle text-ink-soft hover:bg-surface-muted'
                }`}
              >
                {NOTIFICATION_CATEGORY_LABELS[key] || key}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setUnreadOnly((v) => !v)}
              className={`ml-auto rounded-full px-3 py-1 text-xs font-medium transition ${
                unreadOnly
                  ? 'bg-brand-600 text-white'
                  : 'bg-surface-subtle text-ink-soft hover:bg-surface-muted'
              }`}
            >
              Непрочитанные
            </button>
          </div>
        ) : null}

        {status === 'loading' && items.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink-muted">Загрузка…</p>
        ) : visibleItems.length === 0 ? (
          <div className="py-10 text-center">
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-surface-subtle text-ink-faint">
              {notificationIcon({ event_type: 'other' }, 'h-6 w-6')}
            </span>
            <p className="text-sm text-ink-muted">
              {items.length === 0 ? 'Нет уведомлений' : 'Нет уведомлений в этом разделе'}
            </p>
          </div>
        ) : (
          <>
            <ul className="-mx-1 divide-y divide-line-soft">
              {visibleItems.map((notification) => (
                <li key={notification.id}>
                  <button
                    type="button"
                    onClick={() => handleItemClick(notification)}
                    className={`flex w-full items-start gap-3 rounded-lg px-2 py-3 text-left transition ${
                      highlightId === notification.id
                        ? 'bg-brand-200'
                        : notification.is_read
                        ? 'hover:bg-surface-subtle'
                        : 'bg-brand-50/40 hover:bg-brand-50/70'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        notification.is_read
                          ? 'bg-surface-muted text-ink-faint'
                          : 'bg-brand-100 text-brand-700'
                      }`}
                    >
                      {notificationIcon(notification)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span
                          className={`truncate text-sm ${
                            notification.is_read ? 'font-medium text-ink-soft' : 'font-semibold text-ink'
                          }`}
                        >
                          {notification.title}
                        </span>
                        <span className="shrink-0 text-[11px] text-ink-faint">
                          {formatNotificationTime(notification.created_at)}
                        </span>
                      </span>
                      {notification.body ? (
                        <span className="mt-0.5 line-clamp-2 block text-xs text-ink-muted">
                          {notification.body}
                        </span>
                      ) : null}
                    </span>
                    {!notification.is_read ? (
                      <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-label="Непрочитано" />
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
            {hasMore ? (
              <div className="pt-3 text-center">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={loadingMore}
                  onClick={() => dispatch(loadMoreNotifications())}
                >
                  {loadingMore ? 'Загрузка…' : 'Показать ещё'}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Modal>
    </>
  );
}
