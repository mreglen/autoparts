import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { apiAxios } from '../../utils/apiClient';
import { readStaleCache, writeStaleCache } from '../../utils/staleDataCache';
import { useAuthReady } from '../../hooks/useAuthReady';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
import { ConfirmDialog, SkeletonListCards } from '../../components/UI';
import { subscribeToPushNotifications } from '../../redux/slices/ChatSlice';
import { fetchSalesMenuCounts } from '../../redux/slices/SalesMenuCountsSlice';
import { MOBILE_PULL_REFRESH_EVENT } from '../../utils/mobileRouteRefresh';
import {
  AVITO_RETURN_STATUS_LABELS,
  AVITO_RETURN_TRANSITION_OPTIONS,
  SELLER_NEXT_STATUSES,
  getReturnReasonLabel,
  getReturnStatusColor,
  getReturnStatusLabel,
} from '../../utils/returnStatusUi';

const fieldClass =
  'w-full min-h-11 rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm max-md:text-base text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/30';

const actionButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-xl bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50';

function SiteReturnCard({ item, onStatusChange }) {
  const [status, setStatus] = useState(item.status_code);
  const [sellerNote, setSellerNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmRejectOpen, setConfirmRejectOpen] = useState(false);

  const nextOptions = SELLER_NEXT_STATUSES[item.status_code] || [];

  const handleSave = async () => {
    setSaving(true);
    try {
      await onStatusChange(item.id, status, sellerNote);
    } finally {
      setSaving(false);
      setConfirmRejectOpen(false);
    }
  };

  const handleSaveClick = () => {
    if (status === 'rejected') {
      setConfirmRejectOpen(true);
      return;
    }
    handleSave();
  };

  const order = item.order;

  return (
    <>
      <article className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap justify-between gap-3">
          <div>
            <p className="text-xs text-gray-500">Заявка №{item.id} · Заказ №{item.order_id}</p>
            <p className="font-semibold text-gray-900">{getReturnReasonLabel(item.reason)}</p>
            {order && (
              <p className="mt-1 text-sm text-gray-600">
                {order.buyer_name} · {order.buyer_phone}
              </p>
            )}
          </div>
          <span className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ring-1 ${getReturnStatusColor(item.status_code)}`}>
            {getReturnStatusLabel(item.status_code)}
          </span>
        </div>
        {item.comment && <p className="mt-2 text-sm text-gray-700">{item.comment}</p>}
        {item.attachments?.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {item.attachments.map((a) => (
              <a key={a.id} href={a.file_url} target="_blank" rel="noreferrer">
                <img src={a.file_url} alt="" className="h-14 w-14 rounded border object-cover" />
              </a>
            ))}
          </div>
        )}
        {nextOptions.length > 0 && (
          <div className="mt-4 space-y-2 border-t border-gray-100 pt-4">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className={fieldClass}
            >
              <option value={item.status_code}>{getReturnStatusLabel(item.status_code)} (текущий)</option>
              {nextOptions.map((s) => (
                <option key={s} value={s}>{getReturnStatusLabel(s)}</option>
              ))}
            </select>
            {(status === 'rejected' || sellerNote) && (
              <textarea
                value={sellerNote}
                onChange={(e) => setSellerNote(e.target.value)}
                placeholder="Комментарий продавца (обязателен при отклонении)"
                rows={2}
                className={`${fieldClass} min-h-[88px] resize-y`}
              />
            )}
            {status !== item.status_code && (
              <button
                type="button"
                disabled={saving || (status === 'rejected' && !sellerNote.trim())}
                onClick={handleSaveClick}
                className={actionButtonClass}
              >
                {saving ? 'Сохранение…' : 'Обновить статус'}
              </button>
            )}
          </div>
        )}
      </article>

      <ConfirmDialog
        open={confirmRejectOpen}
        onClose={() => setConfirmRejectOpen(false)}
        onConfirm={handleSave}
        title="Отклонить возврат?"
        message="Покупатель получит отказ. Комментарий будет отправлен вместе с решением."
        confirmLabel="Отклонить"
        cancelLabel="Назад"
        danger
        loading={saving}
      />
    </>
  );
}

const WAREHOUSE_NEXT_STATUSES = {
  requested: ['reviewing', 'approved', 'rejected'],
  reviewing: ['approved', 'rejected'],
  approved: ['sent', 'rejected'],
  sent: ['refunded'],
  refunded: ['closed'],
};

function WarehouseReturnCard({ item, onStatusChange }) {
  const [nextStatus, setNextStatus] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmRejectOpen, setConfirmRejectOpen] = useState(false);
  const options = WAREHOUSE_NEXT_STATUSES[item.status_code] || [];

  const applyStatus = async () => {
    setSaving(true);
    try {
      await onStatusChange(item.id, nextStatus, note);
      setNextStatus('');
      setNote('');
    } finally {
      setSaving(false);
      setConfirmRejectOpen(false);
    }
  };

  const handleApplyClick = () => {
    if (nextStatus === 'rejected') {
      setConfirmRejectOpen(true);
      return;
    }
    applyStatus();
  };

  return (
    <>
      <article className="rounded-2xl border border-indigo-200 bg-indigo-50/30 p-4">
        <div className="flex flex-wrap justify-between gap-3">
          <div>
            <p className="text-xs text-gray-500">
              Склад автосервиса · заявка №{item.id} · заказ №{item.source_order_id}
            </p>
            <p className="font-semibold text-gray-900">{item.name}</p>
            <p className="mt-1 text-sm text-gray-600">
              {item.supplier_name} · {item.quantity} шт.
            </p>
            <p className="mt-1 text-xs text-gray-500">{getReturnReasonLabel(item.reason)}</p>
          </div>
          <span className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ring-1 ${getReturnStatusColor(item.status_code)}`}>
            {getReturnStatusLabel(item.status_code)}
          </span>
        </div>
        {item.processing_mode === 'manual' ? (
          <p className="mt-2 text-xs font-medium text-amber-700">Ручная обработка поставщиком</p>
        ) : null}
        {item.comment ? <p className="mt-3 text-sm text-gray-700">{item.comment}</p> : null}
        {item.photo_urls?.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {item.photo_urls.map((url) => (
              <a key={url} href={url} target="_blank" rel="noreferrer">
                <img src={url} alt="" className="h-14 w-14 rounded-lg border object-cover" />
              </a>
            ))}
          </div>
        ) : null}
        {options.length ? (
          <div className="mt-4 space-y-2 border-t border-indigo-100 pt-4">
            <select
              value={nextStatus}
              onChange={(event) => setNextStatus(event.target.value)}
              className={fieldClass}
            >
              <option value="">Выберите следующий статус</option>
              {options.map((statusCode) => (
                <option key={statusCode} value={statusCode}>
                  {getReturnStatusLabel(statusCode)}
                </option>
              ))}
            </select>
            {nextStatus === 'rejected' ? (
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Причина отклонения"
                rows={2}
                className={`${fieldClass} min-h-[88px] resize-y`}
              />
            ) : null}
            <button
              type="button"
              disabled={!nextStatus || saving || (nextStatus === 'rejected' && !note.trim())}
              onClick={handleApplyClick}
              className={actionButtonClass}
            >
              {saving ? 'Сохранение…' : 'Обновить статус'}
            </button>
          </div>
        ) : null}
      </article>

      <ConfirmDialog
        open={confirmRejectOpen}
        onClose={() => setConfirmRejectOpen(false)}
        onConfirm={applyStatus}
        title="Отклонить возврат?"
        message="Заявка со склада автосервиса будет отклонена с указанной причиной."
        confirmLabel="Отклонить"
        cancelLabel="Назад"
        danger
        loading={saving}
      />
    </>
  );
}

function AvitoReturnCard({ order, onAcceptReturn, onTransition }) {
  const [terminal, setTerminal] = useState('');
  const [transition, setTransition] = useState('');
  const [busy, setBusy] = useState(false);

  const statusLabel = AVITO_RETURN_STATUS_LABELS[order.avito_status_code] || order.avito_status_code;

  return (
    <article className="rounded-2xl border border-orange-200 bg-orange-50/30 p-4">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <p className="text-xs text-gray-500">Avito · ID {order.avito_order_id}</p>
          <p className="font-semibold text-gray-900">{Number(order.total_amount || 0).toLocaleString('ru-RU')} ₽</p>
        </div>
        <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-medium text-orange-800">{statusLabel}</span>
      </div>
      <div className="mt-4 space-y-2">
        <input
          type="text"
          value={terminal}
          onChange={(e) => setTerminal(e.target.value)}
          placeholder="Номер отделения Почты России"
          className={fieldClass}
        />
        <button
          type="button"
          disabled={busy || !terminal.trim()}
          onClick={async () => {
            setBusy(true);
            try {
              await onAcceptReturn(order.id, terminal.trim());
            } finally {
              setBusy(false);
            }
          }}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-orange-600 px-4 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 sm:w-auto"
        >
          Принять возврат (Почта России)
        </button>
        <div className="flex flex-col gap-2 sm:flex-row">
          <select
            value={transition}
            onChange={(e) => setTransition(e.target.value)}
            className={`${fieldClass} sm:flex-1`}
          >
            <option value="">Следующий этап возврата</option>
            {AVITO_RETURN_TRANSITION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy || !transition}
            onClick={async () => {
              setBusy(true);
              try {
                await onTransition(order.id, transition);
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Применить
          </button>
        </div>
      </div>
    </article>
  );
}

export default function SalesReturnsPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { isReady } = useAuthReady();
  const { user, permissionCodes } = useSelector((state) => state.auth);
  const sretCacheScope = user?.organization_id || user?.id || 'boot';
  const [initialCache] = useState(() => readStaleCache(`sales-returns:${sretCacheScope}`));
  const [loading, setLoading] = useState(() => !initialCache);
  const [siteReturns, setSiteReturns] = useState(() => initialCache?.site || []);
  const [avitoReturns, setAvitoReturns] = useState(() => initialCache?.avito || []);
  const [warehouseReturns, setWarehouseReturns] = useState(() => initialCache?.warehouse || []);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');

  const hasPermission = user?.is_admin || user?.is_seller
    || (user?.is_employee && permissionCodes?.includes('sales.returns'));

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [siteRes, avitoRes, warehouseRes] = await Promise.allSettled([
        apiAxios.get('/sales/returns'),
        apiAxios.get('/sales/avito-orders/returns'),
        apiAxios.get('/sales/warehouse-returns'),
      ]);
      if (siteRes.status === 'fulfilled') setSiteReturns(siteRes.value.data || []);
      if (avitoRes.status === 'fulfilled') setAvitoReturns(avitoRes.value.data || []);
      if (warehouseRes.status === 'fulfilled') setWarehouseReturns(warehouseRes.value.data || []);
    } catch {
      setError('Не удалось загрузить возвраты');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (siteReturns.length || avitoReturns.length || warehouseReturns.length) {
      writeStaleCache(`sales-returns:${sretCacheScope}`, { site: siteReturns, avito: avitoReturns, warehouse: warehouseReturns });
    }
  }, [siteReturns, avitoReturns, warehouseReturns, sretCacheScope]);

  useEffect(() => {
    if (!isReady) return;
    if (user && !hasPermission) navigate('/', { replace: true });
  }, [isReady, user, hasPermission, navigate]);

  useEffect(() => {
    if (!hasPermission) return;
    dispatch(subscribeToPushNotifications({ prompt: true }));
  }, [dispatch, hasPermission]);

  useEffect(() => {
    if (isReady && hasPermission) load();
  }, [isReady, hasPermission, load]);

  useEffect(() => {
    const onPullRefresh = (event) => {
      if (event.detail?.pathname === '/sales/returns') {
        load();
      }
    };
    window.addEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
    return () => window.removeEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
  }, [load]);

  const handleStatusChange = async (returnId, statusCode, sellerNote) => {
    await apiAxios.patch(`/sales/returns/${returnId}/status`, {
      status_code: statusCode,
      seller_note: sellerNote || null,
    });
    dispatch(fetchSalesMenuCounts());
    load();
  };

  const handleAvitoAccept = async (orderId, terminal) => {
    await apiAxios.post(`/sales/avito-orders/${orderId}/accept-return`, {
      terminal_number: terminal,
    });
    setNotice('Запрос на принятие возврата отправлен в Avito');
    load();
  };

  const handleWarehouseStatusChange = async (returnId, statusCode, sellerNote) => {
    await apiAxios.patch(`/sales/warehouse-returns/${returnId}/status`, {
      status_code: statusCode,
      seller_note: sellerNote || null,
    });
    load();
  };

  const handleAvitoTransition = async (orderId, transitionValue) => {
    await apiAxios.post(`/sales/avito-orders/${orderId}/transition`, { transition: transitionValue });
    load();
  };

  if (!isReady) return <AuthLoadingScreen />;
  if (!hasPermission) return null;

  return (
    <div className="mt-4 space-y-8 px-4 pb-[var(--sg-mobile-bottom-nav-total,4rem)] sm:mt-5 sm:px-0 sm:pb-10">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Возвраты</h1>
        <p className="mt-1 text-sm text-gray-600">Заявки покупателей и возвраты Avito</p>
      </div>

      {error && <p className="text-red-600">{error}</p>}
      {notice ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}

      {loading && siteReturns.length === 0 && avitoReturns.length === 0 && warehouseReturns.length === 0 ? (
        <SkeletonListCards count={3} />
      ) : (
        <>
          <section>
            <h2 className="mb-3 text-lg font-bold text-gray-900">Заявки с сайта</h2>
            {siteReturns.length === 0 && (
              <p className="text-sm text-gray-500">Нет заявок на возврат</p>
            )}
            <div className="space-y-4">
              {siteReturns.map((item) => (
                <SiteReturnCard key={item.id} item={item} onStatusChange={handleStatusChange} />
              ))}
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-lg font-bold text-gray-900">
              Возвраты со склада автосервиса
            </h2>
            {warehouseReturns.length === 0 ? (
              <p className="text-sm text-gray-500">Нет заявок со склада автосервиса</p>
            ) : null}
            <div className="space-y-4">
              {warehouseReturns.map((item) => (
                <WarehouseReturnCard
                  key={item.id}
                  item={item}
                  onStatusChange={handleWarehouseStatusChange}
                />
              ))}
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-lg font-bold text-gray-900">Avito</h2>
            {avitoReturns.length === 0 && (
              <p className="text-sm text-gray-500">Нет заказов Avito в статусе возврата</p>
            )}
            <div className="space-y-4">
              {avitoReturns.map((order) => (
                <AvitoReturnCard
                  key={order.id}
                  order={order}
                  onAcceptReturn={handleAvitoAccept}
                  onTransition={handleAvitoTransition}
                />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
