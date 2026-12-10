/**
 * Лёгкий session-wide кеш «stale-while-revalidate» для страниц со списками.
 *
 * Задача: при возврате на страницу или повторном запросе показывать прежние
 * данные мгновенно и обновлять их в фоне, а не заменять контент скелетоном.
 *
 * Правила использования:
 * - Ключ обязан включать пользователя/организацию и все параметры запроса
 *   (фильтры, поиск, сортировку), иначе возможны чужие или нерелевантные данные.
 * - Кеш — только в памяти вкладки (module singleton), ничего не персистится,
 *   поэтому утечки между сессиями нет. Между аккаунтами в одной вкладке
 *   пересечения нет за счёт user/org в ключе.
 * - Данные всегда перепроверяются сетью: кеш — только первое отображение.
 */

const store = new Map();
const DEFAULT_TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 200;

export function readStaleCache(key, ttlMs = DEFAULT_TTL_MS) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > ttlMs) {
    store.delete(key);
    return null;
  }
  return entry.data;
}

export function writeStaleCache(key, data) {
  if (store.size >= MAX_ENTRIES) {
    // удаляем самую старую запись
    let oldestKey = null;
    let oldestTs = Infinity;
    store.forEach((entry, k) => {
      if (entry.ts < oldestTs) {
        oldestTs = entry.ts;
        oldestKey = k;
      }
    });
    if (oldestKey != null) store.delete(oldestKey);
  }
  store.set(key, { ts: Date.now(), data });
}

export function invalidateStaleCache(keyPrefix) {
  store.forEach((_, k) => {
    if (k.startsWith(keyPrefix)) store.delete(k);
  });
}

export function clearStaleCache() {
  store.clear();
}
