import {
  CABINET_MODE_ADMIN,
  CABINET_MODE_AUTOSERVICE,
  CABINET_MODE_SELLER,
  getCabinetMode,
} from './cabinetMode';

export const CHAT_SCOPES = ['seller', 'autoservice', 'buyer', 'all'];

/** Пространство чатов по текущему режиму кабинета (строгое разделение). */
export function getChatScope(user, options = {}) {
  const cabinetMode = getCabinetMode(user, options);
  if (cabinetMode === CABINET_MODE_SELLER) return 'seller';
  if (cabinetMode === CABINET_MODE_AUTOSERVICE) return 'autoservice';
  if (cabinetMode === CABINET_MODE_ADMIN) return 'all';
  return 'buyer';
}

/** ?scope= из URL перекрывает режим (deep-links); неизвестные значения игнорируются. */
export function resolveChatScope(user, urlScope, options = {}) {
  return CHAT_SCOPES.includes(urlScope) ? urlScope : getChatScope(user, options);
}

/** Канонический базовый путь чатов для режима кабинета. */
export function getChatsBasePathForMode(cabinetMode) {
  if (cabinetMode === CABINET_MODE_SELLER) return '/seller/chats';
  if (cabinetMode === CABINET_MODE_AUTOSERVICE) return '/autoservice/chats';
  return '/chats';
}

/** Канонический путь центра уведомлений для режима кабинета. */
export function getNotificationsBasePathForMode(cabinetMode) {
  if (cabinetMode === CABINET_MODE_SELLER) return '/seller/notifications';
  if (cabinetMode === CABINET_MODE_AUTOSERVICE) return '/autoservice/notifications';
  return '/profile/notification-center';
}

/** Путь относится к разделу чатов (любой из трёх префиксов). */
export function isChatsPath(pathname) {
  const path = String(pathname || '');
  return (
    path === '/chats'
    || path.startsWith('/chats/')
    || path.startsWith('/seller/chats')
    || path.startsWith('/autoservice/chats')
  );
}
