import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { apiAxios, apiRequest } from '../../utils/apiClient';
import { readStaleCache, writeStaleCache } from '../../utils/staleDataCache';
import { useAuthReady } from '../../hooks/useAuthReady';
import PurchaseOrderCard, { PurchaseOrdersEmptyState } from '../../components/PurchaseOrderCard/PurchaseOrderCard';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
import RepairOrderPickerModal from '../../components/Autoservice/RepairOrderPickerModal';
import { buildUnifiedOrders, getUnifiedOrderKey } from '../../utils/orderSourceMeta';
import { getGarageDeliveryInfo, normalizeNewPartsCustomerStatus, getGarageStatusColor, getGarageStatusName, getUsedOrderBuyerHint, getNewOrderBuyerHint } from '../../utils/garageOrderUi';
import { fetchAvitoChatProductLink } from '../../redux/slices/AvitoChatSlice';
import { isUsedOrderReturnEligible, TERMINAL_RETURN_STATUSES } from '../../utils/returnStatusUi';
import { openOrderItemProductFlow } from '../../utils/avitoProductFlow';
import { subscribeToPushNotifications } from '../../redux/slices/ChatSlice';
import { isOrganizationStaff } from '../../utils/clientMarkupUtils';
import { userHasAutoserviceOrganization } from '../../utils/sellerAutoserviceMode';
import {
  groupPurchaseSelections,
  importPurchaseGroupsToAutoserviceWarehouse,
  linkedRepairOrderFromItems,
  purchaseSelectionKey,
  saveLinkedRepairOrder,
} from '../../utils/repairOrderPurchaseDraft';
import {
  warehousePageClass,
  warehousePillControlClass,
  warehouseToolbarClass,
} from '../../utils/warehouseListUi';
import { SkeletonHeaderStats, SkeletonListCards } from '../../components/UI';
import { MOBILE_PULL_REFRESH_EVENT } from '../../utils/mobileRouteRefresh';

const ACTIVE_STATUSES = new Set([
  'pending',
  'confirmed',
  'assembled',
  'ready_for_pickup',
  'shipped',
  'new_waiting_confirmation',
  'new_assembling',
  'new_shipped',
  'new_awaiting_arrival',
  'new_ready_for_pickup',
]);
const COMPLETED_STATUSES = new Set(['delivered', 'closed', 'new_received']);

const STATUS_FILTER_OPTIONS = [
  { id: 'all', label: 'Все' },
  { id: 'active', label: 'В работе' },
  { id: 'completed', label: 'Завершённые' },
  { id: 'rejected', label: 'Отменённые' },
];

const statusFilterButtonClass = (active) =>
  `inline-flex h-9 shrink-0 items-center rounded-full px-4 text-sm font-medium transition ${
    active
      ? 'bg-white text-gray-900 shadow-sm ring-1 ring-gray-200'
      : 'text-gray-600 hover:bg-white/60 hover:text-gray-900'
  }`;

function OrdersHeaderStats({ stats, formatPrice }) {
  return (
    <div className="grid grid-cols-3 gap-4 sm:flex sm:shrink-0 sm:gap-8">
      <div className="text-center">
        <div className="text-2xl font-bold tabular-nums text-gray-900 leading-none sm:text-[1.75rem]">{stats.total}</div>
        <div className="mt-1.5 text-xs text-gray-500 sm:text-sm">Всего</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold tabular-nums text-indigo-600 leading-none sm:text-[1.75rem]">{stats.activeCount}</div>
        <div className="mt-1.5 text-xs text-gray-500 sm:text-sm">В работе</div>
      </div>
      <div className="text-center">
        <div className="text-xl font-bold tabular-nums text-gray-900 leading-none sm:text-[1.75rem]">{formatPrice(stats.totalSum)}</div>
        <div className="mt-1.5 text-xs text-gray-500 sm:text-sm">Сумма</div>
      </div>
    </div>
  );
}

function formatDate(dateString) {
  if (!dateString) return '—';
  return new Date(dateString).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatPrice(amount) {
  return `${Number(amount || 0).toLocaleString('ru-RU')} ₽`;
}

function matchesStatusFilter(order, filterId, source = 'used') {
  const code = source === 'new'
    ? normalizeNewPartsCustomerStatus(order.status_code)
    : (order.status_code || 'pending');
  if (filterId === 'all') return true;
  if (filterId === 'active') return ACTIVE_STATUSES.has(code);
  if (filterId === 'completed') return COMPLETED_STATUSES.has(code);
  if (filterId === 'rejected') return code === 'rejected';
  return true;
}

export default function PurchasesOrdersPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { isReady, isAuthenticated } = useAuthReady();
  const user = useSelector((state) => state.auth.user);
  const canLinkRepairOrder = isOrganizationStaff(user) && userHasAutoserviceOrganization(user);
  const purchCacheScope = user?.organization_id || user?.id || 'boot';
  const [initialCache] = useState(() => readStaleCache(`purch-orders:${purchCacheScope}`));
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const [usedOrders, setUsedOrders] = useState(() => initialCache?.used || []);
  const [newOrders, setNewOrders] = useState(() => initialCache?.new || []);
  const [expandedOrderKey, setExpandedOrderKey] = useState(null);
  const [newOrdersLoadFailed, setNewOrdersLoadFailed] = useState(false);
  const [statusFilter, setStatusFilter] = useState('active');
  const [searchParams] = useSearchParams();
  const deepLinkOrderKeyRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeReturnOrderIds, setActiveReturnOrderIds] = useState(new Set());
  const [selectedItemKeys, setSelectedItemKeys] = useState(new Set());
  const [repairPickerOpen, setRepairPickerOpen] = useState(false);
  const [warehouseImportLoading, setWarehouseImportLoading] = useState(false);
  const [warehouseMessage, setWarehouseMessage] = useState('');
  const [pickerLinkedOrder, setPickerLinkedOrder] = useState(null);

  useEffect(() => {
    if (!isReady || !isAuthenticated) return;
    dispatch(subscribeToPushNotifications({ prompt: true }));
  }, [dispatch, isReady, isAuthenticated]);

  useEffect(() => {
    if (!isReady) return;
    if (!isAuthenticated) {
      navigate('/auth', { replace: true });
    }
  }, [isReady, isAuthenticated, navigate]);

  const hasPurchDataRef = useRef(Boolean(initialCache));
  useEffect(() => {
    if (usedOrders.length || newOrders.length) {
      hasPurchDataRef.current = true;
      writeStaleCache(`purch-orders:${purchCacheScope}`, { used: usedOrders, new: newOrders });
    }
  }, [usedOrders, newOrders, purchCacheScope]);

  const fetchAll = useCallback(async (isRefresh = false) => {
    if (isRefresh || hasPurchDataRef.current) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    let pending = 3;
    const finishOne = () => {
      pending -= 1;
      if (pending <= 0) {
        setLoading(false);
        setRefreshing(false);
      }
    };

    apiAxios.get('/sales/purchases/used-orders')
      .then((response) => {
        setUsedOrders(Array.isArray(response.data) ? response.data : []);
      })
      .catch((err) => {
        setError(err?.response?.data?.detail || err.message || 'Не удалось загрузить заказы');
      })
      .finally(finishOne);

    apiAxios.get('/sales/purchases/new-orders')
      .then((response) => {
        setNewOrdersLoadFailed(false);
        const loaded = Array.isArray(response.data) ? response.data : [];
        setNewOrders(loaded);
        if (loaded.length) {
          window.setTimeout(() => {
            apiAxios
              .post('/sales/purchases/new-orders/sync-supplier-status')
              .then((syncResponse) => {
                setNewOrders(Array.isArray(syncResponse.data) ? syncResponse.data : []);
              })
              .catch(() => {});
          }, 300);
        }
      })
      .catch(() => {
        setNewOrdersLoadFailed(true);
      })
      .finally(finishOne);

    apiAxios.get('/sales/purchases/returns')
      .then((response) => {
        const ids = new Set();
        (response.data || []).forEach((r) => {
          if (!TERMINAL_RETURN_STATUSES.has(r.status_code)) ids.add(r.order_id);
        });
        setActiveReturnOrderIds(ids);
      })
      .catch(() => {})
      .finally(finishOne);
  }, []);

  useEffect(() => {
    if (isReady && isAuthenticated) {
      fetchAll();
    }
  }, [isReady, isAuthenticated, fetchAll]);

  // Обновлять статусы позиций после подтверждения продавцом на /sales/orders
  useEffect(() => {
    if (!isReady || !isAuthenticated) return undefined;

    const refresh = () => {
      if (document.visibilityState === 'visible') {
        fetchAll(true);
      }
    };

    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [isReady, isAuthenticated, fetchAll]);

  useEffect(() => {
    const onPullRefresh = (event) => {
      if (event.detail?.pathname === '/purchases/orders') {
        fetchAll(true);
      }
    };
    window.addEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
    return () => window.removeEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
  }, [fetchAll]);

  const allOrdersPool = useMemo(
    () => buildUnifiedOrders(usedOrders, newOrders, [], { canViewNewOrders: true, avitoProActive: false }),
    [usedOrders, newOrders],
  );

  const filterUnifiedEntry = useCallback(
    (entry) => {
      const { source, order } = entry;
      if (!matchesStatusFilter(order, statusFilter, source)) return false;

      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;

      const haystack = [
        order.id,
        ...(source === 'used' ? [order.organization_name, order.seller] : [order.organization_name]),
        order.buyer_name,
        order.buyer_phone,
        getGarageDeliveryInfo(order),
        ...(order.items || []).flatMap((item) => [item.name, item.brand, item.partnumber]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    },
    [searchQuery, statusFilter],
  );

  const filteredUnifiedOrders = useMemo(
    () => allOrdersPool.filter(filterUnifiedEntry),
    [allOrdersPool, filterUnifiedEntry],
  );

  useEffect(() => {
    const orderKey = searchParams.get('order');
    if (!orderKey) return;
    deepLinkOrderKeyRef.current = orderKey;
    setStatusFilter('all');
    setExpandedOrderKey(orderKey);
  }, [searchParams]);

  useEffect(() => {
    const key = deepLinkOrderKeyRef.current;
    if (!key || loading) return;
    const el = document.getElementById(`purchase-order-card-${key}`);
    if (el) {
      el.scrollIntoView({ block: 'start' });
      deepLinkOrderKeyRef.current = null;
    }
  }, [loading, filteredUnifiedOrders]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let totalSum = 0;
    allOrdersPool.forEach(({ source, order }) => {
      const code = source === 'new'
        ? normalizeNewPartsCustomerStatus(order.status_code)
        : (order.status_code || 'pending');
      if (ACTIVE_STATUSES.has(code)) activeCount += 1;
      totalSum += Number(order.total_amount || 0);
    });
    return { total: allOrdersPool.length, activeCount, totalSum };
  }, [allOrdersPool]);

  const handleProductClick = useCallback(async (item, e, orderType = 'used') => {
    e?.stopPropagation?.();
    await openOrderItemProductFlow({
      item,
      orderType,
      dispatch,
      navigate,
      fetchLinkThunk: fetchAvitoChatProductLink,
    });
  }, [dispatch, navigate]);

  const toggleOrderExpand = (key) => {
    setExpandedOrderKey((prev) => (prev === key ? null : key));
  };

  const [pickerGroups, setPickerGroups] = useState([]);

  const buildEntriesForOrder = useCallback((orderType, orderId, items) => {
    const entries = [];
    (items || []).forEach((item) => {
      const key = purchaseSelectionKey(orderType, orderId, item.id);
      if (!selectedItemKeys.has(key)) return;
      entries.push({
        orderType,
        orderId,
        itemId: item.id,
        brand: item.brand || '',
        partnumber: item.partnumber || '',
        name: item.name || item.product_name || '',
        quantity: item.quantity || 1,
        price: item.price || 0,
        product_id: item.product_id || null,
        repairOrderId: item.repair_order_id || null,
        repairOrderNumber: item.repair_order_number || null,
      });
    });
    return entries;
  }, [selectedItemKeys]);

  const handleTogglePurchaseItem = (orderType, orderId, item) => {
    const key = purchaseSelectionKey(orderType, orderId, item.id);
    setSelectedItemKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleToggleAllPurchaseItems = (orderType, orderId, items) => {
    const keys = items.map((item) => purchaseSelectionKey(orderType, orderId, item.id));
    const allSelected = keys.length > 0 && keys.every((key) => selectedItemKeys.has(key));
    setSelectedItemKeys((prev) => {
      const next = new Set(prev);
      if (allSelected) keys.forEach((key) => next.delete(key));
      else keys.forEach((key) => next.add(key));
      return next;
    });
  };

  const handleAddToRepairOrder = (orderType, orderId, items) => {
    const entries = buildEntriesForOrder(orderType, orderId, items);
    const groups = groupPurchaseSelections(entries);
    if (!groups.length) {
      setWarehouseMessage('Выберите хотя бы одну позицию заказа.');
      return;
    }
    setWarehouseMessage('');
    setPickerGroups(groups);
    setPickerLinkedOrder(linkedRepairOrderFromItems(entries));
    setRepairPickerOpen(true);
  };

  const handleAddToAutoserviceWarehouse = async (orderType, orderId, items) => {
    const entries = buildEntriesForOrder(orderType, orderId, items);
    const groups = groupPurchaseSelections(entries);
    if (!groups.length) {
      setWarehouseMessage('Выберите хотя бы одну позицию заказа.');
      return;
    }
    setWarehouseImportLoading(true);
    setWarehouseMessage('');
    try {
      const result = await importPurchaseGroupsToAutoserviceWarehouse(apiRequest, groups);
      const added = Number(result?.added_items || 0);
      const skipped = Number(result?.skipped_items || 0);
      const notFound = Number(result?.not_found_items || 0);
      if (added > 0 && skipped > 0) {
        setWarehouseMessage(`Добавлено позиций: ${added}. Пропущено (уже на складе): ${skipped}.`);
      } else if (added > 0) {
        setWarehouseMessage(`Добавлено на склад автосервиса: ${added} поз.`);
      } else if (skipped > 0) {
        setWarehouseMessage('Выбранные позиции уже были на складе автосервиса.');
      } else if (notFound > 0) {
        setWarehouseMessage('Не удалось найти выбранные позиции заказа.');
      } else {
        setWarehouseMessage('Не удалось добавить выбранные позиции на склад.');
      }
      setSelectedItemKeys(new Set());
      if (added > 0) {
        fetchAll(true);
      }
    } catch (err) {
      setWarehouseMessage(err?.message || 'Не удалось добавить на склад автосервиса');
    } finally {
      setWarehouseImportLoading(false);
    }
  };

  const handleRepairImported = (order) => {
    if (order?.id) {
      saveLinkedRepairOrder(order);
    }
    setPickerLinkedOrder(order?.id
      ? { id: order.id, order_number: order.order_number || null }
      : null);
    setSelectedItemKeys(new Set());
    setPickerGroups([]);
    setRepairPickerOpen(false);
    const importWarnings = Array.isArray(order?.import_warnings)
      ? order.import_warnings.filter(Boolean)
      : [];
    const baseMessage = order?.order_number
      ? `Позиции добавлены в заказ-наряд №${order.order_number}.`
      : 'Позиции добавлены в заказ-наряд.';
    setWarehouseMessage(
      importWarnings.length
        ? `${baseMessage} Внимание: ${importWarnings.join(' ')}`
        : baseMessage,
    );
    fetchAll(true);
  };

  const showInitialSkeleton = loading && usedOrders.length === 0 && newOrders.length === 0;

  if (!isReady || !isAuthenticated) {
    return <AuthLoadingScreen className="min-h-[16rem]" />;
  }

  return (
    <div className={`${warehousePageClass} min-w-0 space-y-4 max-lg:pb-[var(--sg-mobile-bottom-nav-total)]`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-gray-900 sm:text-[1.75rem]">Мои заказы</h1>
        {showInitialSkeleton ? <SkeletonHeaderStats /> : !error ? <OrdersHeaderStats stats={stats} formatPrice={formatPrice} /> : null}
      </div>

      <div className="space-y-3">
        <div className="relative min-w-0 rounded-full transition focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-400/70">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по номеру, продавцу, товару…"
            className={`${warehousePillControlClass} pr-10`}
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-gray-400 hover:text-gray-600"
              aria-label="Очистить поиск"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          ) : null}
        </div>

        <div className={warehouseToolbarClass} aria-label="Фильтр по статусу">
          {STATUS_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={statusFilterButtonClass(statusFilter === opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {showInitialSkeleton && <SkeletonListCards />}

      {error && !showInitialSkeleton && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-8 text-center">
          <p className="text-sm font-medium text-red-800">{error}</p>
          <button
            type="button"
            onClick={() => fetchAll()}
            className="mt-4 inline-flex rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
          >
            Попробовать снова
          </button>
        </div>
      )}

      {!showInitialSkeleton && !error && newOrdersLoadFailed && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Не удалось загрузить заказы новых запчастей. Показаны только заказы б/у — попробуйте обновить страницу.
        </div>
      )}

      {warehouseMessage ? (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          {warehouseMessage}
        </div>
      ) : null}

      {!showInitialSkeleton && !error && (
        <>
          {stats.total > 0 && filteredUnifiedOrders.length !== stats.total && (
            <p className="text-sm text-gray-500">
              Показано {filteredUnifiedOrders.length} из {stats.total} заказов
            </p>
          )}

          <div className="space-y-4">
            {filteredUnifiedOrders.map((entry) => {
              const key = getUnifiedOrderKey(entry);
              const isExpanded = expandedOrderKey === key;
              const isUsed = entry.source === 'used';
              const order = entry.order;
              const selectedItems = (order.items || []).filter((item) => (
                selectedItemKeys.has(purchaseSelectionKey(entry.source, order.id, item.id))
              ));
              const repairOrderActionLabel = selectedItems.some((item) => item.repair_order_id)
                ? 'Изменить заказ-наряд'
                : 'Добавить к заказ-наряду';

              return (
                <div key={key} id={`purchase-order-card-${key}`} className="scroll-mt-24">
                <PurchaseOrderCard
                  order={{
                    ...order,
                    ...(entry.source === 'new'
                      ? { status_code: normalizeNewPartsCustomerStatus(order.status_code) }
                      : {}),
                  }}
                  orderType={entry.source}
                  isExpanded={isExpanded}
                  onToggle={() => toggleOrderExpand(key)}
                  formatDate={formatDate}
                  formatPrice={formatPrice}
                  getStatusColor={getGarageStatusColor}
                  getStatusName={getGarageStatusName}
                  getBuyerHint={isUsed ? getUsedOrderBuyerHint : getNewOrderBuyerHint}
                  getDeliveryInfo={getGarageDeliveryInfo}
                  onProductClick={handleProductClick}
                  canRequestReturn={
                    isUsed
                    && isUsedOrderReturnEligible(order)
                    && !activeReturnOrderIds.has(order.id)
                  }
                  onReturnRequest={(o) => navigate(`/purchases/returns?create=1&orderId=${o.id}`)}
                  selectable={canLinkRepairOrder}
                  selectedItemKeys={selectedItemKeys}
                  onToggleItem={handleTogglePurchaseItem}
                  onToggleAllItems={handleToggleAllPurchaseItems}
                  repairOrderActionLabel={repairOrderActionLabel}
                  onAddToRepairOrder={canLinkRepairOrder ? handleAddToRepairOrder : undefined}
                  onAddToAutoserviceWarehouse={canLinkRepairOrder ? handleAddToAutoserviceWarehouse : undefined}
                  warehouseActionLoading={warehouseImportLoading}
                />
                </div>
              );
            })}
          </div>

          {filteredUnifiedOrders.length === 0 && (
            <PurchaseOrdersEmptyState hasAnyOrders={stats.total > 0} />
          )}
        </>
      )}

      <RepairOrderPickerModal
        open={repairPickerOpen}
        onClose={() => {
          setRepairPickerOpen(false);
          setPickerGroups([]);
        }}
        groups={pickerGroups}
        linkedRepairOrder={pickerLinkedOrder}
        onImported={handleRepairImported}
      />
    </div>
  );
}
