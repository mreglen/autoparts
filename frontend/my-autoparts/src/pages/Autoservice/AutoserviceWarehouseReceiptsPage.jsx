import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../utils/apiClient';
import { readStaleCache, writeStaleCache } from '../../utils/staleDataCache';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
import AutoserviceLiveSearchField from '../../components/Autoservice/AutoserviceLiveSearchField';
import SearchablePillSelect from '../../components/SearchablePillSelect/SearchablePillSelect';
import { ConfirmDialog, Modal, Skeleton } from '../../components/UI';
import Toast from '../../components/UI/Toast';
import { useAuthReady } from '../../hooks/useAuthReady';
import { userHasAutoserviceOrganization } from '../../utils/sellerAutoserviceMode';
import { formatAutoserviceWarehouseMoney } from '../../utils/autoserviceWarehouseUi';
import { formatShopPartUnit } from '../../utils/repairOrderShopPartUtils';
import AutoserviceReceiptDocumentModal from '../../components/Autoservice/AutoserviceReceiptDocumentModal';
import AutoserviceWarehouseAddModal from '../../components/Autoservice/AutoserviceWarehouseAddModal';
import AutoserviceWarehouseItemMovements from '../../components/Autoservice/AutoserviceWarehouseItemMovements';
import RepairOrderViewModal from '../../components/Autoservice/RepairOrderViewModal';
import { MOBILE_PULL_REFRESH_EVENT } from '../../utils/mobileRouteRefresh';
import {
  autoserviceListHeaderSubtitleClass,
  autoserviceListHeaderTitleClass,
  autoserviceListMobileWrapClass,
  autoserviceListPageClass,
  autoserviceListTableClass,
  autoserviceListTableWrapClass,
  autoserviceListTbodyClass,
  autoserviceListTdClass,
  autoserviceListTdRightClass,
  autoserviceListThClass,
  autoserviceListThRightClass,
  autoserviceListTheadRowClass,
  autoserviceListTrClickableClass,
  warehousePillControlClass,
} from '../../utils/warehouseListUi';
import { readPageFilters, usePersistedPageFilters } from '../../utils/pageFilterStorage';

const RECEIPTS_FILTERS_KEY = 'autoservice-warehouse-receipts';

const pillButtonClass =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-gray-100 px-4 text-sm font-medium text-gray-700 transition hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30';

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('ru-RU');
}

function ReceiptMobileCard({ row, onOpen }) {
  const docLabel = row.repair_order_number
    ? `Заказ-наряд ${row.repair_order_number}`
    : row.doc_number
      ? `№ ${row.doc_number}`
      : '—';
  return (
    <button type="button" onClick={onOpen} className="w-full border-b border-line-soft py-2 text-left last:border-b-0">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 flex-1 truncate font-medium text-ink">{row.name || '—'}</span>
        <span className="shrink-0 tabular-nums font-semibold text-ink">
          {formatAutoserviceWarehouseMoney(row.line_total)}
        </span>
      </div>
      <p className="mt-1 text-xs text-ink-muted">
        {formatDate(row.doc_date)}
        {' · '}
        {row.quantity} {formatShopPartUnit(row.unit)}
      </p>
      <p className="mt-0.5 text-xs text-ink-muted truncate">
        {docLabel}
      </p>
    </button>
  );
}

export default function AutoserviceWarehouseReceiptsPage({ embedded = false }) {
  const { isReady, isAuthenticated, user } = useAuthReady();
  const cacheScope = user?.organization_id || user?.id || 'boot';
  const [initialCache] = useState(() => readStaleCache(`aso-receipts:${cacheScope}`));
  const [rows, setRows] = useState(() => initialCache || []);
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [storedFilters] = useState(() => readPageFilters(RECEIPTS_FILTERS_KEY));
  const [dateFrom, setDateFrom] = useState(storedFilters.dateFrom || '');
  const [dateTo, setDateTo] = useState(storedFilters.dateTo || '');
  const [supplierFilter, setSupplierFilter] = useState(storedFilters.supplierFilter || '');
  const [supplierCustom, setSupplierCustom] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [deleteDoc, setDeleteDoc] = useState(null);
  const [deletingDocId, setDeletingDocId] = useState(null);
  const [viewReceiptLine, setViewReceiptLine] = useState(null);
  const [viewReceiptMovements, setViewReceiptMovements] = useState(null);
  const [viewReceiptMovementsLoading, setViewReceiptMovementsLoading] = useState(false);
  const [viewReceiptMovementsError, setViewReceiptMovementsError] = useState('');
  const [editReceiptLine, setEditReceiptLine] = useState(null);
  const [editReceiptSaving, setEditReceiptSaving] = useState(false);
  const [viewRepairOrder, setViewRepairOrder] = useState(null);
  const [viewRepairOrderLoading, setViewRepairOrderLoading] = useState(false);

  usePersistedPageFilters(RECEIPTS_FILTERS_KEY, { dateFrom, dateTo, supplierFilter });

  const loadRows = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/autoservice/warehouse/receipts/lines');
      const nextRows = Array.isArray(data) ? data : [];
      setRows(nextRows);
      writeStaleCache(`aso-receipts:${cacheScope}`, nextRows);
    } catch (err) {
      setError(err?.message || 'Не удалось загрузить поступления');
    } finally {
      setLoading(false);
    }
  }, [cacheScope]);

  useEffect(() => {
    if (!isReady || !isAuthenticated) return;
    if (!userHasAutoserviceOrganization(user)) return;
    loadRows();
  }, [isReady, isAuthenticated, user, loadRows]);

  useEffect(() => {
    const refreshPath = embedded
      ? '/autoservice/warehouse'
      : '/autoservice/warehouse/receipts';
    const onPullRefresh = (event) => {
      if (event.detail?.pathname === refreshPath) {
        loadRows();
      }
    };
    window.addEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
    return () => window.removeEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
  }, [loadRows, embedded]);

  useEffect(() => {
    if (!viewReceiptLine?.item_id) {
      setViewReceiptMovements(null);
      setViewReceiptMovementsLoading(false);
      setViewReceiptMovementsError('');
      return undefined;
    }

    let cancelled = false;
    setViewReceiptMovementsLoading(true);
    setViewReceiptMovementsError('');
    apiRequest(`/autoservice/warehouse/items/${viewReceiptLine.item_id}/movements`)
      .then((data) => {
        if (cancelled) return;
        setViewReceiptMovements(data || null);
      })
      .catch((err) => {
        if (cancelled) return;
        setViewReceiptMovements(null);
        setViewReceiptMovementsError(err?.message || 'Не удалось загрузить движения');
      })
      .finally(() => {
        if (!cancelled) setViewReceiptMovementsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [viewReceiptLine?.item_id]);

  const supplierOptions = useMemo(() => {
    const names = new Map();
    rows.forEach((row) => {
      const name = String(row.supplier_name || '').trim();
      if (name) names.set(name.toLowerCase(), name);
    });
    return [...names.values()]
      .sort((a, b) => a.localeCompare(b, 'ru'))
      .map((name) => ({ value: name, label: name }));
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const supplier = (supplierFilter || supplierCustom).trim().toLowerCase();
    return rows.filter((row) => {
      const day = String(row.doc_date || '').slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      if (supplier && !String(row.supplier_name || '').toLowerCase().includes(supplier)) {
        return false;
      }
      if (!q) return true;
      return [row.doc_number, row.name, row.supplier_name, row.repair_order_number]
        .some((value) => String(value || '').toLowerCase().includes(q));
    });
  }, [rows, searchQuery, dateFrom, dateTo, supplierFilter, supplierCustom]);

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteDoc) return;
    setDeletingDocId(deleteDoc.id);
    setError('');
    try {
      await apiRequest(`/autoservice/warehouse/receipts/${deleteDoc.id}`, { method: 'DELETE' });
      setDeleteDoc(null);
      if (selectedDocId === deleteDoc.id) setSelectedDocId(null);
      await loadRows();
    } catch (err) {
      setError(err?.message || 'Не удалось удалить поступление');
    } finally {
      setDeletingDocId(null);
    }
  }, [deleteDoc, loadRows, selectedDocId]);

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

  const handleReceiptEdit = useCallback(async (values) => {
    if (!editReceiptLine) return;
    setEditReceiptSaving(true);
    setError('');
    try {
      await apiRequest(`/autoservice/warehouse/receipts/${editReceiptLine.doc_id}/lines/${editReceiptLine.id}`, {
        method: 'PATCH',
        body: JSON.stringify(values),
      });
      setEditReceiptLine(null);
      await loadRows();
    } catch (err) {
      setError(err?.message || 'Не удалось сохранить изменения');
      throw err;
    } finally {
      setEditReceiptSaving(false);
    }
  }, [editReceiptLine, loadRows]);

  const closeReceiptEdit = useCallback(() => {
    if (editReceiptSaving) return;
    const row = editReceiptLine;
    setEditReceiptLine(null);
    if (row) setViewReceiptLine(row);
  }, [editReceiptLine, editReceiptSaving]);

  if (!isReady) return <AuthLoadingScreen />;
  if (!isAuthenticated || !userHasAutoserviceOrganization(user)) return null;

  return (
    <div className={autoserviceListPageClass}>
      {embedded ? null : (
        <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className={autoserviceListHeaderTitleClass}>Поступления</h1>
            <p className={autoserviceListHeaderSubtitleClass}>
              {loading && rows.length === 0 ? 'Загрузка…' : `${filteredRows.length} позиций`}
            </p>
          </div>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <AutoserviceLiveSearchField
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Поиск по товару или заказ-наряду"
          ariaLabel="Поиск поступлений"
        />
        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          className={`${pillButtonClass} shrink-0 ${filtersOpen ? 'bg-white ring-2 ring-indigo-400/70' : ''}`}
          aria-expanded={filtersOpen}
        >
          Фильтры
          <svg
            className={`h-4 w-4 transition-transform ${filtersOpen ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>

      </div>

      {filtersOpen ? (
        <div className="mb-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block min-w-0 flex-1">
              <span className="mb-1.5 block text-xs font-medium text-ink-muted">Период с</span>
              <input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => setDateFrom(e.target.value)}
                className={warehousePillControlClass}
              />
            </label>
            <label className="block min-w-0 flex-1">
              <span className="mb-1.5 block text-xs font-medium text-ink-muted">Период по</span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => setDateTo(e.target.value)}
                className={warehousePillControlClass}
              />
            </label>
            <label className="block w-full min-w-0 sm:w-72">
              <span className="mb-1.5 block text-xs font-medium text-ink-muted">Поставщик</span>
              <SearchablePillSelect
                value={supplierFilter}
                onChange={setSupplierFilter}
                options={supplierOptions}
                placeholder="Все поставщики"
                emptyOptionLabel="Все поставщики"
                ariaLabel="Фильтр по поставщику"
                allowCustomValue
                customValue={supplierCustom}
                onCustomValueChange={setSupplierCustom}
              />
            </label>
          </div>
        </div>
      ) : null}

      <Toast message={error} variant="error" onClose={() => setError('')} />

      <div className={autoserviceListTableWrapClass}>
        <table className={autoserviceListTableClass}>
          <thead>
            <tr className={autoserviceListTheadRowClass}>
              <th className={`w-28 ${autoserviceListThClass}`}>Дата</th>
              <th className={`min-w-0 ${autoserviceListThClass}`}>Наименование</th>
              <th className={`w-20 whitespace-nowrap ${autoserviceListThRightClass}`}>Кол-во</th>
              <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Цена</th>
              <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Сумма</th>
              <th className={`w-40 pl-3 text-center ${autoserviceListThClass}`}>Документ</th>
            </tr>
          </thead>
          <tbody className={autoserviceListTbodyClass}>
            {loading && rows.length === 0 ? (
              Array.from({ length: 6 }).map((_, index) => (
                <tr key={`sk-${index}`}>
                  <td className={autoserviceListTdClass}><Skeleton className="h-4 w-24" /></td>
                  <td className={`min-w-0 ${autoserviceListTdClass}`}><Skeleton className="h-4 w-40" /></td>
                  <td className={`w-20 whitespace-nowrap ${autoserviceListTdRightClass}`}><Skeleton className="ml-auto h-4 w-10" /></td>
                  <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass}`}><Skeleton className="ml-auto h-4 w-16" /></td>
                  <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass}`}><Skeleton className="ml-auto h-4 w-16" /></td>
                  <td className={`w-40 pl-3 ${autoserviceListTdClass} truncate text-center`}><Skeleton className="mx-auto h-4 w-20" /></td>
                </tr>
              ))
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-ink-muted">
                  Позиций пока нет
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => (
                <tr
                  key={row.id}
                  className={autoserviceListTrClickableClass}
                  onClick={() => setViewReceiptLine(row)}
                >
                  <td className={`${autoserviceListTdClass} whitespace-nowrap text-ink-muted`}>{formatDate(row.doc_date)}</td>
                  <td className={`min-w-0 ${autoserviceListTdClass}`}>
                    <div className="w-0 min-w-full truncate font-semibold text-ink">{row.name || '—'}</div>
                  </td>
                  <td className={`w-20 whitespace-nowrap text-ink-muted ${autoserviceListTdRightClass} tabular-nums`}>
                    {row.quantity} {formatShopPartUnit(row.unit)}
                  </td>
                  <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums`}>
                    {formatAutoserviceWarehouseMoney(row.unit_price)}
                  </td>
                  <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>
                    {formatAutoserviceWarehouseMoney(row.line_total)}
                  </td>
                  <td className={`w-40 pl-3 ${autoserviceListTdClass} truncate text-center`}>
                    {row.repair_order_number ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openRepairOrder(row.repair_order_id);
                        }}
                        className="cursor-pointer text-xs font-medium text-brand-600 hover:underline bg-transparent border-0 p-0"
                      >
                        Заказ-наряд {row.repair_order_number}
                      </button>
                    ) : row.doc_number ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDocId(row.doc_id);
                        }}
                        className="cursor-pointer text-xs font-medium text-brand-600 hover:underline bg-transparent border-0 p-0"
                      >
                        № {row.doc_number}
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className={autoserviceListMobileWrapClass}>
        {loading && rows.length === 0 ? (
          <div className="divide-y divide-line-soft">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={`msk-${index}`} className="border-b border-line-soft py-2 last:border-b-0">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="mt-1 h-4 w-40" />
              </div>
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-muted">Позиций пока нет</p>
        ) : (
          filteredRows.map((row) => (
            <ReceiptMobileCard
              key={row.id}
              row={row}
              onOpen={() => setViewReceiptLine(row)}
            />
          ))
        )}
      </div>

      <AutoserviceReceiptDocumentModal
        docId={selectedDocId}
        onClose={() => setSelectedDocId(null)}
        onUpdated={loadRows}
        onDeleteRequest={(doc) => setDeleteDoc(doc)}
        deleting={Boolean(deletingDocId)}
      />

      <ConfirmDialog
        open={Boolean(deleteDoc)}
        onClose={() => {
          if (!deletingDocId) setDeleteDoc(null);
        }}
        onConfirm={handleDeleteConfirm}
        title="Удалить поступление?"
        message={
          deleteDoc
            ? `Поступление ${deleteDoc.number} будет удалено вместе с записями на складе, как будто его не было.`
            : ''
        }
        confirmLabel="Удалить"
        danger
        loading={Boolean(deletingDocId)}
      />

      <Modal
        open={Boolean(viewReceiptLine)}
        onClose={() => setViewReceiptLine(null)}
        title={viewReceiptLine ? `Поступление · ${viewReceiptLine.name || '—'}` : 'Поступление'}
        size="sm"
        draggable
      >
        {viewReceiptLine ? (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <p>
                <span className="text-ink-muted">Дата:</span>{' '}
                <span className="text-ink">{formatDate(viewReceiptLine.doc_date)}</span>
              </p>
              <p>
                <span className="text-ink-muted">Поставщик:</span>{' '}
                <span className="text-ink">{viewReceiptLine.supplier_name || '—'}</span>
              </p>
              <p>
                <span className="text-ink-muted">Кол-во:</span>{' '}
                <span className="text-ink">{viewReceiptLine.quantity} {formatShopPartUnit(viewReceiptLine.unit)}</span>
              </p>
              <p>
                <span className="text-ink-muted">Цена:</span>{' '}
                <span className="text-ink">{formatAutoserviceWarehouseMoney(viewReceiptLine.unit_price)}</span>
              </p>
              <p>
                <span className="text-ink-muted">Сумма:</span>{' '}
                <span className="text-ink font-semibold tabular-nums">{formatAutoserviceWarehouseMoney(viewReceiptLine.line_total)}</span>
              </p>
            </div>
            <p>
              <span className="text-ink-muted">Бренд:</span>{' '}
              <span className="text-ink">{viewReceiptLine.brand || '—'}</span>
            </p>
            <p>
              <span className="text-ink-muted">Артикул:</span>{' '}
              <span className="text-ink">{viewReceiptLine.article || '—'}</span>
            </p>
            <p>
              <span className="text-ink-muted">Документ:</span>{' '}
              {viewReceiptLine.repair_order_id ? (
                <button
                  type="button"
                  onClick={() => openRepairOrder(viewReceiptLine.repair_order_id)}
                  className="cursor-pointer font-medium text-brand-600 transition hover:underline"
                >
                  Заказ-наряд {viewReceiptLine.repair_order_number}
                </button>
              ) : viewReceiptLine.doc_number ? (
                <span className="text-ink">№ {viewReceiptLine.doc_number}</span>
              ) : (
                '—'
              )}
            </p>
            <AutoserviceWarehouseItemMovements
              movements={viewReceiptMovements}
              loading={viewReceiptMovementsLoading}
              error={viewReceiptMovementsError}
              showReceipts={false}
            />
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setViewReceiptLine(null)}
                className="inline-flex h-11 items-center justify-center rounded-sg-sm border border-line-strong bg-surface px-4 text-sm font-medium text-ink-soft transition hover:bg-surface-muted md:h-10"
              >
                Закрыть
              </button>
              <button
                type="button"
                onClick={() => {
                  const row = viewReceiptLine;
                  if (row) {
                    setViewReceiptLine(null);
                    setEditReceiptLine(row);
                  }
                }}
                className="inline-flex h-11 items-center justify-center rounded-sg-sm bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 md:h-10"
              >
                Редактировать
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <AutoserviceWarehouseAddModal
        open={Boolean(editReceiptLine)}
        onClose={closeReceiptEdit}
        onSubmit={handleReceiptEdit}
        submitting={editReceiptSaving}
        title="Редактировать позицию"
        submitLabel="Сохранить"
        mode="edit"
        showRosskoLookup={false}
        showBrandAndArticle
        showUnitSelector
        initialValues={editReceiptLine}
      />

      <RepairOrderViewModal
        order={viewRepairOrder}
        loading={viewRepairOrderLoading}
        enablePayment
        wrapperZIndex="var(--sg-z-modal-elevated-shell)"
        onClose={() => setViewRepairOrder(null)}
        onOrderChange={(updated) => setViewRepairOrder(updated)}
      />
    </div>
  );
}
