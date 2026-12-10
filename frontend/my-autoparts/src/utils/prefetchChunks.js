/**
 * Предзагрузка lazy-чанков ключевых страниц после первой отрисовки.
 *
 * Цель — мгновенные переходы между разделами: чанк уже загружен
 * к моменту клика, Suspense-фолбэк не показывается вообще.
 *
 * Трафик ограничен: грузим только приоритетные страницы, только если
 * соединение не «дорогое» (saveData / 2g), и с паузами между чанками,
 * чтобы не конкурировать с первичными запросами данных.
 */

const CABINET_CHUNKS = [
  () => import('../pages/Autoservice/AutoserviceOrdersPage'),
  () => import('../pages/Autoservice/AutoserviceDashboardPage'),
  () => import('../pages/Autoservice/AutoserviceWarehousePage'),
  () => import('../pages/Autoservice/AutoserviceClientsPage'),
  () => import('../pages/Autoservice/AutoserviceFinancePage'),
  () => import('../pages/Autoservice/AutoserviceReportsPage'),
  () => import('../pages/Autoservice/AutoserviceInspectionsPage'),
  () => import('../pages/Autoservice/AutoservicePlannerPage'),
  () => import('../pages/Dashboard/DashboardPage'),
  () => import('../pages/Sales/SalesOrdersPage'),
  () => import('../pages/Sales/PurchasesOrdersPage'),
  () => import('../pages/MyParts/MyParts'),
  () => import('../pages/Garage/GaragePage'),
  () => import('../pages/Chat/ChatsHubPage'),
];

const PUBLIC_CHUNKS = [
  () => import('../pages/PartDetail/PartDetail'),
  () => import('../pages/AutoParts/VinCatalog/VinCatalogPage'),
  () => import('../pages/Organizations/OrganizationsPage'),
  () => import('../pages/Organizations/OrganizationPublicPage'),
  () => import('../pages/Profile/ProfilePage'),
];

function isCheapConnection() {
  try {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return true;
    if (conn.saveData) return false;
    const type = conn.effectiveType;
    return type !== 'slow-2g' && type !== '2g';
  } catch {
    return true;
  }
}

function scheduleIdle(callback) {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(callback, { timeout: 4000 });
  } else {
    setTimeout(callback, 1500);
  }
}

/**
 * @param {{ authenticated: boolean }} options
 */
export function prefetchKeyChunks({ authenticated } = {}) {
  if (typeof window === 'undefined') return;
  if (!isCheapConnection()) return;

  const chunks = authenticated ? [...CABINET_CHUNKS, ...PUBLIC_CHUNKS] : PUBLIC_CHUNKS;

  let index = 0;
  const loadNext = () => {
    if (index >= chunks.length) return;
    const loader = chunks[index];
    index += 1;
    loader().catch(() => {
      // Предзагрузка — best effort: ошибки сети здесь не важны,
      // реальный lazy-импорт при переходе повторит попытку сам.
    });
    // Пауза между чанками, чтобы не блокировать главный поток
    // и не конкурировать с данными текущей страницы.
    scheduleIdle(() => {
      setTimeout(loadNext, 120);
    });
  };

  scheduleIdle(() => {
    setTimeout(loadNext, 800);
  });
}
