import React from 'react';
import { parseServerDate } from '../../utils/serverDate';
import { BellIcon } from './NotificationBellButton';

export const NOTIFICATION_CATEGORY_LABELS = {
  orders: 'Заказы',
  messages: 'Сообщения',
  search: 'Подписки',
  autoservice: 'Автосервис',
  other: 'Прочее',
};

export const NOTIFICATION_CATEGORY_ORDER = ['messages', 'orders', 'autoservice', 'search', 'other'];

const ORDER_EVENTS = new Set(['new_order_seller', 'order_status_buyer', 'return_request_seller', 'return_status_buyer']);
const MESSAGE_EVENTS = new Set(['chat_message', 'avito_messenger']);
const AUTOSERVICE_EVENTS = new Set([
  'autoservice_planner_daily',
  'autoservice_new_inspection',
  'autoservice_booking_accepted',
  'autoservice_booking_confirmed',
  'autoservice_booking_cancelled',
  'autoservice_booking_reminder',
  'autoservice_booking_cancelled_staff',
  'autoservice_application_reviewed',
  'repair_order_status_changed',
]);
const SEARCH_EVENTS = new Set(['search_subscription_match']);

export function notificationCategory(notification) {
  if (notification?.category) return notification.category;
  const eventType = notification?.event_type;
  if (AUTOSERVICE_EVENTS.has(eventType)) return 'autoservice';
  if (MESSAGE_EVENTS.has(eventType)) return 'messages';
  if (ORDER_EVENTS.has(eventType)) return 'orders';
  if (SEARCH_EVENTS.has(eventType)) return 'search';
  return 'other';
}

export function notificationIcon(notification, className = 'h-4 w-4') {
  const category = notificationCategory(notification);
  const eventType = notification?.event_type;
  const cls = className;
  if (category === 'autoservice' || AUTOSERVICE_EVENTS.has(eventType)) {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    );
  }
  if (category === 'messages' || MESSAGE_EVENTS.has(eventType)) {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      </svg>
    );
  }
  if (category === 'orders' || ORDER_EVENTS.has(eventType)) {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
      </svg>
    );
  }
  if (category === 'search' || SEARCH_EVENTS.has(eventType)) {
    return (
      <svg className={cls} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z" />
      </svg>
    );
  }
  return <BellIcon className={cls} />;
}

function pluralRu(n, forms) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

export function formatNotificationTime(value) {
  const date = parseServerDate(value);
  if (!date) return '';
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 60_000) return 'только что';
  if (diffMs < 3_600_000) {
    const mins = Math.floor(diffMs / 60_000);
    return `${mins} ${pluralRu(mins, ['минуту', 'минуты', 'минут'])} назад`;
  }
  if (diffMs < 86_400_000) {
    const hours = Math.floor(diffMs / 3_600_000);
    return `${hours} ${pluralRu(hours, ['час', 'часа', 'часов'])} назад`;
  }
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  if (date.getTime() >= startOfToday.getTime() - 86_400_000) {
    return 'вчера';
  }
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
