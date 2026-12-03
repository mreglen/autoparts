import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import Modal from '../UI/Modal';
import {
  formatShopPartUnit,
  isManualEditableShopPart,
  priceWithMarkup,
  shopLineSum,
  shopPartDisplayName,
  shopPartPricingOptions,
} from '../../utils/repairOrderShopPartUtils';

const LazyClientProfileModal = lazy(() =>
  import('./ClientProfileModals').then((m) => ({ default: m.ClientProfileModal })),
);
const LazyEditGuestVehicleModal = lazy(() =>
  import('./ClientProfileModals').then((m) => ({ default: m.EditGuestVehicleModal })),
);

function formatMoney(value) {
  const n = Number(value);
  if (Number.isNaN(n)) return '0,00';
  return n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatRubles(value) {
  const n = Number(value);
  if (Number.isNaN(n)) return '0';
  return n.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function workLineSum(qty, unitPrice) {
  return (Number(qty) || 0) * (Number(unitPrice) || 0);
}

function executorPayAmount(qty, unitPrice, percent) {
  return workLineSum(qty, unitPrice) * (Number(percent) || 0) / 100;
}

function contractorDisplayName(row, contractors) {
  if (row?.contractor?.name) return row.contractor.name;
  const found = (contractors || []).find((c) => String(c.id) === String(row?.contractor_id));
  return found?.name || row?.contractor_id || '—';
}

function WorkDetail({ work, contractorOptions }) {
  const executors = work?.executors || [];
  const assignedContractors = (work?.contractors || []).filter((c) => c.contractor_id || c.contractor);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Наименование</p>
          <p className="text-sm text-ink">{work?.title || '—'}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Количество</p>
          <p className="text-sm text-ink">{work?.qty ?? '—'}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Цена за ед.</p>
          <p className="text-sm text-ink">{formatMoney(work?.unit_price || 0)} ₽</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Сумма</p>
          <p className="text-sm font-medium text-ink">{formatMoney(workLineSum(work?.qty, work?.unit_price))} ₽</p>
        </div>
      </div>
      {executors.length > 0 ? (
        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Исполнители</p>
          <ul className="space-y-1">
            {executors.map((ex, i) => (
              <li key={`${ex.employee_id || i}`} className="flex items-center justify-between text-sm">
                <span className="text-ink">{ex.name || ex.employee_id || '—'}</span>
                <span className="tabular-nums text-ink-soft">
                  {ex.percent ?? '0'}% · {formatMoney(executorPayAmount(work?.qty, work?.unit_price, ex.percent))} ₽
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {assignedContractors.length > 0 ? (
        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Подрядчики</p>
          <ul className="space-y-1">
            {assignedContractors.map((c, i) => (
              <li key={`${c.contractor_id || i}`} className="flex items-center justify-between text-sm">
                <span className="text-ink">{contractorDisplayName(c, contractorOptions)}</span>
                <span className="tabular-nums text-ink-soft">{formatMoney(c.amount)} ₽</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function ClientPartDetail({ part }) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Наименование</p>
        <p className="text-sm font-medium text-ink">{part?.title || '—'}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Количество</p>
          <p className="text-sm text-ink">{part?.qty ?? '—'} {formatShopPartUnit(part?.unit || 'pcs')}</p>
        </div>
      </div>
    </div>
  );
}

function ShopPartDetail({ part }) {
  const pricingOptions = useMemo(() => shopPartPricingOptions(part), [part]);
  const automaticClientUnit = priceWithMarkup(
    part?.unit_price,
    part?.markup_percent,
    { ...pricingOptions, clientUnitPriceOverride: null },
  );
  const clientUnit = part?.client_unit_price_override != null && part.client_unit_price_override !== ''
    ? part.client_unit_price_override
    : automaticClientUnit;
  const lineTotal = shopLineSum(part?.qty, part?.unit_price, part?.markup_percent, pricingOptions);
  const isEditable = isManualEditableShopPart(part);
  const lockedMessage = part?.is_imported || part?.source === 'rossko'
    ? 'Данную запчасть нельзя отредактировать, так как она куплена из заказов.'
    : 'Данную запчасть нельзя отредактировать.';
  return (
    <div className="space-y-4">
      {!isEditable ? (
        <div className="rounded-sg border border-warning-200 bg-warning-50 p-3 text-sm text-warning-800">
          {lockedMessage}
        </div>
      ) : null}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Наименование</p>
        <p className="text-sm font-medium text-ink">{shopPartDisplayName(part) || part?.title || '—'}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Количество</p>
          <p className="text-sm text-ink">{part?.qty ?? '—'} {formatShopPartUnit(part?.unit || 'pcs')}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Цена закупки</p>
          <p className="text-sm text-ink">{formatMoney(part?.unit_price || 0)} ₽</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Наценка</p>
          <p className="text-sm text-ink">{part?.markup_percent ?? 0}%</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Цена клиенту</p>
          <p className="text-sm text-ink">{formatMoney(clientUnit)} ₽</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Сумма</p>
          <p className="text-sm font-medium text-ink">{formatRubles(lineTotal)} ₽</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Источник</p>
          <p className="text-sm text-ink">{part?.source || 'ручная'}</p>
        </div>
      </div>
      {part?.stock_max_qty != null ? (
        <p className="text-xs text-ink-muted">Доступно на складе не более {part.stock_max_qty} {formatShopPartUnit(part?.unit || 'pcs')}</p>
      ) : null}
    </div>
  );
}

function ExecutorsDetail({ work, employees, contractors }) {
  const executors = work?.executors || [];
  const assignedContractors = (work?.contractors || []).filter((c) => c.contractor_id || c.contractor);
  return (
    <div className="space-y-3">
      {executors.length === 0 && assignedContractors.length === 0 ? (
        <p className="text-sm text-ink-muted">Исполнители не назначены</p>
      ) : null}
      {executors.map((ex, i) => {
        const employee = employees?.find((e) => String(e.id) === String(ex.employee_id));
        const pay = executorPayAmount(work?.qty, work?.unit_price, ex.percent);
        return (
          <div key={`${ex.employee_id || i}`} className="rounded-sg border border-line-soft bg-surface-muted/50 p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-ink">{employee?.name || ex.employee_id || '—'}</span>
              <span className="text-sm tabular-nums text-ink-soft">{ex.percent ?? '0'}%</span>
            </div>
            <p className="mt-1 text-sm text-ink-muted">Выплата: {formatMoney(pay)} ₽</p>
          </div>
        );
      })}
      {assignedContractors.map((c, i) => (
        <div
          key={`contractor-${c.contractor_id || i}`}
          className="rounded-sg border border-warning-100 bg-warning-50/60 p-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-ink">{contractorDisplayName(c, contractors)}</span>
            <span className="text-sm tabular-nums text-ink-soft">подряд</span>
          </div>
          <p className="mt-1 text-sm text-ink-muted">Сумма: {formatMoney(c.amount)} ₽</p>
        </div>
      ))}
    </div>
  );
}

function navArrowClass(disabled) {
  return `inline-flex h-7 w-7 items-center justify-center rounded-full transition ${
    disabled
      ? 'cursor-not-allowed text-ink-faint opacity-50'
      : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
  }`;
}

function DetailNavArrows({ nav }) {
  if (!nav || !nav.total) return null;
  return (
    <div className="flex items-center gap-1">
      <span className="mr-0.5 text-xs tabular-nums text-ink-muted">
        {nav.position}/{nav.total}
      </span>
      <button
        type="button"
        className={navArrowClass(!nav.canPrev)}
        disabled={!nav.canPrev}
        onClick={nav.onPrev}
        title="Предыдущая позиция (↑)"
        aria-label="Предыдущая позиция"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
        </svg>
      </button>
      <button
        type="button"
        className={navArrowClass(!nav.canNext)}
        disabled={!nav.canNext}
        onClick={nav.onNext}
        title="Следующая позиция (↓)"
        aria-label="Следующая позиция"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
    </div>
  );
}

export default function RepairOrderFieldDetailModal({
  open,
  item,
  clients,
  vehicles,
  serviceEmployees,
  serviceContractors,
  onClose,
  onClientSaved,
  onVehicleSaved,
  nav,
}) {
  const [clientVehicles, setClientVehicles] = useState(vehicles || []);

  useEffect(() => {
    setClientVehicles(vehicles || []);
  }, [vehicles]);

  const canNavigate = Boolean(open && nav && nav.total > 0);
  const navRef = useRef(nav);
  navRef.current = nav;
  useEffect(() => {
    if (!canNavigate) return undefined;
    const handler = (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      const target = event.target;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const current = navRef.current;
      if (!current) return;
      event.preventDefault();
      if (event.key === 'ArrowUp') {
        if (current.canPrev) current.onPrev?.();
      } else if (current.canNext) {
        current.onNext?.();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [canNavigate]);

  const { type, data } = item || {};

  const selectedClient = useMemo(
    () => (clients || []).find((c) => String(c.id) === String(data?.clientId)),
    [clients, data?.clientId],
  );

  const selectedVehicle = useMemo(
    () => (vehicles || []).find((v) => String(v.id) === String(data?.vehicleId)),
    [vehicles, data?.vehicleId],
  );

  const handleClientSaved = (updated) => {
    onClientSaved?.(updated);
  };

  const handleVehicleSaved = (updated) => {
    onVehicleSaved?.(updated);
  };

  if (!open || !type) return null;

  if (type === 'client') {
    return (
      <Suspense fallback={null}>
        <LazyClientProfileModal
          open={open && Boolean(selectedClient)}
          client={selectedClient}
          vehicles={clientVehicles}
          loading={false}
          onClose={onClose}
          onEditVehicle={() => {}}
          onAddVehicle={() => {}}
          onVinClick={() => {}}
          onSaved={handleClientSaved}
        />
      </Suspense>
    );
  }

  if (type === 'vehicle') {
    return (
      <Suspense fallback={null}>
        <LazyEditGuestVehicleModal
          open={open && Boolean(selectedVehicle)}
          vehicle={selectedVehicle}
          onClose={onClose}
          onSaved={handleVehicleSaved}
        />
      </Suspense>
    );
  }

  const titleByType = {
    work: 'Работа',
    clientPart: 'Запчасть клиента',
    shopPart: 'Запчасть исполнителя',
    executors: 'Исполнители по работе',
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={titleByType[type] || 'Детали'}
      size="sm"
      headerActions={<DetailNavArrows nav={nav} />}
    >
      {type === 'work' ? <WorkDetail work={data?.work} contractorOptions={serviceContractors} /> : null}
      {type === 'clientPart' ? <ClientPartDetail part={data?.part} /> : null}
      {type === 'shopPart' ? <ShopPartDetail part={data?.part} /> : null}
      {type === 'executors' ? (
        <ExecutorsDetail
          work={data?.work}
          employees={serviceEmployees}
          contractors={serviceContractors}
        />
      ) : null}
    </Modal>
  );
}
