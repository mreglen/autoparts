import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useAuthReady } from '../../hooks/useAuthReady';
import useHistoryBack from '../../hooks/useHistoryBack';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
import GarageQuickAddModal from '../../components/Garage/GarageQuickAddModal';
import { apiRequest } from '../../utils/apiClient';
import { validatePhoneOptional } from '../../utils/contactValidation';
import { parseWallClockDate } from '../../utils/serverDate';
import { canUseClientMarkup } from '../../utils/clientMarkupUtils';
import { canEditClientMarkupSettings } from '../../utils/autoservicePermissions';
import { canReviewRepairOrders } from '../../utils/autoservicePermissions';
import { repairOrderNumberLabel } from '../../utils/autoserviceOrderDisplay';
import AutoserviceClientAddModal from '../../components/Autoservice/AutoserviceClientAddModal';
import AutoserviceSearchableSelect from '../../components/Autoservice/AutoserviceSearchableSelect';
import WorkCatalogInput from '../../components/Autoservice/WorkCatalogInput';
import NumericInput from '../../components/UI/NumericInput';
import PurchaseItemsPickerModal from '../../components/Autoservice/PurchaseItemsPickerModal';
import RepairOrderStockPickerModal from '../../components/Autoservice/RepairOrderStockPickerModal';
import RepairOrderFieldDetailModal from '../../components/Autoservice/RepairOrderFieldDetailModal';
import RepairOrderDeliveryModal from '../../components/Autoservice/RepairOrderDeliveryModal';
import AutoserviceWarehouseAddModal from '../../components/Autoservice/AutoserviceWarehouseAddModal';
import ShopPartMarkupPopover from '../../components/Autoservice/ShopPartMarkupPopover';
import Modal, { ConfirmDialog } from '../../components/UI/Modal';
import Button from '../../components/UI/Button';
import { Z_MOBILE_STICKY_FOOTER } from '../../constants/mobileTokens';
import {
  clearRepairOrderFormDraft,
  newRepairOrderDraftToken,
  readRepairOrderFormDraft,
  repairOrderFormSnapshotHasContent,
  writeRepairOrderFormDraft,
} from '../../utils/repairOrderFormDraft';
import {
  clearRepairOrderCartDraft,
  importCartItemsToRepairOrder,
  mapCartItemsToShopParts,
  readRepairOrderCartDraft,
  saveRepairOrderCartDraft,
} from '../../utils/repairOrderCartDraft';
import {
  clearRepairOrderPurchaseDraft,
  importPurchaseGroupsToRepairOrder,
  mapPurchaseItemsToShopParts,
  persistPurchaseDraftGroups,
  readRepairOrderPurchaseDraft,
  removeItemFromPurchaseDraftGroups,
  saveLinkedRepairOrder,
} from '../../utils/repairOrderPurchaseDraft';
import {
  applyManualShopPartFormValues,
  clampWarehouseShopPartQty,
  isManualEditableShopPart,
  isValidShopPartQty,
  isWarehouseLinkedShopPart,
  manualShopPartFormValues,
  priceInputValue,
  priceWithMarkup,
  shopLineSum,
  shopPartDisplayName,
  shopPartPricingOptions,
  formatShopPartUnit,
  warehouseStockKey,
} from '../../utils/repairOrderShopPartUtils';
import { UPD_VAT_RATE, formatVatRate, orderVatRate, splitVatInclusive } from '../../utils/updDocument';
import Toast from '../../components/UI/Toast';

const pillInputClass = 'sg-pill-input mt-1';
const pillTextareaClass = 'sg-pill-textarea mt-1';
const pillDateInputClass = 'sg-pill-input sg-native-date-input mt-1';

const linkActionClass = 'text-sm font-medium text-brand-600 hover:text-brand-700';

function MoreActionButton({ onClick, title = 'Подробнее', disabled }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      title={title}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-muted transition hover:bg-surface-muted hover:text-ink disabled:opacity-40"
    >
      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z"
        />
      </svg>
    </button>
  );
}

function SectionAddLink({ onClick, label = '+ Добавить' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${linkActionClass} max-lg:inline-flex max-lg:min-h-11 max-lg:items-center`}
    >
      {label}
    </button>
  );
}

function swapArrayItems(arr, index, direction) {
  const target = index + direction;
  if (target < 0 || target >= arr.length) return arr;
  const next = arr.slice();
  const tmp = next[index];
  next[index] = next[target];
  next[target] = tmp;
  return next;
}

function moveArrayItem(arr, from, to) {
  if (from === to || from < 0 || to < 0 || from >= arr.length || to >= arr.length) return arr;
  const next = arr.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function LineMoveButtons({ index, count, onMove, onDragStart, onDragEnd }) {
  const btnClass = (disabled) =>
    `inline-flex h-6 w-5 shrink-0 items-center justify-center rounded text-ink-muted transition ${
      disabled ? 'cursor-not-allowed opacity-30' : 'hover:bg-surface-muted hover:text-ink'
    }`;
  const canUp = index > 0;
  const canDown = index < count - 1;
  return (
    <span className="inline-flex shrink-0 items-center">
      {onDragStart ? (
        <span
          draggable
          title="Перетащить позицию"
          aria-label="Перетащить позицию"
          className="mr-0.5 inline-flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded text-ink-faint transition hover:bg-surface-muted hover:text-ink active:cursor-grabbing"
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = 'move';
            onDragStart();
          }}
          onDragEnd={onDragEnd}
        >
          <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
            <circle cx="9" cy="6" r="1.4" />
            <circle cx="15" cy="6" r="1.4" />
            <circle cx="9" cy="12" r="1.4" />
            <circle cx="15" cy="12" r="1.4" />
            <circle cx="9" cy="18" r="1.4" />
            <circle cx="15" cy="18" r="1.4" />
          </svg>
        </span>
      ) : null}
      <button
        type="button"
        className={btnClass(!canUp)}
        disabled={!canUp}
        title="Переместить выше"
        aria-label="Переместить выше"
        onClick={(e) => {
          e.stopPropagation();
          if (canUp) onMove(index, -1);
        }}
      >
        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
        </svg>
      </button>
      <button
        type="button"
        className={btnClass(!canDown)}
        disabled={!canDown}
        title="Переместить ниже"
        aria-label="Переместить ниже"
        onClick={(e) => {
          e.stopPropagation();
          if (canDown) onMove(index, 1);
        }}
      >
        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
    </span>
  );
}

const btnPrimaryClass =
  'inline-flex min-h-11 items-center justify-center rounded-sg-sm bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60 sm:min-h-10';

const btnSecondaryClass =
  'inline-flex min-h-11 items-center justify-center rounded-sg-sm border border-line-strong bg-surface px-4 text-sm font-medium text-ink-soft transition hover:bg-surface-muted disabled:opacity-60 sm:min-h-10';

const orderFormPageClass =
  'w-full min-w-0 pt-0 pb-28 max-lg:pb-[calc(var(--sg-mobile-sticky-bottom-offset)+8.5rem)] lg:pb-24';

const lineItemRowClass =
  'flex min-w-0 flex-col gap-1 lg:flex-row lg:flex-nowrap lg:items-center lg:gap-1';

const lineItemIdentityClass = 'flex min-w-0 items-center gap-1 lg:contents';

const lineItemControlsClass =
  'flex min-w-0 flex-wrap items-center gap-1 max-lg:pl-[1.125rem] lg:contents';

const lineIndexClass = 'w-3.5 shrink-0 text-center text-[11px] tabular-nums text-ink-muted';

const lineDeleteBtnCompactClass =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs leading-none text-danger-600 transition hover:bg-danger-50 hover:text-danger-700';

function FieldLabel({ children, optional = false, action }) {
  return (
    <div className="flex items-end justify-between gap-2">
      <span className="block min-w-0 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
        {children}
        {optional ? <span className="font-normal text-ink-faint"> (необязательно)</span> : null}
      </span>
      {action}
    </div>
  );
}

function formatMoney(value) {
  const n = Number(value);
  if (Number.isNaN(n)) return '0,00';
  return n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatRubles(value) {
  const n = Number(value);
  if (Number.isNaN(n)) return '0';
  return n.toLocaleString('ru-RU', { maximumFractionDigits: 0 });
}

function lineSum(qty, unitPrice) {
  const q = Number(qty) || 0;
  const p = Number(unitPrice) || 0;
  return Math.round(q * p * 100) / 100;
}

function vehicleLabel(v) {
  if (!v) return '—';
  const parts = [v.make, v.model, v.year].filter(Boolean);
  const base = parts.join(' ') || 'Авто';
  if (v.plate) return `${base} (${v.plate})`;
  return base;
}

function toLocalInputValue(iso) {
  if (!iso) return '';
  const d = parseWallClockDate(iso);
  if (!d || Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInputValue(local) {
  if (!local) return null;
  const d = new Date(local);
  if (Number.isNaN(d.getTime())) return null;
  return local.length === 16 ? `${local}:00` : local;
}

function emptyWork() {
  return { title: '', catalog_work_id: '', qty: 1, unit_price: '', executors: [], contractors: [] };
}

function workUnitPriceFromApi(value) {
  if (value == null || value === '') return '';
  const amount = Number(value);
  if (Number.isNaN(amount) || amount === 0) return '';
  return priceInputValue(value);
}

function workUnitPriceToPayload(value) {
  if (value == null || value === '') return 0;
  const amount = Number(value);
  return Number.isNaN(amount) ? 0 : amount;
}

function emptyExecutor(employeeId = '', percent = '') {
  return { employee_id: employeeId, percent };
}

function emptyContractorAssignment(contractorId = '', amount = '') {
  return { contractor_id: contractorId, amount };
}

function workPayAmount(qty, unitPrice, percent) {
  return lineSum(qty, unitPrice) * (Number(percent) || 0) / 100;
}

function emptyClientPart() {
  return { title: '', qty: '', unit: 'pcs' };
}

function sanitizePositiveIntegerInput(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/^0+/, '') || '';
}

function isEmptyWorkRow(w) {
  if (String(w?.title || '').trim()) return false;
  if (w?.catalog_work_id) return false;
  if ((w?.executors || []).some((ex) => ex.employee_id)) return false;
  if ((w?.contractors || []).some((c) => c.contractor_id)) return false;
  if (String(w?.unit_price ?? '') !== '') return false;
  return Number(w?.qty) === 1;
}

function isEmptyClientPartRow(p) {
  return !String(p?.title || '').trim() && (p?.qty === '' || p?.qty == null);
}

function isEmptyShopPartRow(p) {
  if (p?.pending_import || p?.pending_cart_import) return false;
  if (p?.id) return false;
  if (p?.source && p.source !== 'manual') return false;
  if (String(p?.title || '').trim()) return false;
  if (String(p?.brand || '').trim() || String(p?.partnumber || '').trim()) return false;
  return Number(p?.qty) === 1 && Number(p?.unit_price) === 0;
}

function mergeShopPartIdsFromServer(localParts, serverOrder) {
  const serverParts = serverOrder?.shop_parts || [];
  const serverById = new Map(
    serverParts.filter((part) => part.id != null).map((part) => [part.id, part]),
  );
  const serverUnmatched = serverParts.filter(
    (part) => !localParts.some((local) => local.id && String(local.id) === String(part.id)),
  );
  let unmatchedIdx = 0;

  return localParts.map((local) => {
    if (local.id) {
      const serverPart = serverById.get(local.id);
      if (!serverPart) return local;
      return {
        ...local,
        is_imported: Boolean(serverPart.is_imported),
        is_in_cart: Boolean(serverPart.is_in_cart),
        is_manual_editable: Boolean(serverPart.is_manual_editable),
        return_kind: serverPart.return_kind || null,
      };
    }
    if (local.pending_import || local.pending_cart_import) return local;
    const serverPart = serverUnmatched[unmatchedIdx];
    if (!serverPart?.id) return local;
    unmatchedIdx += 1;
    return {
      ...local,
      id: serverPart.id,
      is_imported: Boolean(serverPart.is_imported),
      is_in_cart: Boolean(serverPart.is_in_cart),
      is_manual_editable: Boolean(serverPart.is_manual_editable),
      return_kind: serverPart.return_kind || null,
    };
  });
}

const AUTO_SAVE_DELAY_MS = 1200;

function emptyShopPart(overrides = {}, defaultMarkupPercent = 0) {
  return {
    title: '',
    brand: '',
    partnumber: '',
    qty: 1,
    unit: 'pcs',
    unit_price: '0',
    markup_percent: String(defaultMarkupPercent),
    client_unit_price_override: '',
    source: 'manual',
    product_id: null,
    autoservice_stock_item_id: null,
    stock_max_qty: null,
    rossko_brand: '',
    rossko_partnumber: '',
    ...overrides,
  };
}

function shopPartLineValue(part) {
  const hasBrandOrArticle = Boolean(
    part?.brand || part?.partnumber || part?.rossko_brand || part?.rossko_partnumber,
  );
  if (!hasBrandOrArticle) return part?.title ?? '';
  return shopPartDisplayName(part) === '—' ? (part?.title || '') : shopPartDisplayName(part);
}

function shopPartNameParts(part) {
  const brand = String(part?.brand || part?.rossko_brand || '').trim();
  const article = String(part?.partnumber || part?.rossko_partnumber || '').trim();
  const title = String(part?.title || '').trim();
  const codeLine = [brand, article].filter(Boolean).join(' ');

  if (codeLine && title) {
    const titleLower = title.toLowerCase();
    const codeLower = codeLine.toLowerCase();
    if (titleLower === codeLower || titleLower.startsWith(`${codeLower} `)) {
      return { primary: title, secondary: '' };
    }
    return { primary: codeLine, secondary: title };
  }
  if (codeLine) return { primary: codeLine, secondary: '' };
  return { primary: title || '—', secondary: '' };
}

const shopPartNameBoxClass =
  'flex min-h-9 min-w-0 w-full items-center rounded-full border border-transparent bg-gray-100 px-2.5 py-1 text-sm text-ink max-lg:items-start lg:h-8 lg:min-h-8 lg:py-0';

function ShopPartNameField({
  part,
  isManualEditable,
  isNameLocked,
  onEdit,
  onChange,
  action,
}) {
  const { primary, secondary } = shopPartNameParts(part);
  const label = [primary, secondary].filter(Boolean).join(' ') || shopPartDisplayName(part) || '—';
  const boxClass = action ? `${shopPartNameBoxClass} pr-8` : shopPartNameBoxClass;

  if (isManualEditable) {
    return (
      <div className="relative min-w-0">
        <button
          type="button"
          className={`${boxClass} text-left hover:bg-surface-muted/80`}
          onClick={onEdit}
          title={label}
        >
          <span className="block min-w-0 font-medium max-lg:whitespace-normal max-lg:break-words max-lg:line-clamp-2 lg:truncate">{label}</span>
        </button>
        {action ? <div className="absolute right-2 top-1/2 -translate-y-1/2">{action}</div> : null}
      </div>
    );
  }

  if (isNameLocked) {
    return (
      <div className="relative min-w-0">
        <div
          className={`${boxClass} cursor-default bg-surface-muted/80 opacity-90`}
          title={label}
        >
          <span className="block min-w-0 font-medium max-lg:whitespace-normal max-lg:break-words max-lg:line-clamp-2 lg:truncate">{label}</span>
        </div>
        {action ? <div className="absolute right-2 top-1/2 -translate-y-1/2">{action}</div> : null}
      </div>
    );
  }

  return (
    <div className="relative min-w-0">
      <input
        className={`${boxClass} focus:border-brand-400 focus:bg-white focus:outline-none focus:ring-0`}
        placeholder="Бренд, артикул, наименование"
        value={shopPartLineValue(part)}
        onChange={onChange}
        title={shopPartLineValue(part)}
      />
      {action ? <div className="absolute right-2 top-1/2 -translate-y-1/2">{action}</div> : null}
    </div>
  );
}

const compactControlInputClass =
  'sg-pill-input sg-pill-input-sm shrink-0 tabular-nums lg:h-8';

const compactControlSelectClass =
  'sg-pill-select sg-pill-input-sm shrink-0 lg:h-8';

const shopPartControlInputClass = compactControlInputClass;
const shopPartControlSelectClass = compactControlSelectClass;

const clientPartTitleInputClass =
  'sg-pill-input sg-pill-input-sm min-w-0 flex-1 lg:h-8';

const clientPartControlInputClass = `${compactControlInputClass} w-12 px-1.5 text-center`;

const clientPartControlSelectClass = `${compactControlSelectClass} w-[3.75rem] px-1.5`;

const workExecutorGroupClass =
  'inline-flex min-h-9 min-w-0 shrink-0 items-stretch overflow-hidden rounded-full border border-line bg-surface max-lg:flex-1 lg:min-h-8 lg:w-44';
const workExecutorLabelBtnClass =
  'flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-3 py-1 text-left text-sm text-ink transition hover:bg-surface-muted';
const workExecutorActionBtnClass =
  'flex h-full w-7 shrink-0 items-center justify-center text-ink-muted transition hover:bg-surface-muted';

function AssignSection({ title, selectedCount, children }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{title}</h4>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
            selectedCount ? 'bg-brand-50 text-brand-700' : 'text-ink-faint'
          }`}
        >
          {selectedCount ? `${selectedCount} выбрано` : 'не выбрано'}
        </span>
      </div>
      {children}
    </div>
  );
}

function WorkAssignPicker({
  employees,
  contractors,
  work,
  onToggle,
  onPercentChange,
  onAddEmployee,
  onToggleContractor,
  onAmountChange,
  onAddContractor,
}) {
  const [activeTab, setActiveTab] = useState('employees');
  const [employeeQuery, setEmployeeQuery] = useState('');
  const [contractorQuery, setContractorQuery] = useState('');
  const executors = work?.executors || [];
  const assignedContractors = work?.contractors || [];
  const checkedById = new Map(
    executors
      .filter((ex) => ex.employee_id)
      .map((ex) => [String(ex.employee_id), ex]),
  );
  const contractorById = new Map(
    assignedContractors
      .filter((c) => c.contractor_id)
      .map((c) => [String(c.contractor_id), c]),
  );
  const employeesFiltered = (employees || []).filter(
    (emp) => !employeeQuery.trim()
      || String(emp.name || '').toLowerCase().includes(employeeQuery.trim().toLowerCase()),
  );
  const contractorsFiltered = (contractors || []).filter(
    (row) => !contractorQuery.trim()
      || String(row.name || '').toLowerCase().includes(contractorQuery.trim().toLowerCase()),
  );
  const totalPercent = executors.reduce(
    (sum, ex) => sum + (Number(ex.percent) || 0),
    0,
  );
  const overLimit = totalPercent > 100;
  const contractorTotal = assignedContractors.reduce(
    (sum, c) => sum + (Number(c.amount) || 0),
    0,
  );

  const tabs = [
    { id: 'employees', label: 'Сотрудники', count: executors.length },
    { id: 'contractors', label: 'Подрядчики', count: assignedContractors.length },
  ];

  return (
    <div className="space-y-4">
      <div className="flex gap-2 border-b border-line-soft pb-2">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-sm font-medium transition ${
              activeTab === tab.id
                ? 'text-brand-600 border-b-2 border-brand-600'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            {tab.label}
            {tab.count > 0 ? ` (${tab.count})` : ''}
          </button>
        ))}
      </div>

      {activeTab === 'employees' ? (
        <div className="space-y-3">
          <input
            type="text"
            value={employeeQuery}
            onChange={(e) => setEmployeeQuery(e.target.value)}
            placeholder="Поиск сотрудника…"
            className="sg-pill-input sg-pill-input-sm w-full"
          />
          {employeesFiltered.length === 0 ? (
            <p className="text-sm text-ink-muted">{employeeQuery.trim() ? 'Не найдено' : 'Нет сотрудников'}</p>
          ) : (
            <div className="divide-y divide-line-soft">
              {employeesFiltered.map((emp) => {
                const ex = checkedById.get(String(emp.id));
                const checked = Boolean(ex);
                return (
                  <div key={emp.id} className="flex min-w-0 items-center gap-2 py-2">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggle(emp.id)}
                        className="h-4 w-4 shrink-0 rounded border-line text-brand-600 focus:ring-brand-500"
                      />
                      <span className="min-w-0 truncate text-sm text-ink">{emp.name}</span>
                    </label>
                    {checked ? (
                      <>
                        <NumericInput
                          mode="numeric"
                          className={`w-14 shrink-0 ${compactControlInputClass} px-1.5 text-center ${overLimit ? 'border-danger-600 text-danger-600' : ''}`}
                          value={ex.percent}
                          aria-label="Процент оплаты"
                          onChange={(e) => onPercentChange(emp.id, e.target.value)}
                        />
                        <span className="shrink-0 text-xs text-ink-muted">%</span>
                        <span className="w-20 shrink-0 text-right text-xs font-medium tabular-nums text-ink">
                          {formatMoney(workPayAmount(work?.qty, work?.unit_price, ex.percent))} ₽
                        </span>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
          {executors.length > 0 ? (
            <p className={`text-xs ${overLimit ? 'font-medium text-danger-600' : 'text-ink-muted'}`}>
              Всего {formatMoney(totalPercent)}%
              {overLimit ? ' — сумма процентов не может превышать 100%' : ` · доступно ещё ${formatMoney(Math.max(0, 100 - totalPercent))}%`}
            </p>
          ) : null}
          <SectionAddLink onClick={onAddEmployee} label="+ Сотрудник" />
        </div>
      ) : null}

      {activeTab === 'contractors' ? (
        <div className="space-y-3">
          <input
            type="text"
            value={contractorQuery}
            onChange={(e) => setContractorQuery(e.target.value)}
            placeholder="Поиск подрядчика…"
            className="sg-pill-input sg-pill-input-sm w-full"
          />
          {contractorsFiltered.length === 0 ? (
            <p className="text-sm text-ink-muted">
              {contractorQuery.trim() ? 'Не найдено' : 'Подрядчики не добавлены'}
            </p>
          ) : (
            <div className="divide-y divide-line-soft">
              {contractorsFiltered.map((row) => {
                const assigned = contractorById.get(String(row.id));
                const checked = Boolean(assigned);
                return (
                  <div key={row.id} className="flex min-w-0 items-center gap-2 py-2">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggleContractor(row.id)}
                        className="h-4 w-4 shrink-0 rounded border-line text-brand-600 focus:ring-brand-500"
                      />
                      <span className="min-w-0 truncate text-sm text-ink">{row.name}</span>
                    </label>
                    {checked ? (
                      <>
                        {row.salary_type === 'percent_work' ? (
                          <>
                            <NumericInput
                              mode="numeric"
                              className={`w-14 shrink-0 ${compactControlInputClass} px-1.5 text-center`}
                              value={assigned.percent || 0}
                              placeholder="0"
                              aria-label="Процент подрядчику"
                              onChange={(e) => onAmountChange(row.id, e.target.value)}
                            />
                            <span className="shrink-0 text-xs text-ink-muted">%</span>
                            <span className="w-20 shrink-0 text-right text-xs font-medium tabular-nums text-ink">
                              {formatMoney(workPayAmount(work?.qty, work?.unit_price, assigned.percent || 0))} ₽
                            </span>
                          </>
                        ) : (
                          <>
                            <NumericInput
                              mode="numeric"
                              className={`w-14 shrink-0 ${compactControlInputClass} px-1.5 text-center`}
                              value={assigned.amount || 0}
                              placeholder="0"
                              aria-label="Сумма подрядчику"
                              onChange={(e) => onAmountChange(row.id, e.target.value)}
                            />
                            <span className="shrink-0 text-xs text-ink-muted">₽</span>
                            <span className="w-20 shrink-0 text-right text-xs font-medium tabular-nums text-ink">
                              {formatMoney(assigned.amount || 0)} ₽
                            </span>
                          </>
                        )}
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
          {assignedContractors.length > 0 ? (
            <p className="text-xs text-ink-muted">
              Всего подрядчикам {formatMoney(contractorTotal)}%
            </p>
          ) : null}
          <SectionAddLink onClick={onAddContractor} label="+ Подрядчик" />
        </div>
      ) : null}
    </div>
  );
}

function mapShopPartFromApiView(p, defaultMarkupPercent = 0) {
  return {
    id: p.id,
    title: p.title || '',
    brand: p.brand || p.rossko_brand || '',
    partnumber: p.partnumber || p.rossko_partnumber || '',
    qty: (() => {
      const n = Number(p.qty ?? 1);
      if (Number.isNaN(n)) return 1;
      return (p.unit || 'pcs') === 'pcs' ? Math.round(n) : Number(n);
    })(),
    unit: p.unit || 'pcs',
    unit_price: priceInputValue(p.unit_price, '0'),
    markup_percent: String(p.markup_percent ?? defaultMarkupPercent),
    client_unit_price_override: priceInputValue(p.client_unit_price_override),
    source: p.source || 'manual',
    product_id: p.product_id || null,
    autoservice_stock_item_id: p.autoservice_stock_item_id || null,
    stock_max_qty: p.stock_max_qty ?? null,
    rossko_brand: p.rossko_brand || '',
    rossko_partnumber: p.rossko_partnumber || '',
    is_imported: Boolean(p.is_imported),
    is_manual_editable: Boolean(p.is_manual_editable),
  };
}

function vehicleSearchText(v) {
  return [v.make, v.model, v.year, v.plate, v.vin].filter(Boolean).join(' ').toLowerCase();
}

function SectionCard({ title, children, action }) {
  return (
    <section className="min-w-0 border-t border-line-soft pt-4">
      {title ? (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 text-xs font-semibold uppercase tracking-wide text-ink-muted">{title}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}


function AddEmployeeModal({ onClose, onCreated }) {
  const [name, setName] = useState('');
  const [workPercent, setWorkPercent] = useState('30');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Укажите имя');
      return;
    }
    const percent = Number(workPercent);
    if (Number.isNaN(percent) || percent < 0 || percent > 100) {
      setError('Укажите корректный процент');
      return;
    }
    setSaving(true);
    try {
      const row = await apiRequest('/autoservice/service-employees', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          salary_type: 'percent_work',
          salary_amount: 0,
          work_percent: percent,
        }),
      });
      onCreated(row);
      onClose();
    } catch (err) {
      setError(err?.message || 'Не удалось добавить сотрудника');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title="Добавить сотрудника" onClose={onClose} draggable>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sg-caption font-medium text-ink-muted">Имя</label>
          <input
            className={pillInputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={saving}
            required
            maxLength={120}
            autoFocus
          />
        </div>
        <div>
          <label className="block text-sg-caption font-medium text-ink-muted">% от работ</label>
          <NumericInput
            mode="numeric"
            className={pillInputClass}
            value={workPercent}
            onChange={(e) => setWorkPercent(e.target.value)}
            disabled={saving}
          />
        </div>
        {error ? <p className="text-sm text-danger-600">{error}</p> : null}
        <div className="flex justify-end gap-2 pt-2 max-md:flex-col">
          <button type="button" onClick={onClose} className={btnSecondaryClass} disabled={saving}>
            Отмена
          </button>
          <button type="submit" disabled={saving} className={btnPrimaryClass}>
            {saving ? 'Сохранение…' : 'Добавить'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AddContractorModal({ onClose, onCreated }) {
  const [name, setName] = useState('');
  const [salaryType, setSalaryType] = useState('percent_work');
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Укажите наименование');
      return;
    }
    const num = value.trim() === '' ? 0 : Number(value);
    if (Number.isNaN(num) || num < 0 || (salaryType === 'percent_work' && num > 100)) {
      setError(salaryType === 'percent_work' ? 'Укажите процент от 0 до 100' : 'Укажите корректную сумму');
      return;
    }
    setSaving(true);
    try {
      const row = await apiRequest('/autoservice/contractors', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          salary_type: salaryType,
          salary_amount: salaryType === 'fixed' ? num : 0,
          work_percent: salaryType === 'percent_work' ? num : 0,
        }),
      });
      onCreated(row);
      onClose();
    } catch (err) {
      setError(err?.message || 'Не удалось добавить подрядчика');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title="Добавить подрядчика" onClose={onClose} draggable>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sg-caption font-medium text-ink-muted">Наименование</label>
          <input
            className={pillInputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={saving}
            required
            maxLength={120}
            autoFocus
          />
        </div>
        <div>
          <label className="block text-sg-caption font-medium text-ink-muted">Тип оплаты</label>
          <select
            className={pillInputClass}
            value={salaryType}
            onChange={(e) => setSalaryType(e.target.value)}
            disabled={saving}
          >
            <option value="percent_work">Процент от работы (%)</option>
            <option value="fixed">Фиксированная сумма (₽)</option>
          </select>
        </div>
        <div>
          <label className="block text-sg-caption font-medium text-ink-muted">
            {salaryType === 'percent_work' ? '% от работы' : 'Сумма, ₽'}
          </label>
          <NumericInput
            mode="numeric"
            className={pillInputClass}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={saving}
          />
        </div>
        {error ? <p className="text-sm text-danger-600">{error}</p> : null}
        <div className="flex justify-end gap-2 pt-2 max-md:flex-col">
          <button type="button" onClick={onClose} className={btnSecondaryClass} disabled={saving}>
            Отмена
          </button>
          <button type="submit" disabled={saving} className={btnPrimaryClass}>
            {saving ? 'Сохранение…' : 'Добавить'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function shopPartRowKey(part, index) {
  if (part?.id) return `shop-part-${part.id}`;
  if (part?.pending_import && part.purchase_item_id != null) {
    return `shop-part-pending-${part.purchase_order_type}-${part.purchase_item_id}`;
  }
  if (part?.pending_cart_import && part.cart_item_id != null) {
    return `shop-part-cart-pending-${part.cart_item_type}-${part.cart_item_id}`;
  }
  return `shop-part-draft-${index}`;
}

function shopPartRemoveMessage(part) {
  if (part?.is_imported || part?.pending_import) {
    return 'Убрать позицию из заказ-наряда? Товар останется на складе автосервиса, резерв будет снят.';
  }
  return 'Удалить запчасть из заказ-наряда?';
}

function mapOrderToFormState(order) {
  return {
    clientId: order?.client_id ? String(order.client_id) : '',
    vehicleId: order?.vehicle_id ? String(order.vehicle_id) : '',
    scheduledAt: order?.scheduled_at
      ? toLocalInputValue(order.scheduled_at)
      : toLocalInputValue(new Date()),
    comment: order?.client_comment || '',
    staffComment: order?.staff_comment || '',
    workZoneId: order?.work_zone_id != null ? String(order.work_zone_id) : '',
    discountPercent: Number(order?.discount_percent) || 0,
    orderMarkup: order?.markup_percent != null ? String(order.markup_percent) : null,
    scheduledEndAt: order?.scheduled_end_at
      ? toLocalInputValue(order.scheduled_end_at)
      : '',
    inspectionScheduledAt: order?.inspection_scheduled_at
      ? toLocalInputValue(order.inspection_scheduled_at)
      : '',
    mileageKm: order?.mileage_km != null && order?.mileage_km !== ''
      ? String(order.mileage_km)
      : '',
    deliveries: (order?.deliveries || []).length
      ? order.deliveries.map((d) => ({
          id: d.id,
          title: d.title || '',
          price: String(d.price ?? '0'),
        }))
      : [],
    works: (order?.works || []).length
      ? order.works.map((w) => ({
          title: w.title || '',
          catalog_work_id: w.catalog_work_id ? String(w.catalog_work_id) : '',
          qty: w.qty || 1,
          unit_price: workUnitPriceFromApi(w.unit_price),
          executors: (w.executors || []).map((ex) => ({
            employee_id: String(ex.employee_id),
            percent: String(ex.percent ?? '0'),
          })),
          contractors: (w.contractors || []).map((c) => ({
            contractor_id: String(c.contractor_id),
            amount: String(c.amount ?? ''),
          })),
        }))
      : [],
    clientParts: (order?.client_parts || []).length
      ? order.client_parts.map((p) => ({
          title: p.title || '',
          qty: p.qty || 1,
          unit: p.unit || 'pcs',
        }))
      : [],
    shopParts: (order?.shop_parts || []).length
      ? order.shop_parts.map((p) => ({
          id: p.id,
          title: p.title || '',
          brand: p.brand || p.rossko_brand || '',
          partnumber: p.partnumber || p.rossko_partnumber || '',
          qty: (() => {
            const n = Number(p.qty ?? 1);
            if (Number.isNaN(n)) return 1;
            return (p.unit || 'pcs') === 'pcs' ? Math.round(n) : Number(n);
          })(),
          unit: p.unit || 'pcs',
          unit_price: priceInputValue(p.unit_price, '0'),
          markup_percent: String(p.markup_percent ?? 0),
          client_unit_price_override: priceInputValue(p.client_unit_price_override),
          source: p.source || 'manual',
          product_id: p.product_id || null,
          autoservice_stock_item_id: p.autoservice_stock_item_id || null,
          stock_max_qty: p.stock_max_qty ?? null,
          rossko_brand: p.rossko_brand || '',
          rossko_partnumber: p.rossko_partnumber || '',
          is_imported: Boolean(p.is_imported),
          is_in_cart: Boolean(p.is_in_cart),
          is_manual_editable: Boolean(p.is_manual_editable),
          return_kind: p.return_kind || null,
        }))
      : [],
  };
}

function emptyFormState() {
  return mapOrderToFormState(null);
}

export default function AutoserviceOrderFormPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { isReady, isAuthenticated, user } = useAuthReady();
  const permissionCodes = useSelector((state) => state.auth.permissionCodes);
  const canReviewOrders = canReviewRepairOrders(user, permissionCodes || []);
  const ownMode = Boolean(user?.is_employee) && !canReviewOrders;
  const storedClientMarkupPercent = useSelector(
    (state) => Number(state.clientMarkup.percent) || 0,
  );
  const clientMarkupEnabled = canUseClientMarkup(user);
  const clientMarkupPercent = clientMarkupEnabled ? storedClientMarkupPercent : 0;
  const canEditMarkupSettings = canEditClientMarkupSettings(user, permissionCodes || []);
  // null = общая наценка (clientMarkup), строка — своя наценка заказ-наряда
  const [orderMarkup, setOrderMarkup] = useState(null);
  // Эффективная наценка заказ-наряда: своя, если задана, иначе общая клиентская
  const effectiveMarkupPercent = orderMarkup != null && orderMarkup !== ''
    ? Number(orderMarkup)
    : clientMarkupPercent;
  const makeEmptyShopPart = useCallback(
    (overrides = {}) => emptyShopPart(overrides, effectiveMarkupPercent),
    [effectiveMarkupPercent]
  );

  const isCreate = location.pathname.endsWith('/new');
  const isEdit = !isCreate && Boolean(orderId);

  const [clients, setClients] = useState([]);
  const [clientSearchLoading, setClientSearchLoading] = useState(false);
  const [workCatalog, setWorkCatalog] = useState([]);
  const [serviceEmployees, setServiceEmployees] = useState([]);
  const [serviceContractors, setServiceContractors] = useState([]);
  const [workZones, setWorkZones] = useState([]);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState('');

  const [orderLoading, setOrderLoading] = useState(isEdit);
  const [orderError, setOrderError] = useState('');
  const [orderNumber, setOrderNumber] = useState(null);
  const [orderStatus, setOrderStatus] = useState(null);
  const isClosedOrder = isEdit && (orderStatus === 'completed' || orderStatus === 'cancelled');
  const [metaVatRate, setMetaVatRate] = useState(UPD_VAT_RATE);
  const [orderVatRateState, setOrderVatRateState] = useState(null);
  const [formInitialized, setFormInitialized] = useState(isCreate);

  const [clientId, setClientId] = useState('');
  const [discountPercent, setDiscountPercent] = useState(0);
  const [discountNotice, setDiscountNotice] = useState('');
  const [zoneConflict, setZoneConflict] = useState(null);
  const [vehicleId, setVehicleId] = useState('');
  const [pendingClientName, setPendingClientName] = useState('');
  const [pendingClientPhone, setPendingClientPhone] = useState('');
  const [pendingVehicleMake, setPendingVehicleMake] = useState('');
  const [pendingVehicleModel, setPendingVehicleModel] = useState('');
  const [inspectionBookingId, setInspectionBookingId] = useState(null);
  const [scheduledAt, setScheduledAt] = useState(() => toLocalInputValue(new Date()));
  const [comment, setComment] = useState('');
  const [staffComment, setStaffComment] = useState('');
  const [scheduledEndAt, setScheduledEndAt] = useState('');
  const [inspectionScheduledAt, setInspectionScheduledAt] = useState('');
  const [mileageKm, setMileageKm] = useState('');
  const [workZoneId, setWorkZoneId] = useState('');
  const [deliveries, setDeliveries] = useState([]);
  const [deliveryModalOpen, setDeliveryModalOpen] = useState(false);
  const [works, setWorks] = useState([]);
  const [clientParts, setClientParts] = useState([]);
  const [shopParts, setShopParts] = useState([]);
  const [pendingPurchaseGroups, setPendingPurchaseGroups] = useState([]);
  const [pendingCartItems, setPendingCartItems] = useState([]);
  const [shopPartAddMenuOpen, setShopPartAddMenuOpen] = useState(false);
  const [purchasePickerOpen, setPurchasePickerOpen] = useState(false);
  const [myPartsPickerOpen, setMyPartsPickerOpen] = useState(false);
  const [autoserviceStockPickerOpen, setAutoserviceStockPickerOpen] = useState(false);
  const [shopPartManualOpen, setShopPartManualOpen] = useState(false);
  const [shopPartManualDraft, setShopPartManualDraft] = useState(null);
  const [shopPartEditIndex, setShopPartEditIndex] = useState(null);
  const [shopPartEditSubmitting, setShopPartEditSubmitting] = useState(false);

  useEffect(() => {
    setShopPartManualDraft(null);
  }, [orderId, isCreate]);

  const [vehicles, setVehicles] = useState([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [vehiclesError, setVehiclesError] = useState('');

  const [addClientOpen, setAddClientOpen] = useState(false);
  const [addVehicleOpen, setAddVehicleOpen] = useState(false);
  const [clientChoiceOpen, setClientChoiceOpen] = useState(false);
  const [addEmployeeOpen, setAddEmployeeOpen] = useState(false);
  const [addEmployeeTarget, setAddEmployeeTarget] = useState(null);
  const [addContractorOpen, setAddContractorOpen] = useState(false);
  const [addContractorTarget, setAddContractorTarget] = useState(null);
  const [workExecutorEditIndex, setWorkExecutorEditIndex] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState('idle');
  const [detachingShopPartId, setDetachingShopPartId] = useState(null);
  const [shopPartRemoveConfirm, setShopPartRemoveConfirm] = useState(null);
  const [shopPartReturnForm, setShopPartReturnForm] = useState(null);
  const [returningShopPartId, setReturningShopPartId] = useState(null);
  const [successNotice, setSuccessNotice] = useState('');
  const [fieldDetailModal, setFieldDetailModal] = useState(null);
  const [lineDeleteConfirm, setLineDeleteConfirm] = useState(null);
  const plannerPrefillRef = useRef(location.state);
  const vehiclePrefillRef = useRef({
    make: location.state?.vehicleMake || '',
    model: location.state?.vehicleModel || '',
  });
  const createInitKeyRef = useRef(null);
  const createSlotRef = useRef(null);
  const clientChoiceShownRef = useRef(false);
  const autoSaveTimerRef = useRef(null);
  const autoSaveResumeTimerRef = useRef(null);
  const clientSearchRequestRef = useRef(0);
  const clientSearchQueryRef = useRef('');
  const skipAutoSaveRef = useRef(true);
  const lastSavedSnapshotRef = useRef('');
  const justAutoCreatedOrderIdRef = useRef(null);
  const persistInFlightRef = useRef(false);
  const mileageTouchedRef = useRef(false);

  const applyFormState = useCallback((state) => {
    setClientId(state.clientId);
    setVehicleId(state.vehicleId);
    setPendingClientName(state.pendingClientName || '');
    setPendingClientPhone(state.pendingClientPhone || '');
    setPendingVehicleMake(state.pendingVehicleMake || '');
    setPendingVehicleModel(state.pendingVehicleModel || '');
    setInspectionBookingId(state.inspectionBookingId || null);
    setScheduledAt(state.scheduledAt);
    setComment(state.comment);
    setStaffComment(state.staffComment);
    setWorkZoneId(state.workZoneId);
    setScheduledEndAt(state.scheduledEndAt);
    setInspectionScheduledAt(state.inspectionScheduledAt || '');
    setMileageKm(state.mileageKm || '');
    mileageTouchedRef.current = Boolean(state.mileageKm);
    setDeliveries(state.deliveries || []);
    if (state.discountPercent != null) {
      setDiscountPercent(Number(state.discountPercent) || 0);
    }
    setOrderMarkup(state.orderMarkup ?? null);
    setWorks((state.works || []).map((w) => ({
      ...w,
      unit_price: workUnitPriceFromApi(w.unit_price),
    })));
    setClientParts(state.clientParts);
    setShopParts(state.shopParts);
  }, []);

  const moveWorkLine = useCallback((index, direction) => {
    setWorks((prev) => swapArrayItems(prev, index, direction));
  }, []);
  const moveClientPartLine = useCallback((index, direction) => {
    setClientParts((prev) => swapArrayItems(prev, index, direction));
  }, []);
  const moveShopPartLine = useCallback((index, direction) => {
    setShopParts((prev) => swapArrayItems(prev, index, direction));
  }, []);

  const applyOrderMarkup = useCallback((percent) => {
    setOrderMarkup(String(percent));
    setShopParts((prev) => prev.map((part) => ({
      ...part,
      markup_percent: String(percent),
    })));
  }, []);

  const resetOrderMarkup = useCallback(() => {
    setOrderMarkup(null);
    setShopParts((prev) => prev.map((part) => ({
      ...part,
      markup_percent: String(clientMarkupPercent),
    })));
  }, [clientMarkupPercent]);

  // Drag-and-drop позиций внутри своей группы (десктоп); на тач-устройствах остаются стрелки
  const [lineDrag, setLineDrag] = useState(null);

  const moveLineTo = useCallback((group, from, to) => {
    const setter = group === 'works'
      ? setWorks
      : group === 'clientParts'
        ? setClientParts
        : setShopParts;
    setter((prev) => moveArrayItem(prev, from, to));
  }, []);

  const lineDragHandlers = useCallback((group, index) => ({
    onDragStart: () => setLineDrag({ group, index }),
    onDragEnd: () => setLineDrag(null),
  }), []);

  const lineDropProps = useCallback((group, index) => ({
    onDragOver: (e) => {
      if (lineDrag?.group === group) e.preventDefault();
    },
    onDrop: (e) => {
      e.preventDefault();
      if (lineDrag?.group === group) moveLineTo(group, lineDrag.index, index);
      setLineDrag(null);
    },
  }), [lineDrag, moveLineTo]);

  // Сквозная навигация стрелками в detail-модалке: работы → запчасти клиента → запчасти исполнителя
  const lineNavSequence = useMemo(() => ([
    ...works.map((_, index) => ({ type: 'work', index })),
    ...clientParts.map((_, index) => ({ type: 'clientPart', index })),
    ...shopParts.map((_, index) => ({ type: 'shopPart', index })),
  ]), [works, clientParts, shopParts]);

  const fieldDetailNavPos = useMemo(() => {
    if (!fieldDetailModal) return -1;
    const lookupType = fieldDetailModal.type === 'executors' ? 'work' : fieldDetailModal.type;
    return lineNavSequence.findIndex(
      (entry) => entry.type === lookupType && entry.index === fieldDetailModal.index,
    );
  }, [fieldDetailModal, lineNavSequence]);

  const navigateFieldDetail = useCallback((direction) => {
    setFieldDetailModal((prev) => {
      if (!prev) return prev;
      const lookupType = prev.type === 'executors' ? 'work' : prev.type;
      const pos = lineNavSequence.findIndex(
        (entry) => entry.type === lookupType && entry.index === prev.index,
      );
      const nextPos = pos + direction;
      if (pos < 0 || nextPos < 0 || nextPos >= lineNavSequence.length) return prev;
      return lineNavSequence[nextPos];
    });
  }, [lineNavSequence]);

  const fieldDetailNav = useMemo(() => {
    if (!fieldDetailModal || fieldDetailNavPos < 0) return null;
    return {
      position: fieldDetailNavPos + 1,
      total: lineNavSequence.length,
      canPrev: fieldDetailNavPos > 0,
      canNext: fieldDetailNavPos < lineNavSequence.length - 1,
      onPrev: () => navigateFieldDetail(-1),
      onNext: () => navigateFieldDetail(1),
    };
  }, [fieldDetailModal, fieldDetailNavPos, lineNavSequence.length, navigateFieldDetail]);

  const fieldDetailItem = useMemo(() => {
    if (!fieldDetailModal) return null;
    const { type, index } = fieldDetailModal;
    if (type === 'work' || type === 'executors') {
      const work = works[index];
      return work ? { type, data: { work } } : null;
    }
    if (type === 'clientPart') {
      const part = clientParts[index];
      return part ? { type, data: { part } } : null;
    }
    if (type === 'shopPart') {
      const part = shopParts[index];
      return part ? { type, data: { part } } : null;
    }
    return fieldDetailModal;
  }, [fieldDetailModal, works, clientParts, shopParts]);

  const captureFormSnapshot = useCallback(() => {
    const selectedClient = clientId
      ? clients.find((c) => String(c.id) === String(clientId))
      : null;
    const selectedVehicle = vehicleId
      ? vehicles.find((v) => String(v.id) === String(vehicleId))
      : null;
    const clientName = selectedClient?.name || pendingClientName || null;
    const vehicleName = selectedVehicle
      ? vehicleLabel(selectedVehicle)
      : [pendingVehicleMake, pendingVehicleModel].filter(Boolean).join(' ') || null;
    const worksTotal = works.reduce((sum, w) => sum + lineSum(w.qty, w.unit_price), 0);
    const shopPartsTotal = shopParts.reduce(
      (sum, p) => sum + shopLineSum(p.qty, p.unit_price, p.markup_percent, shopPartPricingOptions(p)),
      0,
    );
    const deliveriesTotal = deliveries.reduce((sum, d) => sum + (Number(d.price) || 0), 0);
    const lineItemsTotal = worksTotal + shopPartsTotal + deliveriesTotal;
    const draftTotal = Math.round(lineItemsTotal * (1 - discountPercent / 100) * 100) / 100;
    return {
      clientId,
      vehicleId,
      clientName,
      vehicleName,
      pendingClientName,
      pendingClientPhone,
      pendingVehicleMake,
      pendingVehicleModel,
      inspectionBookingId,
      scheduledAt,
      comment,
      staffComment,
      workZoneId,
      scheduledEndAt,
      inspectionScheduledAt,
      mileageKm,
      deliveries,
      discountPercent,
      orderMarkup,
      works,
      clientParts,
      shopParts,
      draftTotal,
    };
  }, [
    clientId,
    vehicleId,
    clients,
    vehicles,
    pendingClientName,
    pendingClientPhone,
    pendingVehicleMake,
    pendingVehicleModel,
    inspectionBookingId,
    scheduledAt,
    comment,
    staffComment,
    workZoneId,
    scheduledEndAt,
    inspectionScheduledAt,
    mileageKm,
    deliveries,
    discountPercent,
    orderMarkup,
    works,
    clientParts,
    shopParts,
  ]);

  const captureFormSnapshotRef = useRef(captureFormSnapshot);
  captureFormSnapshotRef.current = captureFormSnapshot;

  const pauseAutoSave = useCallback((snapshotOverride = null) => {
    skipAutoSaveRef.current = true;
    if (autoSaveResumeTimerRef.current) {
      clearTimeout(autoSaveResumeTimerRef.current);
    }
    autoSaveResumeTimerRef.current = setTimeout(() => {
      skipAutoSaveRef.current = false;
      lastSavedSnapshotRef.current = snapshotOverride ?? JSON.stringify(captureFormSnapshotRef.current());
      autoSaveResumeTimerRef.current = null;
    }, 150);
  }, []);

  const loadClients = useCallback(async (query = '') => {
    const q = String(query || '').trim();
    const suffix = q ? `?q=${encodeURIComponent(q)}` : '';
    const data = await apiRequest(`/autoservice/clients${suffix}`);
    setClients(Array.isArray(data) ? data : []);
  }, []);

  const handleClientSearchQuery = useCallback(async (query) => {
    const requestId = clientSearchRequestRef.current + 1;
    clientSearchRequestRef.current = requestId;
    const q = String(query || '').trim();
    const suffix = q ? `?q=${encodeURIComponent(q)}` : '';
    setClientSearchLoading(true);
    try {
      const data = await apiRequest(`/autoservice/clients${suffix}`);
      if (requestId === clientSearchRequestRef.current) {
        setClients(Array.isArray(data) ? data : []);
      }
    } catch {
      /* metaError handled elsewhere when needed */
    } finally {
      if (requestId === clientSearchRequestRef.current) {
        setClientSearchLoading(false);
      }
    }
  }, []);

  const handleClientSearchInput = useCallback((query) => {
    clientSearchQueryRef.current = String(query || '');
  }, []);

  const loadServiceEmployees = useCallback(async () => {
    const data = await apiRequest('/autoservice/repair-orders/service-employees-options');
    setServiceEmployees(Array.isArray(data) ? data : []);
  }, []);

  const loadServiceContractors = useCallback(async () => {
    const data = await apiRequest('/autoservice/repair-orders/contractors-options');
    setServiceContractors(Array.isArray(data) ? data : []);
  }, []);

  const loadMeta = useCallback(async () => {
    setMetaLoading(true);
    setMetaError('');
    try {
      const [worksData, employeesData, contractorsData, zonesData] = await Promise.all([
        apiRequest('/autoservice/works'),
        apiRequest('/autoservice/repair-orders/service-employees-options'),
        apiRequest('/autoservice/repair-orders/contractors-options'),
        apiRequest('/autoservice/repair-orders/work-zones-meta'),
      ]);
      await loadClients();
      setWorkCatalog(Array.isArray(worksData) ? worksData : []);
      setServiceEmployees(Array.isArray(employeesData) ? employeesData : []);
      setServiceContractors(Array.isArray(contractorsData) ? contractorsData : []);
      setWorkZones(Array.isArray(zonesData?.work_zones) ? zonesData.work_zones : []);
      setMetaVatRate(orderVatRate(zonesData));
    } catch (err) {
      setMetaError(err?.message || 'Не удалось загрузить справочники');
    } finally {
      setMetaLoading(false);
    }
  }, [loadClients]);

  const loadOrder = useCallback(async () => {
    if (!orderId) return;
    setOrderLoading(true);
    setOrderError('');
    try {
      const order = await apiRequest(`/autoservice/repair-orders/${orderId}`);
      setOrderNumber(order?.order_number ?? null);
      setOrderStatus(order?.status ?? null);
      setOrderVatRateState(order?.vat_rate != null ? Number(order.vat_rate) : null);
      applyFormState(mapOrderToFormState(order));
      pauseAutoSave();
      setFormInitialized(true);
    } catch (err) {
      setOrderError(err?.message || 'Не удалось загрузить заказ-наряд');
    } finally {
      setOrderLoading(false);
    }
  }, [orderId, applyFormState, pauseAutoSave]);

  useEffect(() => {
    if (!isReady || !isAuthenticated) return;
    loadMeta();
  }, [isReady, isAuthenticated, loadMeta]);

  useEffect(() => {
    if (!isReady || !isAuthenticated || !isEdit) return;
    if (String(justAutoCreatedOrderIdRef.current ?? '') === String(orderId ?? '')) {
      justAutoCreatedOrderIdRef.current = null;
      pauseAutoSave();
      return;
    }
    loadOrder();
  }, [isReady, isAuthenticated, isEdit, orderId, loadOrder, pauseAutoSave]);

  useEffect(() => {
    if (!isReady || !isAuthenticated || !isCreate) return;
    if (createInitKeyRef.current === location.key) return;
    createInitKeyRef.current = location.key;
    const prefill = location.state || {};
    createSlotRef.current = prefill.draftToken === undefined
      ? newRepairOrderDraftToken()
      : (prefill.draftToken || null);
    plannerPrefillRef.current = prefill;
    vehiclePrefillRef.current = {
      make: prefill.vehicleMake || '',
      model: prefill.vehicleModel || '',
    };
    setOrderNumber(null);
    setOrderStatus(null);
    setOrderVatRateState(null);
    setOrderError('');
    const initial = emptyFormState();
    if (prefill.scheduledAtLocal) {
      initial.scheduledAt = prefill.scheduledAtLocal;
    } else if (prefill.scheduledAt) {
      initial.scheduledAt = toLocalInputValue(prefill.scheduledAt);
    }
    if (prefill.workZoneId != null) {
      initial.workZoneId = String(prefill.workZoneId);
    }
    if (prefill.clientId != null) initial.clientId = String(prefill.clientId);
    if (prefill.vehicleId != null) initial.vehicleId = String(prefill.vehicleId);
    initial.pendingClientName = prefill.clientName || '';
    initial.pendingClientPhone = prefill.clientPhone || '';
    initial.pendingVehicleMake = prefill.vehicleMake || '';
    initial.pendingVehicleModel = prefill.vehicleModel || '';
    initial.inspectionBookingId = prefill.inspectionBookingId || null;
    if (initial.inspectionBookingId) {
      initial.inspectionScheduledAt = initial.scheduledAt;
      initial.scheduledAt = toLocalInputValue(new Date());
      initial.staffComment = prefill.staffComment || '';
    }
    const purchaseDraft = prefill.fromPurchaseImport ? readRepairOrderPurchaseDraft() : null;
    const cartDraft = prefill.fromCartImport ? readRepairOrderCartDraft() : null;
    if (purchaseDraft?.groups?.length) {
      setPendingPurchaseGroups(purchaseDraft.groups);
      initial.shopParts = purchaseDraft.groups.flatMap((group) => (
        mapPurchaseItemsToShopParts(group.items, effectiveMarkupPercent)
      ));
    } else if (cartDraft?.items?.length) {
      setPendingCartItems(cartDraft.items);
      initial.shopParts = mapCartItemsToShopParts(cartDraft.items, effectiveMarkupPercent);
    }
    const formDraft = readRepairOrderFormDraft('create', null, createSlotRef.current);
    if (!prefill.inspectionBookingId && formDraft?.form && repairOrderFormSnapshotHasContent(formDraft.form)) {
      const { shopParts: draftShopParts, ...restDraft } = formDraft.form;
      Object.assign(initial, restDraft);
      const hasImportShopParts = Boolean(purchaseDraft?.groups?.length)
        || Boolean(cartDraft?.items?.length);
      if (!hasImportShopParts && draftShopParts?.length) {
        initial.shopParts = draftShopParts;
      }
    }
    applyFormState(initial);
    pauseAutoSave();
    setFormInitialized(true);
  }, [isReady, isAuthenticated, isCreate, location, applyFormState, effectiveMarkupPercent, pauseAutoSave]);

  useEffect(() => {
    if (!formInitialized || (!isCreate && !isEdit)) return undefined;
    if (isCreate && createInitKeyRef.current !== location.key) return undefined;
    const mode = isEdit ? 'edit' : 'create';
    const draftOrderId = isEdit ? orderId : null;
    const persistDraft = () => {
      writeRepairOrderFormDraft(mode, draftOrderId, createSlotRef.current, captureFormSnapshot());
    };
    const timer = setTimeout(persistDraft, 400);
    window.addEventListener('pagehide', persistDraft);
    document.addEventListener('visibilitychange', persistDraft);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', persistDraft);
      document.removeEventListener('visibilitychange', persistDraft);
    };
  }, [formInitialized, isCreate, isEdit, orderId, location, captureFormSnapshot]);

  useEffect(() => {
    if (!isCreate || !formInitialized || metaLoading || clients.length === 0) return;
    const prefill = plannerPrefillRef.current;
    if (!prefill?.clientPhone) return;
    const digits = String(prefill.clientPhone).replace(/\D/g, '');
    if (!digits) return;
    const match = clients.find((client) => {
      const clientDigits = String(client.phone || '').replace(/\D/g, '');
      return clientDigits && clientDigits === digits;
    });
    if (match) {
      setClientId(String(match.id));
      const pct = Number(match.discount_percent) || 0;
      setDiscountPercent(pct);
      if (pct > 0) {
        setDiscountNotice(`Применена персональная скидка клиента ${pct}%`);
      }
    }
    plannerPrefillRef.current = null;
  }, [isCreate, formInitialized, metaLoading, clients]);

  useEffect(() => {
    if (!isCreate || !formInitialized || metaLoading) return;
    if (clientChoiceShownRef.current) return;
    if (inspectionBookingId && !clientId && pendingClientName.trim().length >= 2) {
      clientChoiceShownRef.current = true;
      setClientChoiceOpen(true);
    }
  }, [isCreate, formInitialized, metaLoading, inspectionBookingId, clientId, pendingClientName]);

  useEffect(() => {
    if (!clientId) {
      setVehicles([]);
      setVehiclesError('');
      if (formInitialized) {
        setVehicleId('');
      }
      return;
    }
    let cancelled = false;
    (async () => {
      setVehiclesLoading(true);
      setVehiclesError('');
      try {
        const data = await apiRequest(`/autoservice/garage/vehicles?client_id=${encodeURIComponent(clientId)}`);
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setVehicles(list);
        setVehicleId((prev) => {
          if (prev && list.some((v) => String(v.id) === String(prev))) return String(prev);
          const prefill = vehiclePrefillRef.current;
          const normalizedMake = prefill.make.trim().toLocaleLowerCase('ru-RU');
          const normalizedModel = prefill.model.trim().toLocaleLowerCase('ru-RU');
          const hasPrefill = Boolean(normalizedMake || normalizedModel);
          const match = list.find((vehicle) => (
            (!normalizedMake || vehicle.make?.trim().toLocaleLowerCase('ru-RU') === normalizedMake)
            && (!normalizedModel || vehicle.model?.trim().toLocaleLowerCase('ru-RU') === normalizedModel)
          ));
          vehiclePrefillRef.current = { make: '', model: '' };
          if (match) return String(match.id);
          return hasPrefill ? '' : list[0] ? String(list[0].id) : '';
        });
      } catch (err) {
        if (!cancelled) {
          setVehicles([]);
          setVehicleId('');
          setVehiclesError(err?.message || 'Не удалось загрузить автомобили');
        }
      } finally {
        if (!cancelled) setVehiclesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId, formInitialized]);

  const clientOptions = useMemo(
    () => [
      ...(pendingClientName || pendingClientPhone ? [{
        value: '',
        label: [pendingClientName, pendingClientPhone].filter(Boolean).join(' · '),
        hint: 'Новый клиент будет создан при сохранении',
        matchedVehicleId: null,
        searchText: `${pendingClientName} ${pendingClientPhone}`.toLowerCase(),
      }] : []),
      ...clients.map((c) => ({
        value: String(c.id),
        label: `${c.name} · ${c.phone}`,
        hint: c.matched_vehicle_label || null,
        matchedVehicleId: c.matched_vehicle_id || null,
        searchText: `${c.name} ${c.phone} ${c.matched_vehicle_label || ''}`.toLowerCase(),
      })),
    ],
    [clients, pendingClientName, pendingClientPhone],
  );

  const handleClientSelect = useCallback((nextClientId) => {
    const option = clientOptions.find((item) => item.value === String(nextClientId));
    clientSearchQueryRef.current = '';
    setClientId(String(nextClientId));
    if (nextClientId) {
      setPendingClientName('');
      setPendingClientPhone('');
    }
    const selected = clients.find((c) => String(c.id) === String(nextClientId));
    const pct = Number(selected?.discount_percent) || 0;
    setDiscountPercent(pct);
    if (pct > 0) {
      setDiscountNotice(`Применена персональная скидка клиента ${pct}%`);
    }
    if (option?.matchedVehicleId) {
      setVehicleId(String(option.matchedVehicleId));
    }
  }, [clientOptions, clients]);

  const vehicleOptions = useMemo(
    () => [
      ...(pendingVehicleMake || pendingVehicleModel ? [{
        value: '',
        label: [pendingVehicleMake, pendingVehicleModel].filter(Boolean).join(' '),
        hint: 'Новый автомобиль будет создан при сохранении',
        searchText: `${pendingVehicleMake} ${pendingVehicleModel}`.toLowerCase(),
      }] : []),
      ...vehicles.map((v) => ({
        value: String(v.id),
        label: vehicleLabel(v),
        searchText: vehicleSearchText(v),
      })),
    ],
    [vehicles, pendingVehicleMake, pendingVehicleModel],
  );

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => String(v.id) === String(vehicleId)) || null,
    [vehicles, vehicleId],
  );

  const handleVehicleSelect = useCallback((nextVehicleId) => {
    const nextId = String(nextVehicleId);
    setVehicleId(nextId);
    if (nextId) {
      setPendingVehicleMake('');
      setPendingVehicleModel('');
    }
    const vehicle = vehicles.find((v) => String(v.id) === nextId);
    if (vehicle?.mileage_km != null && vehicle?.mileage_km !== '') {
      setMileageKm(String(vehicle.mileage_km));
      mileageTouchedRef.current = false;
      return;
    }
    if (String(vehicleId) !== nextId) {
      setMileageKm('');
      mileageTouchedRef.current = false;
    }
  }, [vehicleId, vehicles]);

  useEffect(() => {
    if (!formInitialized || !vehicleId || mileageTouchedRef.current) return;
    const vehicle = vehicles.find((v) => String(v.id) === String(vehicleId));
    if (!vehicle || vehicle.mileage_km == null || vehicle.mileage_km === '') return;
    setMileageKm(String(vehicle.mileage_km));
  }, [formInitialized, vehicleId, vehicles]);

  const worksTotal = useMemo(
    () => works.reduce((sum, w) => sum + lineSum(w.qty, w.unit_price), 0),
    [works],
  );

  const shopPartsTotal = useMemo(
    () => shopParts.reduce(
      (sum, p) => sum + shopLineSum(p.qty, p.unit_price, p.markup_percent, shopPartPricingOptions(p)),
      0,
    ),
    [shopParts],
  );

  const deliveriesTotal = useMemo(
    () => deliveries.reduce((sum, d) => sum + (Number(d.price) || 0), 0),
    [deliveries],
  );

  const lineItemsTotal = worksTotal + shopPartsTotal + deliveriesTotal;
  const grandTotal = Math.round(lineItemsTotal * (1 - discountPercent / 100) * 100) / 100;
  const discountAmount = Math.round(lineItemsTotal * (discountPercent / 100) * 100) / 100;
  const vatRate = orderVatRateState ?? metaVatRate;
  const grandVat = splitVatInclusive(grandTotal, vatRate).vat;

  const handleClientCreated = async (row) => {
    await loadClients();
    if (row?.id) setClientId(String(row.id));
  };

  const handleVehicleCreated = (row) => {
    if (!row?.id) return;
    setVehicles((prev) => {
      const exists = prev.some((v) => v.id === row.id);
      return exists ? prev : [row, ...prev];
    });
    setVehicleId(String(row.id));
  };

  const updateWork = (index, patch) => {
    setWorks((prev) => prev.map((w, i) => (i === index ? { ...w, ...patch } : w)));
  };

  const createCatalogWork = async (name, workIndex) => {
    try {
      const row = await apiRequest('/autoservice/works', {
        method: 'POST',
        body: JSON.stringify({ name, default_unit_price: 0 }),
      });
      setWorkCatalog((prev) => [...prev, row]);
      updateWork(workIndex, {
        title: row.name,
        catalog_work_id: String(row.id),
      });
    } catch (err) {
      setError(err?.message || 'Не удалось добавить работу');
    }
  };

  const toggleWorkExecutor = (workIndex, employeeId) => {
    setWorks((prev) => prev.map((w, i) => {
      if (i !== workIndex) return w;
      const executors = w.executors || [];
      const existingIndex = executors.findIndex(
        (ex) => String(ex.employee_id) === String(employeeId),
      );
      if (existingIndex >= 0) {
        return { ...w, executors: executors.filter((_, j) => j !== existingIndex) };
      }
      const emp = serviceEmployees.find((e) => String(e.id) === String(employeeId));
      const percent = emp ? String(emp.work_percent ?? 0) : '';
      return { ...w, executors: [...executors, emptyExecutor(employeeId, percent)] };
    }));
  };

  const updateWorkExecutorPercent = (workIndex, employeeId, percent) => {
    setWorks((prev) => prev.map((w, i) => (
      i === workIndex
        ? {
            ...w,
            executors: (w.executors || []).map((ex) => (
              String(ex.employee_id) === String(employeeId) ? { ...ex, percent } : ex
            )),
          }
        : w
    )));
  };

  const toggleWorkContractor = (workIndex, contractorId) => {
    setWorks((prev) => prev.map((w, i) => {
      if (i !== workIndex) return w;
      const assigned = w.contractors || [];
      const exists = assigned.some((c) => String(c.contractor_id) === String(contractorId));
      if (exists) {
        return { ...w, contractors: assigned.filter((c) => String(c.contractor_id) !== String(contractorId)) };
      }
      return { ...w, contractors: [...assigned, emptyContractorAssignment(String(contractorId))] };
    }));
  };

  const updateWorkContractorAmount = (workIndex, contractorId, amount) => {
    setWorks((prev) => prev.map((w, i) => (
      i === workIndex
        ? {
            ...w,
            contractors: (w.contractors || []).map((c) => (
              String(c.contractor_id) === String(contractorId) ? { ...c, amount } : c
            )),
          }
        : w
    )));
  };

  const handleEmployeeCreated = async (row) => {    await loadServiceEmployees();
    if (!row?.id || !addEmployeeTarget) return;
    const { workIndex, execIndex } = addEmployeeTarget;
    setWorks((prev) => prev.map((w, i) => {
      if (i !== workIndex) return w;
      const executors = [...(w.executors || [])];
      const entry = {
        employee_id: String(row.id),
        percent: String(row.work_percent ?? 0),
      };
      if (execIndex < executors.length) {
        executors[execIndex] = { ...executors[execIndex], ...entry };
      } else {
        executors.push(entry);
      }
      return { ...w, executors };
    }));
    setAddEmployeeTarget(null);
  };

  const openAddEmployeeModal = (workIndex, execIndex) => {
    setAddEmployeeTarget({ workIndex, execIndex });
    setAddEmployeeOpen(true);
  };

  const handleContractorCreated = async (row) => {
    await loadServiceContractors();
    if (!row?.id || addContractorTarget == null) return;
    const { workIndex } = addContractorTarget;
    setWorks((prev) => prev.map((w, i) => {
      if (i !== workIndex) return w;
      const assigned = w.contractors || [];
      if (assigned.some((c) => String(c.contractor_id) === String(row.id))) return w;
      return { ...w, contractors: [...assigned, emptyContractorAssignment(String(row.id))] };
    }));
    setAddContractorTarget(null);
  };

  const openAddContractorModal = (workIndex) => {
    setAddContractorTarget({ workIndex });
    setAddContractorOpen(true);
  };

  const updatePart = (index, patch) => {
    setClientParts((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const updateShopPart = (index, patch) => {
    setShopParts((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const removeShopPartLocally = useCallback((index, part) => {
    setShopParts((prev) => prev.filter((_, i) => i !== index));
    if (part?.pending_import) {
      setPendingPurchaseGroups((prev) => {
        const next = removeItemFromPurchaseDraftGroups(prev, part);
        if (isCreate) {
          persistPurchaseDraftGroups(next);
        }
        return next;
      });
    }
    if (part?.pending_cart_import) {
      setPendingCartItems((prev) => {
        const next = prev.filter(
          (item) => !(item.id === part.cart_item_id && item.itemType === part.cart_item_type),
        );
        if (isCreate) {
          if (next.length) {
            saveRepairOrderCartDraft({ items: next });
          } else {
            clearRepairOrderCartDraft();
          }
        }
        return next;
      });
    }
  }, [isCreate]);

  const requestRemoveShopPart = useCallback((index) => {
    const part = shopParts[index];
    if (!part) return;
    setShopPartRemoveConfirm({ index, part });
  }, [shopParts]);

  const confirmRemoveShopPart = useCallback(async () => {
    const pending = shopPartRemoveConfirm;
    if (!pending) return;

    const { index, part } = pending;
    const isImportedSaved = Boolean(part.is_imported && part.id && !part.pending_import);

    if (isImportedSaved) {
      if (!isEdit || !orderId) {
        setShopPartRemoveConfirm(null);
        return;
      }

      const previousShopParts = shopParts;
      removeShopPartLocally(index, part);
      setShopPartRemoveConfirm(null);
      setDetachingShopPartId(part.id);
      setError('');
      try {
        const order = await apiRequest(
          `/autoservice/repair-orders/${orderId}/shop-parts/${part.id}/imported`,
          { method: 'DELETE' },
        );
        applyFormState(mapOrderToFormState(order));
      } catch (err) {
        setShopParts(previousShopParts);
        setError(err?.message || 'Не удалось убрать позицию из заказ-наряда');
      } finally {
        setDetachingShopPartId(null);
      }
      return;
    }

    removeShopPartLocally(index, part);
    setShopPartRemoveConfirm(null);
  }, [
    shopPartRemoveConfirm,
    shopParts,
    isEdit,
    orderId,
    removeShopPartLocally,
    applyFormState,
  ]);

  const openShopPartReturnForm = useCallback(() => {
    const pending = shopPartRemoveConfirm;
    const part = pending?.part;
    if (!pending || !part?.id || part.pending_import || part.pending_cart_import) return;
    setShopPartReturnForm({
      index: pending.index,
      part,
      qty: String(Math.max(1, Math.floor(Number(part.qty) || 1))),
      reason: 'other',
      comment: '',
    });
  }, [shopPartRemoveConfirm]);

  const returnShopPartInFlightRef = useRef(false);
  const confirmReturnShopPart = useCallback(async () => {
    const form = shopPartReturnForm;
    if (!form?.part?.id || !orderId || returnShopPartInFlightRef.current) return;
    const partQty = Number(form.part.qty) || 0;
    const qty = Math.max(
      1,
      Math.min(Math.round(Number(form.qty) || 1), Math.max(1, Math.ceil(partQty))),
    );
    returnShopPartInFlightRef.current = true;
    setReturningShopPartId(form.part.id);
    setError('');
    try {
      const order = await apiRequest(
        `/autoservice/repair-orders/${orderId}/shop-parts/${form.part.id}/return`,
        {
          method: 'POST',
          body: JSON.stringify({
            quantity: qty,
            reason: form.reason || 'other',
            comment: form.comment.trim() || null,
          }),
        },
      );
      applyFormState(mapOrderToFormState(order));
      setShopPartReturnForm(null);
      setShopPartRemoveConfirm(null);
      setSuccessNotice(
        form.part.return_kind === 'rossko'
          ? 'Возврат поставщику оформлен'
          : 'Возврат позиции оформлен',
      );
    } catch (err) {
      // Возврат мог быть применён на сервере, несмотря на ошибку ответа
      // (таймаут, повторный запрос, сбой после фиксации) — перечитываем заказ,
      // чтобы форма не расходилась с фактическим состоянием.
      try {
        const fresh = await apiRequest(`/autoservice/repair-orders/${orderId}`);
        applyFormState(mapOrderToFormState(fresh));
        setShopPartReturnForm(null);
        setShopPartRemoveConfirm(null);
        const stillThere = (fresh?.shop_parts || []).some((p) => p.id === form.part.id);
        if (stillThere) {
          setError(err?.message || 'Не удалось оформить возврат');
        } else {
          setSuccessNotice(
            form.part.return_kind === 'rossko'
              ? 'Возврат поставщику оформлен'
              : 'Возврат позиции оформлен',
          );
        }
      } catch {
        setError(err?.message || 'Не удалось оформить возврат');
      }
    } finally {
      returnShopPartInFlightRef.current = false;
      setReturningShopPartId(null);
    }
  }, [shopPartReturnForm, orderId, applyFormState]);

  const handleManualShopPartAdd = (values) => {
    const isRossko = values.source === 'rossko';
    setShopParts((prev) => [...prev, makeEmptyShopPart({
      title: values.name,
      brand: values.brand || '',
      partnumber: values.article || '',
      qty: values.quantity,
      unit: values.unit || 'pcs',
      unit_price: priceInputValue(values.unit_price, '0'),
      source: isRossko ? 'rossko' : 'manual',
      rossko_brand: isRossko ? (values.brand || '') : '',
      rossko_partnumber: isRossko ? (values.article || '') : '',
      is_manual_editable: true,
    })]);
    setShopPartManualDraft(null);
    setShopPartManualOpen(false);
  };

  const handleManualShopPartEdit = async (values) => {
    if (shopPartEditIndex == null) return;
    const part = shopParts[shopPartEditIndex];
    const shouldSyncWarehouse = Boolean(
      isEdit && orderId && part?.id && part?.source === 'autoservice_stock',
    );
    if (shouldSyncWarehouse) {
      setShopPartEditSubmitting(true);
      setError('');
      try {
        const updated = await apiRequest(
          `/autoservice/repair-orders/${orderId}/shop-parts/${part.id}/manual`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              brand: values.brand?.trim() || '',
              article: values.article?.trim() || '',
              name: values.name?.trim(),
              quantity: values.quantity,
              unit: values.unit || 'pcs',
              unit_price: Number(values.unit_price),
            }),
          },
        );
        setShopParts((prev) => prev.map((p, i) => (
          i === shopPartEditIndex
            ? mapShopPartFromApiView(updated, effectiveMarkupPercent)
            : p
        )));
        setShopPartEditIndex(null);
      } catch (err) {
        setError(err?.message || 'Не удалось сохранить запчасть');
        throw err;
      } finally {
        setShopPartEditSubmitting(false);
      }
      return;
    }
    setShopParts((prev) => prev.map((p, i) => (
      i === shopPartEditIndex ? applyManualShopPartFormValues(p, values) : p
    )));
    setShopPartEditIndex(null);
  };

  const handleMyPartsStockSelect = (item, quantity) => {
    setShopParts((prev) => {
      const stockKey = `warehouse:${item.id}`;
      const usedQty = prev
        .filter((p) => warehouseStockKey(p) === stockKey)
        .reduce((sum, p) => sum + (Number(p.qty) || 0), 0);
      const available = Math.max(0, (Number(item.available_qty) || 0) - usedQty);
      const qty = Math.min(quantity, available);
      if (qty < 1) return prev;
      return [...prev, makeEmptyShopPart({
        title: item.title || item.name || item.article || 'Запчасть',
        brand: item.brand || '',
        partnumber: item.article || item.internal_code || '',
        qty,
        unit: 'pcs',
        unit_price: priceInputValue(item.price, '0'),
        source: 'warehouse',
        product_id: item.id,
        stock_max_qty: available,
      })];
    });
  };

  const handleAutoserviceStockSelect = (item, quantity) => {
    setShopParts((prev) => {
      const stockKey = `autoservice:${item.id}`;
      const usedQty = prev
        .filter((p) => warehouseStockKey(p) === stockKey)
        .reduce((sum, p) => sum + (Number(p.qty) || 0), 0);
      const available = Math.max(0, (Number(item.available_qty) || 0) - usedQty);
      const unit = item.unit === 'l' || item.unit === 'kg' ? item.unit : 'pcs';
      const qty = Math.min(quantity, available);
      if (unit === 'pcs' ? qty < 1 : qty < 0.001) return prev;
      return [...prev, makeEmptyShopPart({
        title: item.name || item.article || 'Запчасть',
        brand: item.brand || '',
        partnumber: item.article || '',
        qty,
        unit,
        unit_price: priceInputValue(item.unit_price, '0'),
        source: 'autoservice_stock',
        autoservice_stock_item_id: item.id,
        stock_max_qty: available,
      })];
    });
  };

  const handlePurchaseGroupsConfirm = async (groups) => {
    if (!groups?.length) return;
    if (isEdit && orderId) {
      setError('');
      try {
        const updated = await importPurchaseGroupsToRepairOrder(
          apiRequest,
          orderId,
          groups,
          effectiveMarkupPercent,
        );
        applyFormState(mapOrderToFormState(updated));
        saveLinkedRepairOrder(updated);
        pauseAutoSave();
      } catch (err) {
        setError(err?.message || 'Не удалось импортировать позиции из заказов');
      }
      return;
    }
    setPendingPurchaseGroups((prev) => {
      const merged = [...prev];
      groups.forEach((group) => {
        const existing = merged.find((entry) => entry.orderType === group.orderType);
        if (existing) {
          group.itemIds.forEach((itemId, index) => {
            if (!existing.itemIds.includes(itemId)) {
              existing.itemIds.push(itemId);
              existing.items.push(group.items[index]);
            }
          });
        } else {
          merged.push({
            orderType: group.orderType,
            itemIds: [...group.itemIds],
            items: [...group.items],
          });
        }
      });
      return merged;
    });
    const previewParts = groups.flatMap((group) => (
      mapPurchaseItemsToShopParts(group.items, effectiveMarkupPercent)
    ));
    setShopParts((prev) => [...prev, ...previewParts]);
  };

  const goBack = useHistoryBack('/autoservice/orders');

  const buildPayload = ({ forAutoSave = false } = {}) => {
    const worksSource = forAutoSave ? works.filter((w) => !isEmptyWorkRow(w)) : works;
    const clientPartsSource = forAutoSave
      ? clientParts.filter((p) => !isEmptyClientPartRow(p))
      : clientParts;
    const shopPartsSource = ownMode
      ? []
      : (forAutoSave
        ? shopParts.filter((p) => !isEmptyShopPartRow(p))
        : shopParts);

    return {
      client_id: clientId ? Number(clientId) : null,
      vehicle_id: vehicleId ? Number(vehicleId) : null,
      client_name: clientId ? null : pendingClientName.trim() || null,
      client_phone: clientId ? null : pendingClientPhone.trim() || null,
      vehicle_make: vehicleId ? null : pendingVehicleMake.trim() || null,
      vehicle_model: vehicleId ? null : pendingVehicleModel.trim() || null,
      inspection_booking_id: inspectionBookingId,
      scheduled_at: fromLocalInputValue(scheduledAt),
      scheduled_end_at: scheduledEndAt ? fromLocalInputValue(scheduledEndAt) : null,
      inspection_scheduled_at: inspectionScheduledAt ? fromLocalInputValue(inspectionScheduledAt) : null,
      mileage_km: mileageKm === '' || mileageKm == null ? null : Number(mileageKm),
      deliveries: deliveries.map((d) => ({
        title: d.title.trim(),
        price: d.price === '' || d.price == null ? 0 : Number(d.price),
      })),
      client_comment: comment.trim() || null,
      staff_comment: staffComment.trim() || null,
      work_zone_id: workZoneId ? Number(workZoneId) : null,
      discount_percent: discountPercent > 0 ? discountPercent : null,
      markup_percent: orderMarkup != null && orderMarkup !== ''
        ? Number(orderMarkup)
        : null,
      assignee_user_ids: [],
      works: worksSource.map((w) => ({
        title: w.title.trim(),
        catalog_work_id: w.catalog_work_id ? Number(w.catalog_work_id) : null,
        qty: Number(w.qty),
        unit_price: workUnitPriceToPayload(w.unit_price),
        executors: (w.executors || [])
          .filter((ex) => ex.employee_id)
          .map((ex) => ({
            employee_id: Number(ex.employee_id),
            percent: Number(ex.percent) || 0,
          })),
        contractors: (w.contractors || [])
          .filter((c) => c.contractor_id)
          .map((c) => ({
            contractor_id: Number(c.contractor_id),
            amount: Number(c.amount) || 0,
          })),
      })),
      client_parts: clientPartsSource.map((p) => ({
        title: p.title.trim(),
        qty: Number(p.qty),
        unit: p.unit || 'pcs',
      })),
      shop_parts: shopPartsSource
        .filter((p) => !p.pending_import && !p.pending_cart_import)
        .map((p) => ({
          ...(p.id ? { id: p.id } : {}),
          title: p.title.trim(),
          brand: (p.brand || p.rossko_brand || '').trim() || null,
          partnumber: (p.partnumber || p.rossko_partnumber || '').trim() || null,
          qty: Number(p.qty),
          unit: p.unit || 'pcs',
          unit_price: Number(p.unit_price),
          markup_percent: Number(p.markup_percent),
          client_unit_price_override: p.client_unit_price_override === ''
            || p.client_unit_price_override == null
            ? null
            : Number(p.client_unit_price_override),
          source: p.source || 'manual',
          product_id: p.source === 'warehouse' ? p.product_id : null,
          autoservice_stock_item_id: p.source === 'autoservice_stock'
            ? p.autoservice_stock_item_id
            : null,
          rossko_brand: p.source === 'rossko' ? (p.rossko_brand || p.brand || null) : null,
          rossko_partnumber: p.source === 'rossko' ? (p.rossko_partnumber || p.partnumber || null) : null,
        })),
    };
  };

  const validateLineItems = ({ allowEmptyRows = false } = {}) => {
    for (const w of works) {
      if (allowEmptyRows && isEmptyWorkRow(w)) continue;
      if (!String(w.title || '').trim()) return 'У каждой работы должно быть название';
      if (!Number.isInteger(Number(w.qty)) || Number(w.qty) < 1) {
        return 'Количество работы должно быть целым числом ≥ 1';
      }
      if (Number.isNaN(Number(w.unit_price)) || Number(w.unit_price) < 0) {
        return 'Цена работы должна быть ≥ 0';
      }
    }
    for (const p of clientParts) {
      if (allowEmptyRows && isEmptyClientPartRow(p)) continue;
      if (!String(p.title || '').trim()) return 'У каждой запчасти клиента должно быть название';
      if (!Number.isInteger(Number(p.qty)) || Number(p.qty) < 1) {
        return 'Количество запчасти должно быть целым числом ≥ 1';
      }
    }
    for (const p of ownMode ? [] : shopParts) {
      if (allowEmptyRows && isEmptyShopPartRow(p)) continue;
      if (
        p.client_unit_price_override !== ''
        && p.client_unit_price_override != null
        && (Number.isNaN(Number(p.client_unit_price_override))
          || Number(p.client_unit_price_override) < 0)
      ) {
        return 'Итоговая цена запчастей исполнителя должна быть ≥ 0';
      }
      if (p.pending_import || p.pending_cart_import) continue;
      if (!String(p.title || '').trim()) {
        return 'У каждой запчасти исполнителя должно быть наименование';
      }
      if (!isValidShopPartQty(p.qty, p.unit || 'pcs')) {
        return p.unit === 'pcs'
          ? 'Количество запчастей исполнителя должно быть целым числом ≥ 1'
          : 'Количество запчастей исполнителя должно быть ≥ 0,001';
      }
      if (
        isWarehouseLinkedShopPart(p)
        && p.stock_max_qty != null
        && Number(p.qty) > Number(p.stock_max_qty)
      ) {
        return `Количество «${shopPartDisplayName(p)}» не может превышать ${p.stock_max_qty} ${formatShopPartUnit(p.unit || 'pcs')}`;
      }
      if (Number.isNaN(Number(p.unit_price)) || Number(p.unit_price) < 0) {
        return 'Цена запчастей исполнителя должна быть ≥ 0';
      }
      if (Number.isNaN(Number(p.markup_percent)) || Number(p.markup_percent) < 0) {
        return 'Наценка должна быть ≥ 0';
      }
    }
    return '';
  };

  const validateCommonFields = () => {
    const hasClient = Boolean(clientId || pendingClientName.trim().length >= 2);
    if (!hasClient || (!ownMode && !scheduledAt)) {
      return ownMode
        ? 'Выберите или заполните клиента'
        : 'Выберите или заполните клиента и дату записи';
    }
    if (!clientId) {
      const phoneError = validatePhoneOptional(pendingClientPhone);
      if (phoneError) return phoneError;
    }
    const iso = fromLocalInputValue(scheduledAt);
    if (!ownMode && !iso) return 'Некорректная дата записи';
    const endIso = scheduledEndAt ? fromLocalInputValue(scheduledEndAt) : null;
    if (endIso && iso && new Date(endIso) <= new Date(iso)) {
      return 'Дата конца должна быть позже даты начала';
    }
    if (mileageKm !== '' && mileageKm != null) {
      const mileage = Number(mileageKm);
      if (!Number.isInteger(mileage) || mileage < 0) {
        return 'Пробег должен быть целым числом ≥ 0';
      }
      if (mileage > 9999999) {
        return 'Пробег слишком большой';
      }
    }
    return '';
  };

  const canAttemptAutoSave = () => (
    Boolean(
      (clientId || pendingClientName.trim().length >= 2)
      && (ownMode || scheduledAt),
    )
  );

  const validateForAutoSave = () => {
    if (!canAttemptAutoSave()) return null;
    const commonError = validateCommonFields();
    if (commonError) return commonError;
    return validateLineItems({ allowEmptyRows: true }) || null;
  };

  const getPendingImports = () => {
    const groupsToImport = isCreate
      ? pendingPurchaseGroups
        .map((group) => {
          const itemIds = group.itemIds.filter((itemId) => shopParts.some(
            (part) => part.pending_import
              && part.purchase_item_id === itemId
              && part.purchase_order_type === group.orderType,
          ));
          const items = group.items.filter((item) => itemIds.includes(item.id));
          return { ...group, itemIds, items };
        })
        .filter((group) => group.itemIds.length > 0)
      : [];
    const cartItemsToImport = isCreate
      ? pendingCartItems.filter((item) => shopParts.some(
        (part) => part.pending_cart_import
          && part.cart_item_id === item.id
          && part.cart_item_type === item.itemType,
      ))
      : [];
    return { groupsToImport, cartItemsToImport };
  };

  const persistRepairOrder = async ({ afterCreate = 'edit' } = {}) => {
    if (persistInFlightRef.current || isClosedOrder) return null;
    const validationError = validateForAutoSave();
    if (validationError) return validationError;
    if (!canAttemptAutoSave()) return null;

    persistInFlightRef.current = true;
    const snapshotAtSaveStart = JSON.stringify(captureFormSnapshot());
    const targetOrderId = isEdit ? orderId : justAutoCreatedOrderIdRef.current;

    try {
      const body = buildPayload({ forAutoSave: true });

      if (targetOrderId) {
        const updated = await apiRequest(`/autoservice/repair-orders/${targetOrderId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        setShopParts((prev) => mergeShopPartIdsFromServer(prev, updated));
        const snapshotNow = JSON.stringify(captureFormSnapshot());
        if (snapshotAtSaveStart === snapshotNow) {
          pauseAutoSave(snapshotNow);
        } else {
          lastSavedSnapshotRef.current = snapshotNow;
        }
        return null;
      }

      skipAutoSaveRef.current = true;
      const { groupsToImport, cartItemsToImport } = getPendingImports();
      const created = await apiRequest('/autoservice/repair-orders', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      justAutoCreatedOrderIdRef.current = created?.id ?? null;
      let saved = created;
      if (created?.id && (groupsToImport.length || cartItemsToImport.length)) {
        saveLinkedRepairOrder(created);
        try {
          if (groupsToImport.length) {
            const itemPriceOverrides = Object.fromEntries(
              shopParts
                .filter((part) => (
                  part.pending_import
                  && part.purchase_item_id
                  && part.client_unit_price_override !== ''
                  && part.client_unit_price_override != null
                ))
                .map((part) => [
                  part.purchase_item_id,
                  Number(part.client_unit_price_override),
                ]),
            );
            const updated = await importPurchaseGroupsToRepairOrder(
              apiRequest,
              created.id,
              groupsToImport,
              effectiveMarkupPercent,
              itemPriceOverrides,
            );
            saved = updated || created;
          }
          if (cartItemsToImport.length) {
            const updated = await importCartItemsToRepairOrder(
              apiRequest,
              created.id,
              cartItemsToImport.map((item) => ({
                id: item.id,
                type: item.itemType,
              })),
              effectiveMarkupPercent,
            );
            saved = updated || saved;
          }
          saveLinkedRepairOrder(saved);
        } catch (importErr) {
          clearRepairOrderPurchaseDraft();
          clearRepairOrderCartDraft();
          if (afterCreate === 'edit') {
            justAutoCreatedOrderIdRef.current = created.id;
            navigate(`/autoservice/orders/${created.id}/edit`, { replace: true, state: location.state });
          }
          return importErr?.message || 'Заказ-наряд создан, но импорт позиций не удался';
        }
        clearRepairOrderPurchaseDraft();
        clearRepairOrderCartDraft();
      }

      clearRepairOrderFormDraft('create', null, createSlotRef.current);
      if (afterCreate === 'edit') {
        setOrderNumber(saved?.order_number ?? null);
        applyFormState(mapOrderToFormState(saved));
        justAutoCreatedOrderIdRef.current = saved?.id ?? null;
        pauseAutoSave();
        navigate(`/autoservice/orders/${saved.id}/edit`, { replace: true, state: location.state });
      }
      return null;
    } catch (err) {
      return err?.message || 'Не удалось сохранить';
    } finally {
      persistInFlightRef.current = false;
    }
  };

  useEffect(() => {
    if (!formInitialized || !isEdit || isClosedOrder || skipAutoSaveRef.current) return undefined;

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = setTimeout(async () => {
      if (skipAutoSaveRef.current || persistInFlightRef.current) return;

      const snapshot = JSON.stringify(captureFormSnapshot());
      if (snapshot === lastSavedSnapshotRef.current) return;

      const validationError = validateForAutoSave();
      if (!canAttemptAutoSave()) return;
      if (validationError) {
        setAutoSaveStatus('error');
        setError(validationError);
        return;
      }

      setAutoSaveStatus('saving');
      setError('');
      const err = await persistRepairOrder();
      if (err) {
        setAutoSaveStatus('error');
        setError(err);
        return;
      }
      lastSavedSnapshotRef.current = snapshot;
      setAutoSaveStatus('saved');
      window.setTimeout(() => {
        setAutoSaveStatus((status) => (status === 'saved' ? 'idle' : status));
      }, 2000);
    }, AUTO_SAVE_DELAY_MS);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    formInitialized,
    captureFormSnapshot,
    clientId,
    vehicleId,
    scheduledAt,
    comment,
    staffComment,
    workZoneId,
    scheduledEndAt,
    inspectionScheduledAt,
    mileageKm,
    works,
    clientParts,
    shopParts,
    isCreate,
    isEdit,
    isClosedOrder,
    orderId,
  ]);

  const handleClose = async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    if (isCreate) {
      writeRepairOrderFormDraft('create', null, createSlotRef.current, captureFormSnapshot());
      goBack();
      return;
    }

    if (canAttemptAutoSave()) {
      const validationError = validateForAutoSave();
      if (validationError) {
        setError(validationError);
        return;
      }

      const snapshot = JSON.stringify(captureFormSnapshot());
      if (snapshot !== lastSavedSnapshotRef.current) {
        setSaving(true);
        setAutoSaveStatus('saving');
        const err = await persistRepairOrder();
        setSaving(false);
        if (err) {
          setAutoSaveStatus('error');
          setError(err);
          return;
        }
        lastSavedSnapshotRef.current = snapshot;
      }
    }

    clearRepairOrderFormDraft('edit', orderId);
    goBack();
  };

  const fetchZoneConflicts = async () => {
    if (ownMode || !workZoneId || !scheduledAt) return [];
    const iso = fromLocalInputValue(scheduledAt);
    if (!iso) return [];
    const params = new URLSearchParams({ work_zone_id: workZoneId, start: iso });
    const endIso = scheduledEndAt ? fromLocalInputValue(scheduledEndAt) : null;
    if (endIso) params.set('end', endIso);
    const excludeId = isEdit ? orderId : justAutoCreatedOrderIdRef.current;
    if (excludeId) params.set('exclude_order_id', excludeId);
    try {
      const data = await apiRequest(`/autoservice/planner/conflicts?${params.toString()}`);
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  };

  const submitAndClose = async (snapshot) => {
    setSaving(true);
    setAutoSaveStatus('saving');
    setError('');
    const err = await persistRepairOrder({ afterCreate: 'close' });
    setSaving(false);
    if (err) {
      setAutoSaveStatus('error');
      setError(err);
      return;
    }
    lastSavedSnapshotRef.current = JSON.stringify(snapshot);
    clearRepairOrderFormDraft(isEdit ? 'edit' : 'create', isEdit ? orderId : null, createSlotRef.current);
    goBack();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isClosedOrder) {
      goBack();
      return;
    }
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const snapshot = captureFormSnapshot();
    const validationError = validateForAutoSave();
    if (!canAttemptAutoSave() || validationError) {
      writeRepairOrderFormDraft(isEdit ? 'edit' : 'create', isEdit ? orderId : null, createSlotRef.current, snapshot);
      setError(validationError || 'Заполните клиента и дату записи');
      return;
    }

    const conflicts = await fetchZoneConflicts();
    if (conflicts.length) {
      const zone = workZones.find((z) => String(z.id) === String(workZoneId));
      setZoneConflict({ items: conflicts, zoneName: zone?.name || 'выбранная зона', snapshot });
      return;
    }
    await submitAndClose(snapshot);
  };

  if (!isReady) return <AuthLoadingScreen />;
  if (!isAuthenticated || !user) return null;

  const pageTitle = isEdit
    ? ownMode
      ? `Заказ-наряд ${repairOrderNumberLabel({ id: orderId, order_number: orderNumber })}`
      : `Редактирование заказ-наряда №${orderNumber ?? orderId}`
    : ownMode
      ? 'Новый заказ-наряд'
      : 'Новый заказ-наряд';

  if (orderLoading || metaLoading || !formInitialized) {
    return (
      <div className={orderFormPageClass}>
        <button type="button" onClick={goBack} className={`${linkActionClass} max-lg:hidden`}>
          ← Закрыть
        </button>
        <p className="mt-6 text-sm text-ink-muted max-lg:mt-0">Загрузка…</p>
      </div>
    );
  }

  if (orderError) {
    return (
      <div className={orderFormPageClass}>
        <button type="button" onClick={goBack} className={`${linkActionClass} max-lg:hidden`}>
          ← Закрыть
        </button>
        <p className="mt-6 text-sm text-danger-600 max-lg:mt-0" role="alert">
          {orderError}
        </p>
      </div>
    );
  }

  return (
    <div className={orderFormPageClass}>
      <header className="mb-3 max-lg:hidden">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <button type="button" onClick={handleClose} className={linkActionClass}>
            ← Закрыть
          </button>
          <h1 className="min-w-0 flex-1 break-words text-lg font-semibold leading-snug text-ink lg:text-xl">
            {pageTitle}
          </h1>
        </div>
      </header>

      {metaError ? (
        <p className="mb-4 text-sm text-warning-700" role="status">
          {metaError}
        </p>
      ) : null}

      <Toast message={error} variant="error" onClose={() => setError('')} />
      <Toast message={discountNotice} variant="success" onClose={() => setDiscountNotice('')} />
      <Toast message={successNotice} variant="success" onClose={() => setSuccessNotice('')} />

      {isClosedOrder ? (
        <p
          className="mb-4 rounded-sg-sm border border-line-soft bg-surface-muted px-4 py-3 text-sm text-ink-muted"
          role="status"
        >
          Закрытый заказ-наряд нельзя редактировать — поля доступны только для просмотра.
        </p>
      ) : null}

      <form id="repair-order-form" onSubmit={handleSubmit} className="min-w-0">
        <fieldset disabled={isClosedOrder} className="min-w-0 space-y-5">

        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="min-w-0">
              <FieldLabel
                action={ownMode ? null : (
                  <button
                    type="button"
                    onClick={() => setAddClientOpen(true)}
                    className={`${linkActionClass} max-lg:inline-flex max-lg:min-h-11 max-lg:items-center`}
                  >
                    Добавить
                  </button>
                )}
              >
                Клиент
              </FieldLabel>
              <AutoserviceSearchableSelect
                value={clientId}
                onChange={handleClientSelect}
                options={clientOptions}
                placeholder="Поиск по имени, телефону или авто"
                loading={metaLoading}
                searching={clientSearchLoading}
                remoteSearch
                onQueryChange={handleClientSearchQuery}
                onInputChange={handleClientSearchInput}
                action={clientId ? (
                  <MoreActionButton
                    onClick={() => setFieldDetailModal({ type: 'client', data: { clientId } })}
                    title="Карточка клиента"
                  />
                ) : null}
              />
            </div>
            <div className="min-w-0">
              <FieldLabel
                action={ownMode ? null : (
                  <button
                    type="button"
                    onClick={() => setAddVehicleOpen(true)}
                    disabled={!clientId && !pendingClientName.trim()}
                    className={`${linkActionClass} disabled:cursor-not-allowed disabled:text-ink-faint max-lg:inline-flex max-lg:min-h-11 max-lg:items-center`}
                  >
                    Добавить
                  </button>
                )}
              >
                Автомобиль
              </FieldLabel>
              <AutoserviceSearchableSelect
                value={vehicleId}
                onChange={handleVehicleSelect}
                options={vehicleOptions}
                placeholder={clientId || pendingClientName ? 'Поиск по марке, модели, VIN…' : 'Сначала выберите клиента'}
                disabled={!clientId && !pendingClientName}
                loading={vehiclesLoading}
                emptyMessage={vehiclesError || (clientId || pendingClientName ? 'Нет автомобилей' : 'Сначала выберите клиента')}
                noResultsMessage="Нет совпадений"
                action={vehicleId ? (
                  <MoreActionButton
                    onClick={() => setFieldDetailModal({ type: 'vehicle', data: { vehicleId } })}
                    title="Карточка автомобиля"
                  />
                ) : null}
              />
              {vehiclesError ? (
                <p className="mt-1 text-xs text-danger-600" role="alert">{vehiclesError}</p>
              ) : null}
            </div>
            <div className="min-w-0 lg:col-span-1">
              <FieldLabel optional>Пробег, км</FieldLabel>
              <NumericInput
                mode="numeric"
                className={pillInputClass}
                value={mileageKm}
                onChange={(e) => {
                  mileageTouchedRef.current = true;
                  setMileageKm(e.target.value);
                }}
                placeholder="Например, 85000"
                disabled={!vehicleId}
              />
              {selectedVehicle?.mileage_km != null && selectedVehicle.mileage_km !== '' && !mileageKm ? (
                <p className="mt-1 text-xs text-ink-muted">
                  Последний пробег по автомобилю:{' '}
                  {Number(selectedVehicle.mileage_km).toLocaleString('ru-RU')} км
                </p>
              ) : null}
            </div>
            <div className="min-w-0 lg:col-span-1">
              <FieldLabel optional>Доставка</FieldLabel>
              <button
                type="button"
                onClick={() => setDeliveryModalOpen(true)}
                className={`${pillInputClass} flex w-full items-center justify-between text-left`}
              >
                <span>{deliveriesTotal > 0 ? `${deliveries.length} доставок` : 'Добавить доставку'}</span>
                {deliveriesTotal > 0 ? (
                  <span className="font-medium tabular-nums">{formatMoney(deliveriesTotal)} ₽</span>
                ) : null}
              </button>
            </div>
            {ownMode ? null : (
              <>
                <div className="min-w-0">
                  <FieldLabel>Дата начала</FieldLabel>
                  <input
                    type="datetime-local"
                    step={60}
                    className={pillDateInputClass}
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    required
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel optional>Дата конца</FieldLabel>
                  <input
                    type="datetime-local"
                    step={60}
                    className={pillDateInputClass}
                    value={scheduledEndAt}
                    onChange={(e) => setScheduledEndAt(e.target.value)}
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel optional>Дата записи на осмотр</FieldLabel>
                  <input
                    type="datetime-local"
                    step={60}
                    className={pillDateInputClass}
                    value={inspectionScheduledAt}
                    onChange={(e) => setInspectionScheduledAt(e.target.value)}
                  />
                </div>
                <div className="min-w-0">
                  <FieldLabel>Рабочая зона</FieldLabel>
                  <select
                    className={pillInputClass}
                    value={workZoneId}
                    onChange={(e) => setWorkZoneId(e.target.value)}
                    disabled={workZones.length <= 0}
                  >
                    <option value="">{workZones.length > 0 ? 'Не назначена' : 'Нет рабочих зон'}</option>
                    {workZones.map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {zone.name}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <div className="min-w-0">
              <FieldLabel>Комментарий клиента</FieldLabel>
              <textarea
                className={pillTextareaClass}
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <FieldLabel>Комментарий сотрудника</FieldLabel>
              <textarea
                className={pillTextareaClass}
                rows={2}
                value={staffComment}
                onChange={(e) => setStaffComment(e.target.value)}
              />
            </div>
          </div>

        <SectionCard
          title="Работы"
          action={(
            <p className="text-xs tabular-nums text-ink-muted">{formatMoney(worksTotal)} ₽</p>
          )}
        >
          {works.length === 0 ? (
            <p className="text-sm text-ink-muted">Пока нет работ</p>
          ) : (
            <div className="space-y-1">
              {works.map((w, index) => {
                const executors = ownMode ? [] : (w.executors || []);
                const executorNames = executors.map(
                  (ex) => serviceEmployees.find((e) => String(e.id) === String(ex.employee_id))?.name
                    || 'Сотрудник',
                );
                const assignedContractors = ownMode ? [] : (w.contractors || []);
                const contractorLabels = assignedContractors.map(
                  (c) => {
                    const name = serviceContractors.find((row) => String(row.id) === String(c.contractor_id))?.name
                      || 'Подрядчик';
                    return `${name} · ${formatMoney(c.amount)} ₽`;
                  },
                );
                return (
                <div
                  key={index}
                  className={`min-w-0${lineDrag?.group === 'works' && lineDrag.index === index ? ' opacity-50' : ''}`}
                  {...lineDropProps('works', index)}
                >
                  <div className={lineItemRowClass}>
                    <div className={lineItemIdentityClass}>
                      <span className={lineIndexClass}>{index + 1}</span>
                      <div className="min-w-0 flex-1">
                        <WorkCatalogInput
                          value={w.title}
                          catalogWorkId={w.catalog_work_id}
                          options={workCatalog}
                          onChange={(patch) => updateWork(index, patch)}
                          onCreate={ownMode ? undefined : (name) => createCatalogWork(name, index)}
                          action={(
                            <MoreActionButton
                              onClick={() => setFieldDetailModal({ type: 'work', index })}
                              title="Детали работы"
                            />
                          )}
                        />
                      </div>
                      <LineMoveButtons
                        index={index}
                        count={works.length}
                        onMove={moveWorkLine}
                        {...lineDragHandlers('works', index)}
                      />
                      <button
                        type="button"
                        className={`${lineDeleteBtnCompactClass} lg:order-last`}
                        aria-label="Удалить работу"
                        onClick={() => setLineDeleteConfirm({ type: 'work', index })}
                      >
                        ×
                      </button>
                    </div>
                    <div className={lineItemControlsClass}>
                    <NumericInput
                      mode="decimal"
                      className={`w-12 ${compactControlInputClass} px-1.5 text-center`}
                      placeholder={ownMode ? 'Н/ч' : 'Кол-во'}
                      value={w.qty}
                      onChange={(e) => updateWork(index, { qty: e.target.value })}
                    />
                    {ownMode ? null : (
                    <>
                    <NumericInput
                      mode="decimal"
                      className={`w-[4.75rem] ${compactControlInputClass}`}
                      placeholder="0 ₽"
                      value={w.unit_price ?? ''}
                      onChange={(e) => updateWork(index, { unit_price: e.target.value })}
                    />
                    <div className={workExecutorGroupClass}>
                      <button
                        type="button"
                        className={workExecutorLabelBtnClass}
                        onClick={() => setWorkExecutorEditIndex(index)}
                        title="Сотрудники и подрядчики по работе"
                      >
                        <span className={`flex min-w-0 flex-col ${executors.length || contractorLabels.length ? '' : 'text-ink-faint'}`}>
                          {executorNames.length ? executorNames.map((name, i) => (
                            <span key={`${name}-${i}`} className="truncate leading-tight">{name}</span>
                          )) : null}
                          {contractorLabels.length ? contractorLabels.map((label, i) => (
                            <span key={`contractor-${i}`} className="truncate leading-tight text-warning-700">{label}</span>
                          )) : null}
                          {!executorNames.length && !contractorLabels.length ? (
                            <span className="truncate">Сотрудник</span>
                          ) : null}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={workExecutorActionBtnClass}
                        title="Исполнители"
                        onClick={() => setFieldDetailModal({ type: 'executors', index })}
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z"
                          />
                        </svg>
                      </button>
                    </div>
                    <span className="ml-auto shrink-0 text-right text-sm font-medium tabular-nums text-ink lg:ml-0 lg:w-[4.75rem]">
                      {formatMoney(lineSum(w.qty, w.unit_price))} ₽
                    </span>
                    </>
                    )}
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
          <div className="mt-2">
            <SectionAddLink onClick={() => setWorks((prev) => [...prev, emptyWork()])} />
          </div>
        </SectionCard>

        <SectionCard
          title="Запчасти клиента"
        >
          {clientParts.length === 0 ? (
            <p className="text-sm text-ink-muted">Пока нет запчастей клиента</p>
          ) : (
            <div className="space-y-1">
              {clientParts.map((p, index) => (
                <div
                  key={index}
                  className={`flex min-w-0 items-center gap-1${lineDrag?.group === 'clientParts' && lineDrag.index === index ? ' opacity-50' : ''}`}
                  {...lineDropProps('clientParts', index)}
                >
                  <span className={lineIndexClass}>
                    {index + 1}
                  </span>
                  <input
                    className={clientPartTitleInputClass}
                    placeholder="Название"
                    value={p.title}
                    onChange={(e) => updatePart(index, { title: e.target.value })}
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    className={clientPartControlInputClass}
                    placeholder="Кол-во"
                    aria-label="Количество"
                    value={p.qty}
                    onChange={(e) => updatePart(index, { qty: sanitizePositiveIntegerInput(e.target.value) })}
                    onPaste={(e) => {
                      e.preventDefault();
                      updatePart(index, {
                        qty: sanitizePositiveIntegerInput(e.clipboardData.getData('text')),
                      });
                    }}
                  />
                  <select
                    className={clientPartControlSelectClass}
                    value={p.unit || 'pcs'}
                    aria-label="Единица измерения"
                    onChange={(e) => updatePart(index, { unit: e.target.value })}
                  >
                    <option value="pcs">шт.</option>
                    <option value="l">л</option>
                    <option value="kg">кг</option>
                  </select>
                  <MoreActionButton
                    title="Детали позиции"
                    onClick={() => setFieldDetailModal({ type: 'clientPart', index })}
                  />
                  <LineMoveButtons
                    index={index}
                    count={clientParts.length}
                    onMove={moveClientPartLine}
                    {...lineDragHandlers('clientParts', index)}
                  />
                  <button
                    type="button"
                    className={`${lineDeleteBtnCompactClass} shrink-0`}
                    aria-label="Удалить"
                    onClick={() => setLineDeleteConfirm({ type: 'clientPart', index })}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="mt-2">
            <SectionAddLink onClick={() => setClientParts((prev) => [...prev, emptyClientPart()])} />
          </div>
        </SectionCard>

        {!ownMode ? (
        <SectionCard
          title="Запчасти исполнителя"
          action={(
            <div className="flex flex-wrap items-center justify-end gap-2">
              <p className="text-xs tabular-nums text-ink-muted">{formatRubles(shopPartsTotal)} ₽</p>
              {clientMarkupEnabled ? (
                <div className="flex items-center gap-1.5 text-sm text-ink-muted">
                  <span>Наценка</span>
                  <ShopPartMarkupPopover
                    value={effectiveMarkupPercent}
                    onApply={applyOrderMarkup}
                    title="Наценка заказ-наряда, %"
                    hint={
                      orderMarkup != null
                        ? `своя наценка · общая ${clientMarkupPercent}%`
                        : `общая наценка ${clientMarkupPercent}%`
                    }
                    onReset={orderMarkup != null ? resetOrderMarkup : null}
                    resetLabel={`Общая (${clientMarkupPercent}%)`}
                    readOnly={!canEditMarkupSettings}
                    buttonText={`${effectiveMarkupPercent}%`}
                  />
                </div>
              ) : null}
            </div>
          )}
        >
          {shopParts.length === 0 ? (
            <p className="text-sm text-ink-muted">Пока нет запчастей исполнителя</p>
          ) : (
            <div className="space-y-1">
              {shopParts.map((p, index) => {
                const pricingOptions = shopPartPricingOptions(p);
                const automaticClientUnit = priceWithMarkup(
                  p.unit_price,
                  p.markup_percent,
                  { ...pricingOptions, clientUnitPriceOverride: null },
                );
                const lineTotal = shopLineSum(p.qty, p.unit_price, p.markup_percent, pricingOptions);
                const isImported = Boolean(p.is_imported || p.pending_import);
                const isWarehouseLinked = isWarehouseLinkedShopPart(p);
                const isManualEditable = isManualEditableShopPart(p);
                const isNameLocked = isImported || (isWarehouseLinked && !isManualEditable);
                const isQtyLocked = isImported || (isManualEditable && p.source === 'autoservice_stock');
                const isUnitLocked = isImported || p.source === 'warehouse' || (isManualEditable && p.source === 'autoservice_stock');
                const qtyValue = (p.unit || 'pcs') === 'pcs'
                  ? (Number.isFinite(Number(p.qty)) ? Math.round(Number(p.qty)) : '')
                  : p.qty;

                return (
                  <div
                    key={shopPartRowKey(p, index)}
                    className={`min-w-0${lineDrag?.group === 'shopParts' && lineDrag.index === index ? ' opacity-50' : ''}`}
                    {...lineDropProps('shopParts', index)}
                  >
                    <div className={lineItemRowClass}>
                      <div className={lineItemIdentityClass}>
                        <span className={lineIndexClass}>
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <ShopPartNameField
                            part={p}
                            isManualEditable={isManualEditable}
                            isNameLocked={isNameLocked}
                            onEdit={() => setShopPartEditIndex(index)}
                            onChange={(e) => updateShopPart(index, {
                              title: e.target.value,
                              brand: '',
                              partnumber: '',
                              rossko_brand: '',
                              rossko_partnumber: '',
                            })}
                            action={(
                              <MoreActionButton
                                onClick={() => {
                                  if (isManualEditable) {
                                    setShopPartEditIndex(index);
                                  } else {
                                    setFieldDetailModal({ type: 'shopPart', index });
                                  }
                                }}
                                title={isManualEditable ? 'Редактировать запчасть' : 'Детали запчасти'}
                              />
                            )}
                          />
                          {p.is_in_cart || p.pending_cart_import ? (
                            <span className="mt-0.5 inline-flex rounded-full bg-warning-100 px-2 py-0.5 text-[10px] font-medium text-warning-700">
                              В корзине
                            </span>
                          ) : null}
                        </div>
                        <LineMoveButtons
                          index={index}
                          count={shopParts.length}
                          onMove={moveShopPartLine}
                          {...lineDragHandlers('shopParts', index)}
                        />
                        <button
                          type="button"
                          className={`${lineDeleteBtnCompactClass} disabled:cursor-not-allowed disabled:opacity-50 lg:order-last`}
                          aria-label={isImported ? 'Убрать из заказ-наряда' : 'Удалить'}
                          disabled={detachingShopPartId === p.id}
                          onClick={() => requestRemoveShopPart(index)}
                        >
                          ×
                        </button>
                      </div>
                      <div className={lineItemControlsClass}>
                      <NumericInput
                        mode="decimal"
                        className={`w-12 px-1.5 text-center ${shopPartControlInputClass}${isQtyLocked ? ' cursor-not-allowed bg-surface-muted/80 opacity-80' : ''}`}
                        value={qtyValue}
                        readOnly={isQtyLocked}
                        disabled={isQtyLocked}
                        aria-label="Количество"
                        title={
                          isWarehouseLinked && p.stock_max_qty != null
                            ? `Доступно не более ${p.stock_max_qty} ${formatShopPartUnit(p.unit || 'pcs')}`
                            : undefined
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (isQtyLocked) return;
                          if ((p.unit || 'pcs') === 'pcs') {
                            updateShopPart(index, {
                              qty: clampWarehouseShopPartQty(
                                raw === '' ? '' : Math.round(Number(raw) || 0),
                                p,
                              ),
                            });
                          } else {
                            updateShopPart(index, {
                              qty: clampWarehouseShopPartQty(raw, p),
                            });
                          }
                        }}
                      />
                      <select
                        className={`w-[3.75rem] ${shopPartControlSelectClass}${isUnitLocked ? ' cursor-not-allowed bg-surface-muted/80 opacity-80' : ''}`}
                        value={p.unit || 'pcs'}
                        disabled={isUnitLocked}
                        aria-label="Единица измерения"
                        onChange={(e) => updateShopPart(index, { unit: e.target.value })}
                      >
                        <option value="pcs">шт.</option>
                        <option value="l">л</option>
                        <option value="kg">кг</option>
                      </select>
                      <div className="inline-flex shrink-0 items-center gap-1">
                        <NumericInput
                          mode="decimal"
                          className={`w-[4.75rem] ${shopPartControlInputClass}`}
                          value={p.client_unit_price_override ?? ''}
                          placeholder={formatRubles(automaticClientUnit)}
                          aria-label="Клиентская цена"
                          onChange={(e) => updateShopPart(index, {
                            client_unit_price_override: e.target.value,
                          })}
                        />
                        <span className="shrink-0 text-xs tabular-nums text-ink-muted">₽</span>
                      </div>
                      <span className="ml-auto w-auto shrink-0 text-right text-sm font-medium tabular-nums text-ink lg:ml-0 lg:w-[4.75rem]">
                        {formatRubles(lineTotal)} ₽
                      </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="mt-2">
            <SectionAddLink
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setShopPartAddMenuOpen(true);
              }}
            />
          </div>
        </SectionCard>
        ) : null}

        </fieldset>
      </form>

      <div
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--sg-mobile-sticky-bottom-offset)+0.75rem)] lg:bottom-0"
        style={{ zIndex: Z_MOBILE_STICKY_FOOTER }}
      >
        <div className="pointer-events-auto min-w-0 bg-surface">
          <div className="mx-auto w-full min-w-0 max-w-sg-content px-2.5 py-3 sm:px-5 sm:py-4 lg:px-8">
            <div className="flex w-full min-w-0 flex-col gap-2 lg:flex-row lg:items-center lg:justify-between lg:gap-3 lg:pl-[19rem]">
              <div className="min-w-0 lg:flex-1">
                <p className="text-sm font-semibold text-ink">
                  {ownMode ? 'Заказ-наряд' : `Итого: ${formatMoney(grandTotal)} ₽`}
                </p>
                {ownMode ? null : (
                  <p className="text-[11px] leading-snug text-ink-muted sm:text-xs">
                    работы {formatMoney(worksTotal)} · ЗЧ {formatRubles(shopPartsTotal)}
                    {deliveriesTotal > 0 ? ` · доставка ${formatMoney(deliveriesTotal)}` : ''}
                    {' · '}НДС {formatVatRate(vatRate)}% {formatMoney(grandVat)}
                    {discountPercent > 0 ? ` · скидка ${discountPercent}% −${formatMoney(discountAmount)}` : ''}
                  </p>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-end">
              {autoSaveStatus === 'saving' || saving ? (
                <p className="text-xs text-ink-muted sm:mr-auto" role="status">
                  Сохранение…
                </p>
              ) : null}
              {autoSaveStatus === 'saved' ? (
                <p className="text-xs text-success-700 sm:mr-auto" role="status">
                  Сохранено
                </p>
              ) : null}
              {!isClosedOrder ? (
                <button
                  type="submit"
                  form="repair-order-form"
                  disabled={saving}
                  className={`${btnPrimaryClass} max-lg:w-full max-lg:px-3`}
                >
                  {saving ? 'Сохранение…' : 'Сохранить и закрыть'}
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleClose}
                disabled={saving}
                className={`${btnSecondaryClass} max-lg:w-full max-lg:px-3`}
              >
                Закрыть
              </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {addClientOpen && !ownMode ? (
        <AutoserviceClientAddModal
          initialName={clientSearchQueryRef.current}
          onClose={() => setAddClientOpen(false)}
          onCreated={handleClientCreated}
        />
      ) : null}

      {clientChoiceOpen && !clientId && !ownMode ? (
        <Modal
          open
          title="Клиент не найден"
          onClose={() => setClientChoiceOpen(false)}
          draggable
        >
          <p className="text-sm text-ink-soft">
            По записи на осмотр клиент «{pendingClientName.trim()}» ещё не добавлен в базу.
            Выберите существующего клиента в поле «Клиент» или создайте нового —
            телефон указывать не обязательно.
          </p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setClientChoiceOpen(false)}
              className={btnSecondaryClass}
            >
              Выбрать существующего
            </button>
            <button
              type="button"
              onClick={() => setClientChoiceOpen(false)}
              className={btnPrimaryClass}
            >
              Создать нового
            </button>
          </div>
        </Modal>
      ) : null}

      {addVehicleOpen && (clientId || pendingClientName.trim()) && !ownMode ? (
        <GarageQuickAddModal
          clientId={clientId || null}
          onClose={() => setAddVehicleOpen(false)}
          onCreated={handleVehicleCreated}
          onPending={({ make, model }) => {
            setVehicleId('');
            setPendingVehicleMake(make);
            setPendingVehicleModel(model);
          }}
        />
      ) : null}

      {addEmployeeOpen ? (
        <AddEmployeeModal
          onClose={() => {
            setAddEmployeeOpen(false);
            setAddEmployeeTarget(null);
          }}
          onCreated={handleEmployeeCreated}
        />
      ) : null}

      {addContractorOpen ? (
        <AddContractorModal
          onClose={() => {
            setAddContractorOpen(false);
            setAddContractorTarget(null);
          }}
          onCreated={handleContractorCreated}
        />
      ) : null}

      <Modal
        open={shopPartAddMenuOpen}
        title="Добавить запчасть исполнителя"
        onClose={() => setShopPartAddMenuOpen(false)}
        draggable
      >
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className={`${btnSecondaryClass} w-full`}
              onClick={() => {
                setShopPartAddMenuOpen(false);
                setPurchasePickerOpen(true);
              }}
            >
              Из оформленных заказов
            </button>
            <button
              type="button"
              className={`${btnSecondaryClass} w-full`}
              onClick={() => {
                setShopPartAddMenuOpen(false);
                setMyPartsPickerOpen(true);
              }}
            >
              Добавить из склада «Мои запчасти»
            </button>
            <button
              type="button"
              className={`${btnSecondaryClass} w-full`}
              onClick={() => {
                setShopPartAddMenuOpen(false);
                setAutoserviceStockPickerOpen(true);
              }}
            >
              Добавить со склада автосервиса
            </button>
            <button
              type="button"
              className={`${btnPrimaryClass} w-full`}
              onClick={() => {
                setShopPartAddMenuOpen(false);
                setShopPartManualOpen(true);
              }}
            >
              Добавить вручную
            </button>
          </div>
      </Modal>

      <Modal
        open={workExecutorEditIndex != null}
        onClose={() => setWorkExecutorEditIndex(null)}
        title="Исполнители по работе"
        size="md"
        draggable
        footer={(
          <div className="flex justify-end">
            <button
              type="button"
              className={btnPrimaryClass}
              onClick={() => setWorkExecutorEditIndex(null)}
            >
              Готово
            </button>
          </div>
        )}
      >
        {workExecutorEditIndex != null && works[workExecutorEditIndex] ? (
          <WorkAssignPicker
            employees={serviceEmployees}
            contractors={serviceContractors}
            work={works[workExecutorEditIndex]}
            onToggle={(employeeId) => toggleWorkExecutor(workExecutorEditIndex, employeeId)}
            onPercentChange={(employeeId, percent) => updateWorkExecutorPercent(workExecutorEditIndex, employeeId, percent)}
            onToggleContractor={(contractorId) => toggleWorkContractor(workExecutorEditIndex, contractorId)}
            onAmountChange={(contractorId, amount) => updateWorkContractorAmount(workExecutorEditIndex, contractorId, amount)}
            onAddEmployee={() => openAddEmployeeModal(
              workExecutorEditIndex,
              (works[workExecutorEditIndex].executors || []).length,
            )}
            onAddContractor={() => openAddContractorModal(workExecutorEditIndex)}
          />
        ) : null}
      </Modal>

      <RepairOrderFieldDetailModal
        open={Boolean(fieldDetailModal) && Boolean(fieldDetailItem)}
        item={fieldDetailItem}
        clients={clients}
        vehicles={vehicles}
        serviceEmployees={serviceEmployees}
        serviceContractors={serviceContractors}
        nav={fieldDetailNav}
        onClose={() => setFieldDetailModal(null)}
        onClientSaved={(updated) => {
          if (!updated?.id) return;
          setClients((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
        }}
        onVehicleSaved={(updated) => {
          if (!updated?.id) return;
          setVehicles((prev) => prev.map((v) => (v.id === updated.id ? { ...v, ...updated } : v)));
        }}
      />

      <PurchaseItemsPickerModal
        open={purchasePickerOpen}
        onClose={() => setPurchasePickerOpen(false)}
        onConfirm={handlePurchaseGroupsConfirm}
      />

      <RepairOrderStockPickerModal
        open={myPartsPickerOpen}
        onClose={() => setMyPartsPickerOpen(false)}
        title="Добавить из склада «Мои запчасти»"
        endpoint="/autoservice/repair-orders/warehouse-products"
        mapSelection={(item, quantity) => ({ item, quantity })}
        onSelect={({ item, quantity }) => handleMyPartsStockSelect(item, quantity)}
      />

      <RepairOrderStockPickerModal
        open={autoserviceStockPickerOpen}
        onClose={() => setAutoserviceStockPickerOpen(false)}
        title="Добавить со склада автосервиса"
        endpoint="/autoservice/warehouse/items"
        mapSelection={(item, quantity) => ({ item, quantity })}
        onSelect={({ item, quantity }) => handleAutoserviceStockSelect(item, quantity)}
      />

      <AutoserviceWarehouseAddModal
        open={shopPartManualOpen}
        onClose={() => setShopPartManualOpen(false)}
        onSubmit={handleManualShopPartAdd}
        title="Добавить запчасть вручную"
        submitLabel="Добавить в заказ-наряд"
        showRosskoLookup={false}
        showBrandAndArticle={false}
        showUnitSelector
        preserveDraftOnClose
        initialValues={shopPartManualDraft}
        onDraftPersist={setShopPartManualDraft}
      />

      <AutoserviceWarehouseAddModal
        open={shopPartEditIndex != null}
        onClose={() => setShopPartEditIndex(null)}
        onSubmit={handleManualShopPartEdit}
        submitting={shopPartEditSubmitting}
        showRosskoLookup={false}
        showBrandAndArticle={false}
        mode="edit"
        initialValues={
          shopPartEditIndex == null
            ? null
            : manualShopPartFormValues(shopParts[shopPartEditIndex])
        }
      />

      <RepairOrderDeliveryModal
        open={deliveryModalOpen}
        deliveries={deliveries}
        onClose={() => setDeliveryModalOpen(false)}
        onSave={(items) => setDeliveries(items)}
      />

      <ConfirmDialog
        open={Boolean(
          shopPartRemoveConfirm
          && !(shopPartRemoveConfirm.part?.id
            && !shopPartRemoveConfirm.part?.pending_import
            && !shopPartRemoveConfirm.part?.pending_cart_import
            && isEdit
            && orderId)
        )}
        onClose={() => {
          if (!detachingShopPartId) setShopPartRemoveConfirm(null);
        }}
        onConfirm={confirmRemoveShopPart}
        title={shopPartRemoveConfirm?.part?.is_imported || shopPartRemoveConfirm?.part?.pending_import
          ? 'Убрать из заказ-наряда'
          : 'Удалить запчасть'}
        message={shopPartRemoveConfirm ? shopPartRemoveMessage(shopPartRemoveConfirm.part) : ''}
        confirmLabel={shopPartRemoveConfirm?.part?.is_imported || shopPartRemoveConfirm?.part?.pending_import
          ? 'Убрать'
          : 'Удалить'}
        cancelLabel="Отмена"
        danger
        loading={Boolean(detachingShopPartId)}
      />

      <Modal
        open={Boolean(
          shopPartRemoveConfirm?.part?.id
          && !shopPartRemoveConfirm.part?.pending_import
          && !shopPartRemoveConfirm.part?.pending_cart_import
          && isEdit
          && orderId
        )}
        onClose={() => {
          if (!detachingShopPartId) setShopPartRemoveConfirm(null);
        }}
        title="Позиция заказ-наряда"
        size="sm"
        wrapperZIndex="var(--sg-z-modal-elevated-shell)"
        footer={(
          <div className="flex flex-wrap justify-end gap-2 max-md:flex-col">
            <Button
              variant="secondary"
              onClick={() => setShopPartRemoveConfirm(null)}
              disabled={Boolean(detachingShopPartId)}
              className="max-md:min-h-11"
            >
              Отмена
            </Button>
            <Button
              variant="soft"
              onClick={openShopPartReturnForm}
              disabled={Boolean(detachingShopPartId)}
              className="max-md:min-h-11"
            >
              Вернуть
            </Button>
            <Button
              variant="danger"
              loading={Boolean(detachingShopPartId)}
              onClick={confirmRemoveShopPart}
              className="max-md:min-h-11"
            >
              Удалить из заказ-наряда
            </Button>
          </div>
        )}
      >
        {shopPartRemoveConfirm?.part ? (
          <div className="space-y-3">
            <p className="text-sm font-medium text-ink">
              {shopPartDisplayName(shopPartRemoveConfirm.part) || shopPartRemoveConfirm.part.title || 'Запчасть'}
            </p>
            <p className="text-sm text-ink-soft">
              Количество: {shopPartRemoveConfirm.part.qty} {formatShopPartUnit(shopPartRemoveConfirm.part.unit || 'pcs')}
            </p>
            <p className="text-sm text-ink-muted">
              {shopPartRemoveConfirm.part.return_kind === 'rossko'
                ? '«Вернуть» оформит заявку на возврат поставщику.'
                : '«Вернуть» спишет позицию с пометкой «Возврат».'}
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(shopPartReturnForm)}
        onClose={() => {
          if (!returningShopPartId) setShopPartReturnForm(null);
        }}
        title={shopPartReturnForm?.part?.return_kind === 'rossko'
          ? 'Возврат поставщику'
          : 'Возврат позиции'}
        size="sm"
        wrapperZIndex="var(--sg-z-modal-elevated-shell)"
        footer={(
          <div className="flex flex-wrap justify-end gap-2 max-md:flex-col">
            <Button
              variant="secondary"
              onClick={() => setShopPartReturnForm(null)}
              disabled={Boolean(returningShopPartId)}
              className="max-md:min-h-11"
            >
              Отмена
            </Button>
            <Button
              loading={Boolean(returningShopPartId)}
              onClick={confirmReturnShopPart}
              className="max-md:min-h-11"
            >
              Оформить возврат
            </Button>
          </div>
        )}
      >
        {shopPartReturnForm?.part ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              confirmReturnShopPart();
            }}
          >
            <div className="rounded-sg bg-surface-muted px-4 py-3 text-sm text-ink-soft">
              <p className="font-medium text-ink">
                {shopPartDisplayName(shopPartReturnForm.part) || shopPartReturnForm.part.title || 'Запчасть'}
              </p>
              <p className="mt-1">
                В наличии в заказ-наряде: {shopPartReturnForm.part.qty}{' '}
                {formatShopPartUnit(shopPartReturnForm.part.unit || 'pcs')}
              </p>
            </div>
            <label className="block text-sm font-medium text-ink-soft">
              Количество
              <NumericInput
                mode="numeric"
                maxLength={String(Math.ceil(Number(shopPartReturnForm.part.qty) || 1)).length}
                value={shopPartReturnForm.qty}
                onChange={(event) => setShopPartReturnForm((prev) => (prev ? { ...prev, qty: event.target.value } : prev))}
                className="sg-pill-input mt-1 w-full"
                required
              />
            </label>
            {shopPartReturnForm.part.return_kind === 'rossko' ? (
              <>
                <label className="block text-sm font-medium text-ink-soft">
                  Причина
                  <select
                    value={shopPartReturnForm.reason}
                    onChange={(event) => setShopPartReturnForm((prev) => (prev ? { ...prev, reason: event.target.value } : prev))}
                    className="sg-pill-select mt-1 w-full"
                  >
                    <option value="defect">Брак / неисправность</option>
                    <option value="wrong_item">Не тот товар</option>
                    <option value="not_as_described">Не соответствует описанию</option>
                    <option value="changed_mind">Передумали</option>
                    <option value="other">Другое</option>
                  </select>
                </label>
                <label className="block text-sm font-medium text-ink-soft">
                  Комментарий
                  <textarea
                    value={shopPartReturnForm.comment}
                    onChange={(event) => setShopPartReturnForm((prev) => (prev ? { ...prev, comment: event.target.value } : prev))}
                    rows={3}
                    className="sg-pill-textarea mt-1 w-full"
                  />
                </label>
              </>
            ) : null}
          </form>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(lineDeleteConfirm)}
        onClose={() => setLineDeleteConfirm(null)}
        onConfirm={() => {
          if (!lineDeleteConfirm) return;
          if (lineDeleteConfirm.type === 'work') {
            setWorks((prev) => prev.filter((_, i) => i !== lineDeleteConfirm.index));
          } else {
            setClientParts((prev) => prev.filter((_, i) => i !== lineDeleteConfirm.index));
          }
          setLineDeleteConfirm(null);
        }}
        title="Удалить позицию?"
        message="Строка будет удалена из заказ-наряда."
        confirmLabel="Удалить"
        cancelLabel="Отмена"
        danger
      />
      <ConfirmDialog
        open={Boolean(zoneConflict)}
        onClose={() => setZoneConflict(null)}
        onConfirm={() => {
          const pending = zoneConflict;
          setZoneConflict(null);
          if (pending) submitAndClose(pending.snapshot);
        }}
        title="Рабочая зона занята"
        message={zoneConflict
          ? `Зона «${zoneConflict.zoneName}» уже занята: ${zoneConflict.items
              .slice(0, 3)
              .map((item) => (item.order_number ? `№${item.order_number}` : 'запись'))
              .join(', ')}. Сохранить всё равно?`
          : ''}
        confirmLabel="Сохранить"
        cancelLabel="Назад"
      />
    </div>
  );
}
