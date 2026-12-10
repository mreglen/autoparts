import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { apiRequest } from '../../utils/apiClient';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
import ClientMarkupPopover from '../../components/NewParts/ClientMarkupPopover';
import { usePageFilters } from '../../hooks/usePageFilters';
import PageFiltersPanel from '../../components/PageFiltersPanel/PageFiltersPanel';

import AutoserviceLiveSearchField from '../../components/Autoservice/AutoserviceLiveSearchField';
import Modal from '../../components/UI/Modal';
import Button from '../../components/UI/Button';
import Toast from '../../components/UI/Toast';
import { NumericInput, Skeleton, UnderlineTabs } from '../../components/UI';
import RepairOrderPickerModal from '../../components/Autoservice/RepairOrderPickerModal';
import RepairOrderViewModal, { REPAIR_ORDER_STATUS_LABELS } from '../../components/Autoservice/RepairOrderViewModal';
import AutoserviceWarehouseAddModal from '../../components/Autoservice/AutoserviceWarehouseAddModal';
import AutoserviceWarehouseItemMovements from '../../components/Autoservice/AutoserviceWarehouseItemMovements';
import AutoserviceWarehouseReturnModal from '../../components/Autoservice/AutoserviceWarehouseReturnModal';
import AutoserviceWarehouseReceiptsPage from './AutoserviceWarehouseReceiptsPage';
import AutoserviceWarehouseExpensesPage from './AutoserviceWarehouseExpensesPage';
import AutoserviceWarehouseReturnsTab from '../../components/Autoservice/AutoserviceWarehouseReturnsTab';
import SearchablePillSelect from '../../components/SearchablePillSelect/SearchablePillSelect';
import { useAuthReady } from '../../hooks/useAuthReady';
import { withBackTo } from '../../hooks/useHistoryBack';
import { canUseClientMarkup } from '../../utils/clientMarkupUtils';
import { canEditClientMarkupSettings } from '../../utils/autoservicePermissions';
import { userHasAutoserviceOrganization } from '../../utils/sellerAutoserviceMode';
import {
  autoserviceWarehouseItemLabel,
  formatAutoserviceWarehouseMoney,
  formatAutoserviceWarehouseQty,
  matchesAutoserviceWarehouseSearch,
} from '../../utils/autoserviceWarehouseUi';
import { formatShopPartUnit, formatShopPartQty } from '../../utils/repairOrderShopPartUtils';
import { repairOrderNumberLabel } from '../../utils/autoserviceOrderDisplay';
import { MOBILE_PULL_REFRESH_EVENT } from '../../utils/mobileRouteRefresh';
import { readStaleCache, writeStaleCache } from '../../utils/staleDataCache';
import {
  autoserviceListHeaderSubtitleClass,
  autoserviceListHeaderTitleClass,
  autoserviceListMobileWrapClass,
  autoserviceListPageClass,
  autoserviceListPrimaryButtonClass,
  autoserviceListTableClass,
  autoserviceListTableWrapClass,
  autoserviceListTbodyClass,
  autoserviceListTdClass,
  autoserviceListTdRightClass,
  autoserviceListThClass,
  autoserviceListThRightClass,
  autoserviceListTheadRowClass,
  autoserviceListTrClickableClass,
  warehouseSecondaryButtonClass,
} from '../../utils/warehouseListUi';

function formatReservationQty(qty, unit = 'pcs') {
  return `${formatShopPartQty(qty, unit)} ${formatShopPartUnit(unit)}`;
}

function warehouseCacheKey(scope, supplier, q) {
  return `aso-warehouse:${scope}:${supplier || ''}:${q || ''}`;
}

function WarehouseItemMobileCard({
  item,
  displayPrice,
  onOpen,
}) {
  return (
    <button type="button" onClick={onOpen} className="w-full border-b border-line-soft py-2 text-left last:border-b-0">
      <p className="truncate font-medium text-ink">{item.name || '—'}</p>
      <p className="mt-0.5 text-xs text-ink-muted">
        {[item.brand, item.article].filter(Boolean).join(' · ') || `№${item.id}`}
      </p>
      <p className="mt-1 text-sm text-ink-muted">
        {formatAutoserviceWarehouseQty(item)}
        {' · '}
        {formatAutoserviceWarehouseMoney(displayPrice)}
      </p>
    </button>
  );
}

export default function AutoserviceWarehousePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isReady, isAuthenticated, user } = useAuthReady();
  const permissionCodes = useSelector((state) => state.auth.permissionCodes || []);
  const clientMarkupEnabled = canUseClientMarkup(user);
  const canEditMarkupSettings = canEditClientMarkupSettings(user, permissionCodes);
  const storedClientMarkupPercent = useSelector(
    (state) => Number(state.clientMarkup.percent) || 0,
  );
  const clientMarkupPercent = clientMarkupEnabled ? storedClientMarkupPercent : 0;
  const [activeTab, setActiveTab] = useState('stock');
  const [supplierDocs, setSupplierDocs] = useState([]);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [serverSearch, setServerSearch] = useState('');
  const [detailsItem, setDetailsItem] = useState(null);

  const DEFAULT_FILTERS = {
    supplier: '',
    availability: 'all',
    sort: 'name_asc',
  };

  const { filters, updateFilter, activeCount } = usePageFilters(DEFAULT_FILTERS, { syncWithUrl: true, storageKey: 'autoservice-warehouse' });
  const cacheScope = user?.organization_id || user?.id || 'boot';
  const [initialCache] = useState(
    () => readStaleCache(warehouseCacheKey(cacheScope, filters.supplier || '', '')),
  );
  const [items, setItems] = useState(() => initialCache?.items || []);
  const [purchaseLots, setPurchaseLots] = useState(() => initialCache?.lots || []);
  const [loading, setLoading] = useState(() => !initialCache);
  const [detailsMovements, setDetailsMovements] = useState(null);
  const [detailsMovementsLoading, setDetailsMovementsLoading] = useState(false);
  const [detailsMovementsError, setDetailsMovementsError] = useState('');
  const [writeOffItem, setWriteOffItem] = useState(null);
  const [writeOffQty, setWriteOffQty] = useState('1');
  const [writeOffReason, setWriteOffReason] = useState('');
  const [orderQtyItem, setOrderQtyItem] = useState(null);
  const [orderQty, setOrderQty] = useState('1');
  const [orderPickerOpen, setOrderPickerOpen] = useState(false);
  const [pendingOrderItems, setPendingOrderItems] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [returnLot, setReturnLot] = useState(null);
  const [reservations, setReservations] = useState([]);
  const [reservationsLoading, setReservationsLoading] = useState(false);
  const [reservationsError, setReservationsError] = useState('');
  const [viewRepairOrder, setViewRepairOrder] = useState(null);
  const [viewRepairOrderLoading, setViewRepairOrderLoading] = useState(false);

  const supplierTerm = filters.supplier.trim();

  const tabSwipeStartRef = useRef({ x: 0, y: 0 });
  const handleTabSwipeStart = useCallback((event) => {
    const touch = event.targetTouches[0];
    tabSwipeStartRef.current = { x: touch.clientX, y: touch.clientY };
  }, []);
  const handleTabSwipeEnd = useCallback((event) => {
    const { x, y } = tabSwipeStartRef.current;
    tabSwipeStartRef.current = { x: 0, y: 0 };
    if (!x && !y) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - x;
    const dy = touch.clientY - y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const order = ['stock', 'receipts', 'expenses', 'returns'];
    const index = order.indexOf(activeTab);
    const next = dx < 0 ? index + 1 : index - 1;
    if (index >= 0 && next >= 0 && next < order.length) {
      setActiveTab(order[next]);
    }
  }, [activeTab]);

  useEffect(() => {
    const timer = setTimeout(() => setServerSearch(searchQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ exclude_zero_qty: 'true' });
      if (supplierTerm) params.set('supplier', supplierTerm);
      if (serverSearch) params.set('q', serverSearch);
      const [data, lots] = await Promise.all([
        apiRequest(`/autoservice/warehouse/items?${params.toString()}`),
        apiRequest('/autoservice/warehouse/purchase-lots'),
      ]);
      const nextItems = Array.isArray(data) ? data : [];
      const nextLots = Array.isArray(lots) ? lots : [];
      setItems(nextItems);
      setPurchaseLots(nextLots);
      writeStaleCache(warehouseCacheKey(cacheScope, supplierTerm, serverSearch), {
        items: nextItems,
        lots: nextLots,
      });
    } catch (err) {
      setError(err?.message || 'Не удалось загрузить склад автосервиса');
    } finally {
      setLoading(false);
    }
  }, [supplierTerm, serverSearch, cacheScope]);

  const loadSupplierDocs = useCallback(async () => {
    try {
      const docs = await apiRequest('/autoservice/warehouse/receipts');
      setSupplierDocs(Array.isArray(docs) ? docs : []);
    } catch {
      setSupplierDocs([]);
    }
  }, []);

  useEffect(() => {
    if (!isReady || !isAuthenticated) return;
    if (!userHasAutoserviceOrganization(user)) return;
    loadItems();
    loadSupplierDocs();
  }, [isReady, isAuthenticated, user, loadItems, loadSupplierDocs]);

  useEffect(() => {
    const onPullRefresh = (event) => {
      if (event.detail?.pathname === '/autoservice/warehouse') {
        loadItems();
      }
    };
    window.addEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
    return () => window.removeEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
  }, [loadItems]);

  useEffect(() => {
    if (!detailsItem?.id) {
      setReservations([]);
      setReservationsLoading(false);
      setReservationsError('');
      setDetailsMovements(null);
      setDetailsMovementsLoading(false);
      setDetailsMovementsError('');
      return undefined;
    }

    let cancelled = false;
    setReservationsLoading(true);
    setReservationsError('');
    apiRequest(`/autoservice/warehouse/items/${detailsItem.id}/reservations`)
      .then((data) => {
        if (cancelled) return;
        setReservations(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setReservations([]);
        setReservationsError(err?.message || 'Не удалось загрузить резерв');
      })
      .finally(() => {
        if (!cancelled) setReservationsLoading(false);
      });

    setDetailsMovementsLoading(true);
    setDetailsMovementsError('');
    apiRequest(`/autoservice/warehouse/items/${detailsItem.id}/movements`)
      .then((data) => {
        if (cancelled) return;
        setDetailsMovements(data || null);
      })
      .catch((err) => {
        if (cancelled) return;
        setDetailsMovements(null);
        setDetailsMovementsError(err?.message || 'Не удалось загрузить движения');
      })
      .finally(() => {
        if (!cancelled) setDetailsMovementsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [detailsItem?.id]);

  const openRepairOrder = useCallback(async (orderId) => {
    if (!orderId) return;
    setViewRepairOrderLoading(true);
    try {
      const order = await apiRequest(`/autoservice/repair-orders/${orderId}`);
      setViewRepairOrder(order);
    } catch (err) {
      setError(err?.message || 'Не удалось загрузить заказ-наряд');
    } finally {
      setViewRepairOrderLoading(false);
    }
  }, []);

  const filteredItems = useMemo(
    () => items.filter((item) => matchesAutoserviceWarehouseSearch(item, searchQuery)),
    [items, searchQuery],
  );

  const availabilityOptions = [
    { value: 'all', label: 'Все' },
    { value: 'in_stock', label: 'В наличии' },
    { value: 'out_of_stock', label: 'Закончилось' },
  ];

  const sortOptions = [
    { value: 'name_asc', label: 'Название А–Я' },
    { value: 'name_desc', label: 'Название Я–А' },
    { value: 'qty_asc', label: 'Количество ↑' },
    { value: 'qty_desc', label: 'Количество ↓' },
    { value: 'price_asc', label: 'Цена ↑' },
    { value: 'price_desc', label: 'Цена ↓' },
    { value: 'sum_asc', label: 'Сумма ↑' },
    { value: 'sum_desc', label: 'Сумма ↓' },
  ];

  const displayItems = useMemo(() => {
    const list = filteredItems.filter((item) => {
      if (filters.availability === 'in_stock') return Number(item.available_qty ?? 0) > 0;
      if (filters.availability === 'out_of_stock') return Number(item.available_qty ?? 0) <= 0;
      return true;
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      const getName = (item) => (item.name || item.brand || item.article || String(item.id)).toLowerCase();
      const getQty = (item) => Number(item.available_qty ?? 0);
      const getPrice = (item) => Number(item.unit_price || 0);
      const getSum = (item) => getQty(item) * getPrice(item);
      const key = filters.sort;
      if (key === 'name_asc') return getName(a).localeCompare(getName(b), 'ru');
      if (key === 'name_desc') return getName(b).localeCompare(getName(a), 'ru');
      if (key === 'qty_asc') return getQty(a) - getQty(b);
      if (key === 'qty_desc') return getQty(b) - getQty(a);
      if (key === 'price_asc') return getPrice(a) - getPrice(b);
      if (key === 'price_desc') return getPrice(b) - getPrice(a);
      if (key === 'sum_asc') return getSum(a) - getSum(b);
      if (key === 'sum_desc') return getSum(b) - getSum(a);
      return 0;
    });
    return sorted;
  }, [filteredItems, filters.availability, filters.sort]);

  const supplierOptions = useMemo(() => {
    const names = new Map();
    supplierDocs.forEach((doc) => {
      const name = String(doc.supplier_name || '').trim();
      if (name) names.set(name.toLowerCase(), name);
    });
    return [...names.values()]
      .sort((a, b) => a.localeCompare(b, 'ru'))
      .map((name) => ({ value: name, label: name }));
  }, [supplierDocs]);

  const detailsItemReturnableLot = useMemo(
    () =>
      detailsItem
        ? purchaseLots.find(
            (lot) =>
              lot.item_id === detailsItem.id &&
              lot.max_returnable_qty > 0 &&
              !lot.active_return,
          )
        : null,
    [detailsItem, purchaseLots],
  );

  const openWriteOff = (item) => {
    if (!item || Number(item.available_qty) < 1) {
      setError('Нет доступного количества для списания (всё в резерве или остаток 0)');
      return;
    }
    setError('');
    setDetailsItem(null);
    setWriteOffItem(item);
    setWriteOffQty('1');
    setWriteOffReason('');
  };

  const openAddToOrder = (item) => {
    if (!item || Number(item.available_qty) < 1) {
      setError('Нет доступного количества для добавления в заказ-наряд');
      return;
    }
    setError('');
    setDetailsItem(null);
    setOrderQtyItem(item);
    setOrderQty('1');
  };

  const openEditItem = (item) => {
    if (!item) return;
    setError('');
    setDetailsItem(null);
    setEditItem(item);
  };

  const handleEditItem = async (values) => {
    if (!editItem?.id) return;
    setSubmitting(true);
    setError('');
    try {
      await apiRequest(`/autoservice/warehouse/items/${editItem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          brand: values.brand?.trim() || '',
          article: values.article?.trim() || '',
          name: values.name?.trim(),
          unit: values.unit || 'pcs',
          unit_price: Number(values.unit_price),
        }),
      });
      setEditItem(null);
      await loadItems();
    } catch (err) {
      setError(err?.message || 'Не удалось сохранить изменения');
      throw err;
    } finally {
      setSubmitting(false);
    }
  };

  const handleWriteOff = async () => {
    if (!writeOffItem) return;
    setSubmitting(true);
    setError('');
    try {
      await apiRequest('/autoservice/warehouse/expenses', {
        method: 'POST',
        body: JSON.stringify({
          item_id: writeOffItem.id,
          quantity: Number(writeOffQty),
          reason: writeOffReason.trim() || null,
        }),
      });
      setWriteOffItem(null);
      await loadItems();
    } catch (err) {
      setError(err?.message || 'Не удалось списать запчасть');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddManual = async (values) => {
    setSubmitting(true);
    setError('');
    try {
      await apiRequest('/autoservice/warehouse/receipts', {
        method: 'POST',
        body: JSON.stringify({
          brand: values.brand?.trim() || '',
          article: values.article?.trim() || '',
          name: values.name?.trim(),
          quantity: values.quantity,
          unit: values.unit || 'pcs',
          unit_price: Number(values.unit_price),
        }),
      });
      setAddOpen(false);
      await loadItems();
    } catch (err) {
      setError(err?.message || 'Не удалось добавить запчасть');
      throw err;
    } finally {
      setSubmitting(false);
    }
  };

  const confirmOrderQty = () => {
    if (!orderQtyItem) return;
    const qty = Math.max(1, Math.min(Number(orderQty) || 1, Number(orderQtyItem.available_qty) || 1));
    setPendingOrderItems([{ item_id: orderQtyItem.id, qty }]);
    setOrderQtyItem(null);
    setOrderPickerOpen(true);
  };

  const handlePickRepairOrder = async (orderId) => {
    if (!pendingOrderItems.length) return;
    await apiRequest(`/autoservice/repair-orders/${orderId}/autoservice-stock`, {
      method: 'POST',
      body: JSON.stringify({
        items: pendingOrderItems,
        markup_percent: Number(clientMarkupPercent) || 0,
      }),
    });
    setPendingOrderItems([]);
    await loadItems();
  };

  const listCountLabel = activeTab === 'stock'
    ? `${displayItems.length} позиций`
    : activeTab === 'receipts'
      ? 'История поступлений'
      : 'История списаний';

  if (!isReady) {
    return <AuthLoadingScreen />;
  }

  if (!isAuthenticated || !userHasAutoserviceOrganization(user)) {
    return null;
  }

  return (
    <div className={autoserviceListPageClass}>
      <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className={autoserviceListHeaderTitleClass}>Склад автосервиса</h1>
          <p className={autoserviceListHeaderSubtitleClass}>
            {loading && items.length === 0 ? 'Загрузка…' : listCountLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setError('');
              setAddOpen(true);
            }}
            className={autoserviceListPrimaryButtonClass}
          >
            Добавить
          </button>
        </div>
      </div>

      <UnderlineTabs
        className="mb-4"
        ariaLabel="Разделы склада автосервиса"
        gapClassName="gap-4"
        tabs={[
          { id: 'stock', label: 'Остатки' },
          { id: 'receipts', label: 'Поступления' },
          { id: 'expenses', label: 'Расходы' },
          { id: 'returns', label: 'Возвраты' },
        ]}
        value={activeTab}
        onChange={setActiveTab}
      />

      <div onTouchStart={handleTabSwipeStart} onTouchEnd={handleTabSwipeEnd}>
      {activeTab === 'stock' ? (
        <>
          <PageFiltersPanel
            activeFilterCount={activeCount}
            searchComponent={
              <AutoserviceLiveSearchField
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Поиск по бренду, артикулу, названию"
                ariaLabel="Поиск по складу автосервиса"
              />
            }
            filters={[
              {
                key: 'availability',
                label: 'Наличие',
                placeholder: 'Все',
                value: filters.availability,
                options: availabilityOptions,
                onChange: (value) => updateFilter('availability', value),
              },
              {
                key: 'supplier',
                label: 'Поставщик',
                value: filters.supplier,
                onChange: (value) => updateFilter('supplier', value),
                render: ({ value, onChange }) => (
                  <label className="block min-w-0">
                    <span className="mb-1.5 block text-xs font-medium text-ink-muted">Поставщик</span>
                    <SearchablePillSelect
                      value={value}
                      onChange={onChange}
                      options={supplierOptions}
                      placeholder="Все поставщики"
                      emptyOptionLabel="Все поставщики"
                      ariaLabel="Фильтр по поставщику"
                      allowCustomValue
                      customValue={value}
                      onCustomValueChange={onChange}
                    />
                  </label>
                ),
              },
            ]}
            sortOptions={sortOptions}
            sortValue={filters.sort}
            onSortChange={(value) => updateFilter('sort', value)}
            sortPlaceholder="Сортировка"
          />

          <Toast message={error} variant="error" onClose={() => setError('')} />
        </>
      ) : null}

      {activeTab === 'receipts' ? (
        <AutoserviceWarehouseReceiptsPage embedded />
      ) : activeTab === 'expenses' ? (
        <AutoserviceWarehouseExpensesPage embedded />
      ) : activeTab === 'returns' ? (
        <AutoserviceWarehouseReturnsTab />
      ) : (
        <>
          <div className={autoserviceListTableWrapClass}>
            <table className={autoserviceListTableClass}>
              <thead>
                <tr className={autoserviceListTheadRowClass}>
                  <th className={`w-3/5 ${autoserviceListThClass}`}>Наименование</th>
                  <th className={`w-20 whitespace-nowrap !pr-2 ${autoserviceListThRightClass}`}>Кол-во</th>
                  <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>
                    <span className="inline-flex items-center justify-end gap-1.5">
                      {clientMarkupEnabled ? (
                        <ClientMarkupPopover readOnly={!canEditMarkupSettings} />
                      ) : null}
                      <span>Цена</span>
                    </span>
                  </th>
                  <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Сумма</th>
                </tr>
              </thead>
              <tbody className={autoserviceListTbodyClass}>
                {loading && items.length === 0 ? (
                  Array.from({ length: 6 }).map((_, index) => (
                    <tr key={`sk-item-${index}`}>
                      <td className={`min-w-0 ${autoserviceListTdClass}`}><Skeleton className="h-4 w-36" /></td>
                      <td className={`w-20 whitespace-nowrap !pr-2 ${autoserviceListTdRightClass}`}><Skeleton className="ml-auto h-4 w-10" /></td>
                      <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass}`}><Skeleton className="ml-auto h-4 w-16" /></td>
                      <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass}`}><Skeleton className="ml-auto h-4 w-16" /></td>
                    </tr>
                  ))
                ) : displayItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-12 text-center text-ink-muted">
                      На складе автосервиса пока нет позиций
                    </td>
                  </tr>
                ) : (
                  displayItems.map((item) => {
                    const displayPrice = Number(item.unit_price || 0);
                    return (
                      <tr
                        key={item.id}
                        className={autoserviceListTrClickableClass}
                        onClick={() => setDetailsItem(item)}
                      >
                        <td className={`min-w-0 ${autoserviceListTdClass}`}>
                          <div className="w-0 min-w-full truncate font-semibold text-ink">{item.name || '—'}</div>
                          {!item.name ? (
                            <div className="mt-0.5 text-xs text-ink-faint">№{item.id}</div>
                          ) : null}
                        </td>
                        <td className={`w-20 !pr-2 text-ink-muted ${autoserviceListTdRightClass} tabular-nums whitespace-nowrap`}>
                          {formatAutoserviceWarehouseQty(item)}
                        </td>
                        <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums`}>
                          {formatAutoserviceWarehouseMoney(displayPrice)}
                        </td>
                        <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>
                          {formatAutoserviceWarehouseMoney(displayPrice * Number(item.quantity || 0))}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className={autoserviceListMobileWrapClass}>
            {loading && items.length === 0 ? (
              <div className="divide-y divide-line-soft">
                {Array.from({ length: 5 }).map((_, index) => (
                  <div key={`msk-item-${index}`} className="border-b border-line-soft py-2 last:border-b-0">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="mt-1 h-3 w-24" />
                  </div>
                ))}
              </div>
            ) : displayItems.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-muted">
                На складе автосервиса пока нет позиций
              </p>
            ) : (
              displayItems.map((item) => {
                const displayPrice = Number(item.unit_price || 0);
                return (
                  <WarehouseItemMobileCard
                    key={item.id}
                    item={item}
                    displayPrice={displayPrice}
                    onOpen={() => setDetailsItem(item)}
                  />
                );
              })
            )}
          </div>
        </>
      )}
      </div>

      <AutoserviceWarehouseReturnModal
        receiptId={returnLot?.receipt_id || null}
        initialLot={returnLot}
        onClose={() => setReturnLot(null)}
        onCreated={loadItems}
      />

      <Modal
        open={Boolean(detailsItem)}
        onClose={() => setDetailsItem(null)}
        title={detailsItem ? autoserviceWarehouseItemLabel(detailsItem) : 'Позиция склада'}
        draggable
      >
        {detailsItem ? (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-ink-muted">Бренд</dt>
                <dd className="font-medium text-ink">{detailsItem.brand || '—'}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Артикул</dt>
                <dd className="font-mono text-ink">{detailsItem.article || '—'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-ink-muted">Наименование</dt>
                <dd className="font-medium text-ink">{detailsItem.name || '—'}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Количество</dt>
                <dd className="tabular-nums text-ink">{formatAutoserviceWarehouseQty(detailsItem)}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Цена</dt>
                <dd className="tabular-nums font-semibold text-ink">
                  {formatAutoserviceWarehouseMoney(detailsItem.unit_price)}
                </dd>
              </div>
            </dl>

            <AutoserviceWarehouseItemMovements
              movements={detailsMovements}
              loading={detailsMovementsLoading}
              error={detailsMovementsError}
              showStock={false}
              onOpenOrder={openRepairOrder}
            />

            {Number(detailsItem.reserved_qty) > 0 ? (
              <div className="text-sm">
                <h3 className="mb-2 font-semibold text-ink">Резерв в заказ-нарядах</h3>
                {reservationsLoading ? (
                  <p className="text-sm text-ink-muted">Загрузка…</p>
                ) : reservationsError ? (
                  <p className="text-sm text-danger-600" role="alert">{reservationsError}</p>
                ) : reservations.length === 0 ? (
                  <p className="text-sm text-ink-muted">Нет активных резервов в заказ-нарядах</p>
                ) : (
                  <ul className="divide-y divide-line-soft rounded-sg border border-line-soft">
                    {reservations.map((row) => (
                      <li key={row.repair_order_id} className="px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-ink">Резерв</span>
                          <span className="shrink-0 tabular-nums font-medium text-warning-700">
                            {formatReservationQty(row.qty, row.unit || detailsItem.unit || 'pcs')}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ink-soft">
                          <button
                            type="button"
                            className="font-medium text-brand-700 hover:text-brand-900"
                            onClick={() => openRepairOrder(row.repair_order_id)}
                          >
                            Заказ-наряд {repairOrderNumberLabel({
                              id: row.repair_order_id,
                              order_number: row.repair_order_number,
                            })}
                          </button>
                          <span className="text-xs text-ink-muted">
                            {REPAIR_ORDER_STATUS_LABELS[row.order_status] || row.order_status}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => openEditItem(detailsItem)}>
                Редактировать
              </Button>
              <Button variant="secondary" onClick={() => openAddToOrder(detailsItem)}>
                Добавить в заказ-наряд
              </Button>
              {detailsItemReturnableLot ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDetailsItem(null);
                    setReturnLot(detailsItemReturnableLot);
                  }}
                >
                  Вернуть
                </Button>
              ) : null}
              <Button onClick={() => openWriteOff(detailsItem)}>
                Списать
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <RepairOrderViewModal
        order={viewRepairOrder}
        loading={viewRepairOrderLoading}
        enablePayment
        wrapperZIndex="var(--sg-z-modal-elevated-shell)"
        onClose={() => setViewRepairOrder(null)}
        onEdit={(o) => {
          if (!o?.id) return;
          navigate(`/autoservice/orders/${o.id}/edit`, { state: withBackTo(location) });
        }}
        onOrderChange={(updated) => setViewRepairOrder(updated)}
      />

      <Modal
        open={Boolean(writeOffItem)}
        onClose={() => setWriteOffItem(null)}
        title="Списать со склада автосервиса"
        draggable
      >
        {writeOffItem ? (
          <div className="space-y-4">
            <p className="text-sm text-ink-soft">{autoserviceWarehouseItemLabel(writeOffItem)}</p>
            <label className="block text-sm">
              <span className="font-medium text-ink-soft">Количество</span>
              <NumericInput
                min="1"
                max={writeOffItem.available_qty || 1}
                value={writeOffQty}
                onChange={(event) => setWriteOffQty(event.target.value)}
                className="sg-pill-input mt-1 w-full"
              />
              <span className="mt-1 block text-xs text-ink-muted">
                Доступно: {writeOffItem.available_qty} {formatShopPartUnit(writeOffItem.unit || 'pcs')}
              </span>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-ink-soft">Причина</span>
              <input
                type="text"
                value={writeOffReason}
                onChange={(event) => setWriteOffReason(event.target.value)}
                className="sg-pill-input mt-1 w-full"
                placeholder="Необязательно"
              />
            </label>
            <div className="flex justify-end gap-2 max-md:flex-col">
              <button type="button" className={warehouseSecondaryButtonClass} onClick={() => setWriteOffItem(null)}>
                Отмена
              </button>
              <button
                type="button"
                className={autoserviceListPrimaryButtonClass}
                disabled={submitting}
                onClick={handleWriteOff}
              >
                {submitting ? 'Списание…' : 'Списать'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(orderQtyItem)}
        onClose={() => setOrderQtyItem(null)}
        title="Добавить в заказ-наряд"
        draggable
      >
        {orderQtyItem ? (
          <div className="space-y-4">
            <p className="text-sm text-ink-soft">{autoserviceWarehouseItemLabel(orderQtyItem)}</p>
            <label className="block text-sm">
              <span className="font-medium text-ink-soft">Количество</span>
              <NumericInput
                min="1"
                max={orderQtyItem.available_qty || 1}
                value={orderQty}
                onChange={(event) => setOrderQty(event.target.value)}
                className="sg-pill-input mt-1 w-full"
              />
              <span className="mt-1 block text-xs text-ink-muted">
                Доступно: {orderQtyItem.available_qty} {formatShopPartUnit(orderQtyItem.unit || 'pcs')}
              </span>
            </label>
            <div className="flex justify-end gap-2 max-md:flex-col">
              <button type="button" className={warehouseSecondaryButtonClass} onClick={() => setOrderQtyItem(null)}>
                Отмена
              </button>
              <button type="button" className={autoserviceListPrimaryButtonClass} onClick={confirmOrderQty}>
                Выбрать заказ-наряд
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <AutoserviceWarehouseAddModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSubmit={handleAddManual}
        submitting={submitting}
        submitLabel="Добавить на склад"
      />

      <AutoserviceWarehouseAddModal
        open={Boolean(editItem)}
        onClose={() => setEditItem(null)}
        onSubmit={handleEditItem}
        submitting={submitting}
        mode="edit"
        editScope="warehouse"
        initialValues={editItem ? {
          brand: editItem.brand || '',
          article: editItem.article || '',
          name: editItem.name || '',
          unit: editItem.unit || 'pcs',
          unit_price: editItem.unit_price ?? 0,
        } : null}
      />

      <RepairOrderPickerModal
        open={orderPickerOpen}
        onClose={() => {
          setOrderPickerOpen(false);
          setPendingOrderItems([]);
        }}
        title="Добавить в заказ-наряд"
        showCreateNew={false}
        onPickOrder={handlePickRepairOrder}
      />
    </div>
  );
}
