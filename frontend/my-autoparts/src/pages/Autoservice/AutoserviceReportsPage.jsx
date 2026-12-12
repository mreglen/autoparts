import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { apiAxios, apiRequest } from '../../utils/apiClient';
import { readStaleCache, writeStaleCache } from '../../utils/staleDataCache';
import {
  clampFinanceDate,
  formatFinanceCurrency,
  getFinanceTodayDate,
  getMonthRangeDefaults,
} from '../Finance/financeDisplay';
import { formatServerDate, formatServerDateTime, formatWallClockDateTime } from '../../utils/serverDate';
import { MOBILE_PULL_REFRESH_EVENT } from '../../utils/mobileRouteRefresh';
import {
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Skeleton,
  UnderlineTabs,
} from '../../components/UI';
import {
  warehouseEmptyShellClass,
  warehousePillButtonClass,
  warehousePillControlClass,
  warehousePrimaryButtonClass,
  autoserviceListTableWrapClass,
  autoserviceListTableClass,
  autoserviceListTheadRowClass,
  autoserviceListThClass,
  autoserviceListThRightClass,
  autoserviceListTbodyClass,
  autoserviceListTrClass,
  autoserviceListTrClickableClass,
  autoserviceListTdClass,
  autoserviceListTdRightClass,
} from '../../utils/warehouseListUi';
import AutoserviceLiveSearchField from '../../components/Autoservice/AutoserviceLiveSearchField';
import Modal from '../../components/UI/Modal';
import PillMultiSelect from '../../components/PillDropdown/PillMultiSelect';
import { buildOrderZoneFilterOptions } from '../../utils/autoserviceOrderZoneFilter';
import RepairOrderViewModal, {
  OrderStatusBadge,
  REPAIR_ORDER_STATUS_LABELS,
  vehicleLabel,
} from '../../components/Autoservice/RepairOrderViewModal';
import { useDebouncedCallback } from '../../hooks/useDebouncedCallback';
import { withBackTo } from '../../hooks/useHistoryBack';
import {
  formatAutoserviceWarehouseMoney,
} from '../../utils/autoserviceWarehouseUi';
import { formatShopPartUnit } from '../../utils/repairOrderShopPartUtils';
import { readPageFilters, usePersistedPageFilters } from '../../utils/pageFilterStorage';

const REPORTS_FILTERS_KEY = 'autoservice-reports';

const ECONOMICS_STATUS_OPTIONS = ['pending', 'in_progress', 'done', 'review', 'completed', 'cancelled']
  .map((value) => ({ value, label: REPAIR_ORDER_STATUS_LABELS[value] }));

const ECONOMICS_PAYMENT_OPTIONS = [
  { value: 'paid', label: 'Оплачено' },
  { value: 'partial', label: 'Частично' },
  { value: 'unpaid', label: 'Дебит' },
];

const PAYMENT_STATUS_LABELS = {
  paid: 'Оплачено',
  partial: 'Частично',
  unpaid: 'Дебит',
};

const SUMMARY_TONES = {
  brand: 'bg-brand-50 text-brand-700',
  accent: 'bg-accent-50 text-accent-700',
  warning: 'bg-warning-50 text-warning-700',
  success: 'bg-success-50 text-success-700',
  danger: 'bg-danger-50 text-danger-700',
};

function economicsReportParams(dateFrom, dateTo, statuses, payments, zones, q) {
  const params = new URLSearchParams({
    date_from: dateFrom,
    date_to: dateTo,
  });
  (statuses || []).forEach((value) => params.append('status', value));
  (payments || []).forEach((value) => params.append('payment', value));
  (zones || []).forEach((value) => params.append('work_zone_id', value));
  if (q) params.set('q', q);
  return params;
}

// Экспорт на всех вкладках стоит в одном месте — справа в строке тулбара.
const reportsExportButtonClass = `${warehousePrimaryButtonClass} ml-auto shrink-0`;

const reportsFiltersButtonClass = (open) =>
  `${warehousePillButtonClass} shrink-0 ${
    open ? 'bg-surface text-ink shadow-sm ring-2 ring-brand-400/60' : ''
  }`;

function ReportsToolbar({ children }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

function ReportsToolbarSlot({ children }) {
  return <div className="min-w-0 basis-full sm:flex-1 sm:basis-auto">{children}</div>;
}

function ReportsFiltersButton({ open, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={reportsFiltersButtonClass(open)}
    >
      Фильтры
      <svg
        className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
      </svg>
    </button>
  );
}

function ReportsExportButton({ onClick, busy, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={reportsExportButtonClass}
    >
      {busy ? 'Формируем файл…' : 'Экспорт в Excel'}
    </button>
  );
}

const EMPTY_WAREHOUSE_STOCK = {
  summary: {
    positions: 0,
    closing_value: 0,
    opening_value: 0,
    received_qty: 0,
    expensed_qty: 0,
  },
  items: [],
  is_current_month: true,
  as_of: '',
};

function warehouseStockNameParts(row) {
  const brand = String(row?.brand || '').trim();
  const article = String(row?.article || '').trim();
  const name = String(row?.name || '').trim();
  const codeLine = [brand, article].filter(Boolean).join(' ');
  if (codeLine && name && name.toLowerCase() !== codeLine.toLowerCase() && !name.toLowerCase().startsWith(`${codeLine.toLowerCase()} `)) {
    return { primary: codeLine, secondary: name };
  }
  return { primary: name || codeLine || '—', secondary: '' };
}

const EMPTY_ROSSKO_SALES = {
  summary: {
    count: 0,
    sale_total: 0,
    supplier_total: 0,
    acquiring_fee: 0,
    refund_total: 0,
    margin: 0,
    site_income: 0,
    organization_income: 0,
    pending_count: 0,
  },
  items: [],
};

/** Временно скрываем вкладку «Продажи Росско» на странице отчётов. */
const ROSSKO_SALES_REPORT_ENABLED = false;

const EMPTY_ECONOMICS = {
  summary: {
    count: 0,
    revenue: 0,
    parts_cost: 0,
    payroll_total: 0,
    net_profit: 0,
    paid_amount: 0,
    debt_amount: 0,
    unpaid_count: 0,
  },
  items: [],
};

function currentMonthValue() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function parseMonthValue(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(value || '');
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

function ReportField({ label, children }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="shrink-0 text-ink-muted">{label}</span>
      <span className="min-w-0 text-right font-medium text-ink break-words">{children}</span>
    </div>
  );
}

function EconomicsDetail({ label, children }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-ink-faint">{label}</p>
      <p className="truncate text-xs font-semibold tabular-nums text-ink">{children}</p>
    </div>
  );
}

function RepairOrderLink({ orderId, orderNumber, onOpen }) {
  if (!orderId) return orderNumber || '—';
  return (
    <button
      type="button"
      className="text-brand-600 hover:underline"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(orderId);
      }}
    >
      № {orderNumber}
    </button>
  );
}

function ExpandChevron({ expanded, className = 'h-4 w-4' }) {
  return (
    <svg
      className={`${className} shrink-0 text-ink-muted transition-transform ${expanded ? 'rotate-90' : ''}`}
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function MonthPickerField({ label = 'Месяц', value, onChange, className }) {
  const inputRef = useRef(null);

  const openPicker = () => {
    const input = inputRef.current;
    if (!input) return;
    if (typeof input.showPicker === 'function') {
      try {
        input.showPicker();
        return;
      } catch {
        /* fallback below */
      }
    }
    input.focus();
    input.click();
  };

  return (
    <div className="block max-w-xs">
      {label ? (
        <span className="mb-1.5 block text-xs font-medium text-ink-muted">{label}</span>
      ) : null}
      <input
        ref={inputRef}
        type="month"
        value={value}
        onChange={onChange}
        onClick={openPicker}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openPicker();
          }
        }}
        className={`${className} w-full cursor-pointer`}
        aria-label={label || 'Месяц'}
      />
    </div>
  );
}

export default function AutoserviceReportsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useSelector((state) => state.auth.user);
  const canSeePayroll = Boolean(user?.is_director);
  const canSeeRosskoSales = ROSSKO_SALES_REPORT_ENABLED && Boolean(user?.can_see_rossko_sales_report);
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const requestedTab = tabParam === 'payroll' || tabParam === 'warehouse-stock' || tabParam === 'rossko-sales' || tabParam === 'upd'
    ? tabParam
    : 'economics';
  const tab = requestedTab === 'payroll' && !canSeePayroll
    ? 'economics'
    : requestedTab === 'rossko-sales' && !canSeeRosskoSales
      ? 'economics'
      : requestedTab;

  const defaults = useMemo(() => getMonthRangeDefaults(), []);
  const todayDate = useMemo(() => getFinanceTodayDate(), []);
  const [storedFilters] = useState(() => readPageFilters(REPORTS_FILTERS_KEY));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dateFrom, setDateFrom] = useState(() => (
    clampFinanceDate(storedFilters.dateFrom || defaults.dateFrom, todayDate)
  ));
  const [dateTo, setDateTo] = useState(() => (
    clampFinanceDate(storedFilters.dateTo || defaults.dateTo, todayDate)
  ));
  const [monthValue, setMonthValue] = useState(storedFilters.monthValue || currentMonthValue());

  const [payrollLoading, setPayrollLoading] = useState(false);
  const [payrollError, setPayrollError] = useState('');
  const repCacheScope = user?.organization_id || user?.id || 'boot';
  const [payroll, setPayroll] = useState(() => readStaleCache(
    `aso-rep-payroll:${repCacheScope}:${storedFilters.monthValue || currentMonthValue()}`,
  ) || { total: 0, total_paid: 0, total_remaining: 0, employees: [] });
  const [payrollExporting, setPayrollExporting] = useState(false);
  const [expandedEmployeeId, setExpandedEmployeeId] = useState(null);

  const initialEconomicsStatuses = Array.isArray(storedFilters.economicsStatuses)
    ? storedFilters.economicsStatuses
    : (storedFilters.economicsStatus && storedFilters.economicsStatus !== 'all'
      ? [storedFilters.economicsStatus]
      : []);
  const initialEconomicsPayments = Array.isArray(storedFilters.economicsPayments)
    ? storedFilters.economicsPayments
    : (storedFilters.economicsPayment && storedFilters.economicsPayment !== 'all'
      ? [storedFilters.economicsPayment]
      : []);
  const initialEconomicsZones = Array.isArray(storedFilters.economicsZones)
    ? storedFilters.economicsZones
    : [];
  const initialEconomicsCacheKey = `aso-rep-econ:${repCacheScope}:${economicsReportParams(
    clampFinanceDate(storedFilters.dateFrom || defaults.dateFrom, todayDate),
    clampFinanceDate(storedFilters.dateTo || defaults.dateTo, todayDate),
    initialEconomicsStatuses,
    initialEconomicsPayments,
    initialEconomicsZones,
    '',
  ).toString()}`;

  const [economicsLoading, setEconomicsLoading] = useState(false);
  const [economicsError, setEconomicsError] = useState('');
  const [economics, setEconomics] = useState(() => readStaleCache(initialEconomicsCacheKey) || EMPTY_ECONOMICS);
  const [economicsStatuses, setEconomicsStatuses] = useState(initialEconomicsStatuses);
  const [economicsPayments, setEconomicsPayments] = useState(initialEconomicsPayments);
  const [economicsZones, setEconomicsZones] = useState(initialEconomicsZones);
  const [workZones, setWorkZones] = useState([]);
  const [economicsSearchInput, setEconomicsSearchInput] = useState('');
  const [economicsSearch, setEconomicsSearch] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState(null);
  const [economicsExporting, setEconomicsExporting] = useState(false);

  const [warehouseStockLoading, setWarehouseStockLoading] = useState(false);
  const [warehouseStockError, setWarehouseStockError] = useState('');
  const [warehouseStock, setWarehouseStock] = useState(() => readStaleCache(
    `aso-rep-stock:${repCacheScope}:${storedFilters.monthValue || currentMonthValue()}`,
  ) || EMPTY_WAREHOUSE_STOCK);
  const [warehouseStockSearchInput, setWarehouseStockSearchInput] = useState('');
  const [warehouseStockSearch, setWarehouseStockSearch] = useState('');
  const [warehouseStockHideZero, setWarehouseStockHideZero] = useState(storedFilters.warehouseStockHideZero !== false);
  const [warehouseStockExporting, setWarehouseStockExporting] = useState(false);

  const [rosskoSalesLoading, setRosskoSalesLoading] = useState(false);
  const [rosskoSalesError, setRosskoSalesError] = useState('');
  const [rosskoSales, setRosskoSales] = useState(EMPTY_ROSSKO_SALES);
  const [rosskoSalesSearchInput, setRosskoSalesSearchInput] = useState('');
  const [rosskoSalesSearch, setRosskoSalesSearch] = useState('');
  const [expandedRosskoOrderId, setExpandedRosskoOrderId] = useState(null);
  const [rosskoSalesExporting, setRosskoSalesExporting] = useState(false);

  const [updLoading, setUpdLoading] = useState(false);
  const [updError, setUpdError] = useState('');
  const [updDocs, setUpdDocs] = useState(() => readStaleCache(`aso-rep-upd:${repCacheScope}`) || []);
  const [updYear, setUpdYear] = useState(() => String(new Date().getFullYear()));
  const [updSearch, setUpdSearch] = useState('');
  const [updEditDoc, setUpdEditDoc] = useState(null);
  const [updEditNumber, setUpdEditNumber] = useState('');
  const [updEditDate, setUpdEditDate] = useState('');
  const [updSaving, setUpdSaving] = useState(false);
  const [updFormError, setUpdFormError] = useState('');
  const [updDeleteDoc, setUpdDeleteDoc] = useState(null);
  const [updDeleting, setUpdDeleting] = useState(false);

  const [viewOrder, setViewOrder] = useState(null);
  const [viewOrderLoading, setViewOrderLoading] = useState(false);
  const [viewOrderError, setViewOrderError] = useState('');

  usePersistedPageFilters(REPORTS_FILTERS_KEY, {
    dateFrom,
    dateTo,
    monthValue,
    economicsStatuses,
    economicsPayments,
    economicsZones,
    warehouseStockHideZero,
  });

  useEffect(() => {
    let cancelled = false;
    apiRequest('/autoservice/repair-orders/work-zones-meta')
      .then((data) => {
        if (!cancelled) setWorkZones(Array.isArray(data?.work_zones) ? data.work_zones : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const tabs = useMemo(() => {
    const items = [
      { id: 'economics', label: 'Экономика' },
      { id: 'warehouse-stock', label: 'Остатки на складе' },
      { id: 'upd', label: 'УПД' },
    ];
    if (canSeePayroll) items.splice(2, 0, { id: 'payroll', label: 'Зарплаты' });
    if (canSeeRosskoSales) items.push({ id: 'rossko-sales', label: 'Продажи Росско' });
    return items;
  }, [canSeePayroll, canSeeRosskoSales]);

  const setTab = (next) => {
    if (next === 'payroll' && canSeePayroll) {
      setSearchParams({ tab: 'payroll' });
      return;
    }
    if (next === 'warehouse-stock') {
      setSearchParams({ tab: 'warehouse-stock' });
      return;
    }
    if (next === 'upd') {
      setSearchParams({ tab: 'upd' });
      return;
    }
    if (next === 'rossko-sales' && canSeeRosskoSales) {
      setSearchParams({ tab: 'rossko-sales' });
      return;
    }
    setSearchParams({});
  };

  const debouncedSetEconomicsSearch = useDebouncedCallback((value) => {
    setEconomicsSearch(value.trim());
  }, 300);

  const debouncedSetWarehouseStockSearch = useDebouncedCallback((value) => {
    setWarehouseStockSearch(value.trim());
  }, 300);

  const debouncedSetRosskoSalesSearch = useDebouncedCallback((value) => {
    setRosskoSalesSearch(value.trim());
  }, 300);

  const loadPayroll = useCallback(async () => {
    if (!canSeePayroll) return;
    const parsed = parseMonthValue(monthValue);
    if (!parsed) return;
    setPayrollLoading(true);
    setPayrollError('');
    try {
      const params = new URLSearchParams({ year: String(parsed.year), month: String(parsed.month) });
      const response = await apiRequest(`/autoservice/reports/payroll?${params.toString()}`);
      const nextData = response || { total: 0, employees: [] };
      setPayroll(nextData);
      writeStaleCache(`aso-rep-payroll:${repCacheScope}:${monthValue}`, nextData);
    } catch (e) {
      setPayrollError(e?.message || 'Не удалось загрузить зарплаты');
    } finally {
      setPayrollLoading(false);
    }
  }, [canSeePayroll, monthValue, repCacheScope]);

  const exportPayroll = useCallback(async () => {
    const parsed = parseMonthValue(monthValue);
    if (!parsed) return;
    setPayrollExporting(true);
    try {
      const response = await apiAxios.get('/autoservice/reports/payroll.xlsx', {
        params: { year: parsed.year, month: parsed.month },
        responseType: 'blob',
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `payroll_${parsed.year}_${String(parsed.month).padStart(2, '0')}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setPayrollError(e?.message || 'Не удалось выгрузить Excel');
    } finally {
      setPayrollExporting(false);
    }
  }, [monthValue]);

  const buildEconomicsParams = useCallback(() => economicsReportParams(
    dateFrom,
    dateTo,
    economicsStatuses,
    economicsPayments,
    economicsZones,
    economicsSearch,
  ), [dateFrom, dateTo, economicsStatuses, economicsPayments, economicsZones, economicsSearch]);

  const loadEconomics = useCallback(async () => {
    setEconomicsLoading(true);
    setEconomicsError('');
    try {
      const params = buildEconomicsParams();
      const response = await apiRequest(`/autoservice/reports/order-economics?${params.toString()}`);
      const nextData = response || EMPTY_ECONOMICS;
      setEconomics(nextData);
      writeStaleCache(`aso-rep-econ:${repCacheScope}:${params.toString()}`, nextData);
    } catch (e) {
      setEconomicsError(e?.message || 'Не удалось загрузить отчёт');
    } finally {
      setEconomicsLoading(false);
    }
  }, [buildEconomicsParams, repCacheScope]);

  const exportEconomics = useCallback(async () => {
    setEconomicsExporting(true);
    try {
      const response = await apiAxios.get('/autoservice/reports/order-economics.xlsx', {
        params: buildEconomicsParams(),
        responseType: 'blob',
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `order_economics_${dateFrom}_${dateTo}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setEconomicsError(e?.message || 'Не удалось выгрузить Excel');
    } finally {
      setEconomicsExporting(false);
    }
  }, [dateFrom, dateTo, buildEconomicsParams]);

  const loadWarehouseStock = useCallback(async () => {
    const parsed = parseMonthValue(monthValue);
    if (!parsed) return;
    setWarehouseStockLoading(true);
    setWarehouseStockError('');
    try {
      const params = new URLSearchParams({
        year: String(parsed.year),
        month: String(parsed.month),
        hide_zero: warehouseStockHideZero ? 'true' : 'false',
      });
      if (warehouseStockSearch) params.set('q', warehouseStockSearch);
      const response = await apiRequest(`/autoservice/reports/warehouse-stock?${params.toString()}`);
      const nextData = response || EMPTY_WAREHOUSE_STOCK;
      setWarehouseStock(nextData);
      writeStaleCache(`aso-rep-stock:${repCacheScope}:${monthValue}`, nextData);
    } catch (e) {
      setWarehouseStockError(e?.message || 'Не удалось загрузить остатки');
    } finally {
      setWarehouseStockLoading(false);
    }
  }, [monthValue, warehouseStockHideZero, warehouseStockSearch, repCacheScope]);

  const exportWarehouseStock = useCallback(async () => {
    const parsed = parseMonthValue(monthValue);
    if (!parsed) return;
    setWarehouseStockExporting(true);
    try {
      const params = {
        year: parsed.year,
        month: parsed.month,
        hide_zero: warehouseStockHideZero,
      };
      if (warehouseStockSearch) params.q = warehouseStockSearch;
      const response = await apiAxios.get('/autoservice/reports/warehouse-stock.xlsx', {
        params,
        responseType: 'blob',
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `warehouse_stock_${parsed.year}_${String(parsed.month).padStart(2, '0')}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setWarehouseStockError(e?.message || 'Не удалось выгрузить Excel');
    } finally {
      setWarehouseStockExporting(false);
    }
  }, [monthValue, warehouseStockHideZero, warehouseStockSearch]);

  const loadRosskoSales = useCallback(async () => {
    if (!canSeeRosskoSales) return;
    setRosskoSalesLoading(true);
    setRosskoSalesError('');
    try {
      const params = new URLSearchParams({ date_from: dateFrom, date_to: dateTo });
      if (rosskoSalesSearch) params.set('q', rosskoSalesSearch);
      const response = await apiRequest(`/autoservice/reports/rossko-sales?${params.toString()}`);
      setRosskoSales(response || EMPTY_ROSSKO_SALES);
    } catch (e) {
      setRosskoSalesError(e?.message || 'Не удалось загрузить отчёт');
      setRosskoSales(EMPTY_ROSSKO_SALES);
    } finally {
      setRosskoSalesLoading(false);
    }
  }, [canSeeRosskoSales, dateFrom, dateTo, rosskoSalesSearch]);

  const exportRosskoSales = useCallback(async () => {
    setRosskoSalesExporting(true);
    try {
      const params = { date_from: dateFrom, date_to: dateTo };
      if (rosskoSalesSearch) params.q = rosskoSalesSearch;
      const response = await apiAxios.get('/autoservice/reports/rossko-sales.xlsx', {
        params,
        responseType: 'blob',
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `rossko_sales_${dateFrom}_${dateTo}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      setRosskoSalesError(e?.message || 'Не удалось выгрузить Excel');
    } finally {
      setRosskoSalesExporting(false);
    }
  }, [dateFrom, dateTo, rosskoSalesSearch]);

  const loadUpd = useCallback(async () => {
    setUpdLoading(true);
    setUpdError('');
    try {
      const data = await apiRequest('/autoservice/upd-documents');
      const nextData = Array.isArray(data) ? data : [];
      setUpdDocs(nextData);
      writeStaleCache(`aso-rep-upd:${repCacheScope}`, nextData);
    } catch (e) {
      setUpdError(e?.message || 'Не удалось загрузить УПД');
    } finally {
      setUpdLoading(false);
    }
  }, [repCacheScope]);

  const openUpdEdit = useCallback((doc) => {
    setUpdEditDoc(doc);
    setUpdEditNumber(String(doc.number ?? ''));
    setUpdEditDate(doc.doc_date ? String(doc.doc_date).slice(0, 10) : '');
    setUpdFormError('');
  }, []);

  const closeUpdEdit = useCallback(() => {
    if (updSaving) return;
    setUpdEditDoc(null);
    setUpdFormError('');
  }, [updSaving]);

  const saveUpdEdit = useCallback(async () => {
    if (!updEditDoc) return;
    const number = parseInt(String(updEditNumber).trim(), 10);
    if (!Number.isFinite(number) || number < 1) {
      setUpdFormError('Укажите корректный номер УПД');
      return;
    }
    if (!updEditDate) {
      setUpdFormError('Укажите дату УПД');
      return;
    }
    setUpdSaving(true);
    setUpdFormError('');
    try {
      const updated = await apiRequest(`/autoservice/upd-documents/${updEditDoc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ number, doc_date: updEditDate }),
      });
      setUpdDocs((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setUpdEditDoc(null);
    } catch (e) {
      setUpdFormError(e?.message || 'Не удалось сохранить УПД');
    } finally {
      setUpdSaving(false);
    }
  }, [updEditDoc, updEditNumber, updEditDate]);

  const openUpdPrint = useCallback((doc) => {
    if (!doc?.repair_order_id) return;
    window.open(
      `/autoservice/orders/${doc.repair_order_id}/print/upd?updId=${doc.id}`,
      '_blank',
      'noopener',
    );
  }, []);

  const handleUpdDelete = useCallback(async () => {
    if (!updDeleteDoc || updDeleting) return;
    setUpdDeleting(true);
    try {
      await apiRequest(`/autoservice/upd-documents/${updDeleteDoc.id}`, { method: 'DELETE' });
      setUpdDocs((prev) => prev.filter((d) => d.id !== updDeleteDoc.id));
      setUpdDeleteDoc(null);
      setUpdEditDoc(null);
    } catch (e) {
      setUpdError(e?.message || 'Не удалось удалить УПД');
      setUpdDeleteDoc(null);
    } finally {
      setUpdDeleting(false);
    }
  }, [updDeleteDoc, updDeleting]);

  const openOrderView = useCallback(async (orderId) => {
    setViewOrderLoading(true);
    setViewOrder(null);
    setViewOrderError('');
    try {
      const data = await apiRequest(`/autoservice/repair-orders/${orderId}`);
      setViewOrder(data);
    } catch (e) {
      setViewOrderError(e?.message || 'Не удалось загрузить заказ-наряд');
    } finally {
      setViewOrderLoading(false);
    }
  }, []);

  const handleOrderUpdated = useCallback((updated) => {
    setViewOrder(updated);
    if (tab === 'economics') {
      loadEconomics();
    }
  }, [tab, loadEconomics]);

  useEffect(() => {
    if (tab === 'payroll') {
      setExpandedEmployeeId(null);
      loadPayroll();
    }
  }, [tab, loadPayroll]);

  useEffect(() => {
    if (tab === 'economics') {
      setExpandedOrderId(null);
      loadEconomics();
    }
  }, [tab, loadEconomics]);

  useEffect(() => {
    if (tab === 'warehouse-stock') {
      loadWarehouseStock();
    }
  }, [tab, loadWarehouseStock]);

  useEffect(() => {
    if (tab === 'rossko-sales') {
      setExpandedRosskoOrderId(null);
      loadRosskoSales();
    }
  }, [tab, loadRosskoSales]);

  useEffect(() => {
    if (tab === 'upd') {
      loadUpd();
    }
  }, [tab, loadUpd]);

  useEffect(() => {
    debouncedSetEconomicsSearch(economicsSearchInput);
  }, [economicsSearchInput, debouncedSetEconomicsSearch]);

  useEffect(() => {
    debouncedSetWarehouseStockSearch(warehouseStockSearchInput);
  }, [warehouseStockSearchInput, debouncedSetWarehouseStockSearch]);

  useEffect(() => {
    debouncedSetRosskoSalesSearch(rosskoSalesSearchInput);
  }, [rosskoSalesSearchInput, debouncedSetRosskoSalesSearch]);

  useEffect(() => {
    if (requestedTab === 'payroll' && !canSeePayroll) {
      setSearchParams({}, { replace: true });
    }
  }, [requestedTab, canSeePayroll, setSearchParams]);

  useEffect(() => {
    if (requestedTab === 'rossko-sales' && !canSeeRosskoSales) {
      setSearchParams({}, { replace: true });
    }
  }, [requestedTab, canSeeRosskoSales, setSearchParams]);

  useEffect(() => {
    const onPullRefresh = (event) => {
      if (event.detail?.pathname !== '/autoservice/reports') return;
      if (tab === 'payroll') loadPayroll();
      else if (tab === 'economics') loadEconomics();
      else if (tab === 'warehouse-stock') loadWarehouseStock();
      else if (tab === 'rossko-sales') loadRosskoSales();
      else if (tab === 'upd') loadUpd();
    };
    window.addEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
    return () => window.removeEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
  }, [tab, loadPayroll, loadEconomics, loadWarehouseStock, loadRosskoSales, loadUpd]);

  const payrollRows = payroll.employees || [];
  const economicsItems = economics.items || [];
  const economicsSummary = economics.summary || EMPTY_ECONOMICS.summary;
  const warehouseStockItems = warehouseStock.items || [];
  const warehouseStockSummary = warehouseStock.summary || EMPTY_WAREHOUSE_STOCK.summary;
  const rosskoSalesItems = rosskoSales.items || [];
  const rosskoSalesSummary = rosskoSales.summary || EMPTY_ROSSKO_SALES.summary;

  const updYears = useMemo(() => {
    const years = new Set(updDocs.map((d) => d.year).filter(Boolean));
    years.add(new Date().getFullYear());
    return [...years].sort((a, b) => b - a);
  }, [updDocs]);

  const filteredUpdDocs = useMemo(() => {
    const term = updSearch.trim().toLowerCase();
    return updDocs.filter((doc) => {
      if (updYear && String(doc.year) !== updYear) return false;
      if (!term) return true;
      return [doc.number, doc.order_number, doc.buyer_name]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [updDocs, updYear, updSearch]);

  const updTotalSum = useMemo(
    () => filteredUpdDocs.reduce((sum, doc) => sum + (Number(doc.total_amount) || 0), 0),
    [filteredUpdDocs],
  );

  const toggleEmployeeExpand = (employeeId) => {
    setExpandedEmployeeId((prev) => (prev === employeeId ? null : employeeId));
  };

  const toggleOrderExpand = (orderId) => {
    setExpandedOrderId((prev) => (prev === orderId ? null : orderId));
  };

  const toggleRosskoOrderExpand = (orderId) => {
    setExpandedRosskoOrderId((prev) => (prev === orderId ? null : orderId));
  };

  const toggleFilters = () => setFiltersOpen((prev) => !prev);

  const payrollOrderCount = payrollRows.reduce((sum, row) => sum + Number(row.completed_orders || 0), 0);

  return (
    <div className="min-w-0 space-y-6 lg:mt-5">
      <PageHeader
        className="mb-0"
        title="Отчёты"
        subtitle=""
        action={
          tab === 'payroll' ? (
            <div className="text-right">
              {payrollLoading ? (
                <Skeleton className="ml-auto h-8 w-24" />
              ) : (
                <>
                  <p className="text-2xl font-bold tabular-nums leading-none text-ink">
                    {formatFinanceCurrency(payroll.total)}
                  </p>
                </>
              )}
            </div>
          ) : tab === 'economics' ? (
            <div className="text-right">
              {economicsLoading ? (
                <Skeleton className="ml-auto h-8 w-24" />
              ) : (
                <>
                  <p className="text-2xl font-bold tabular-nums leading-none text-ink">
                    {formatFinanceCurrency(economicsSummary.net_profit)}
                  </p>
                </>
              )}
            </div>
          ) : tab === 'warehouse-stock' ? (
            <div className="text-right">
              {warehouseStockLoading ? (
                <Skeleton className="ml-auto h-8 w-24" />
              ) : (
                <>
                  <p className="text-2xl font-bold tabular-nums leading-none text-ink">
                    {formatAutoserviceWarehouseMoney(warehouseStockSummary.closing_value)}
                  </p>
                  <p className="mt-1.5 text-xs text-ink-muted sm:text-sm">
                    {warehouseStockSummary.positions ?? 0} позиций на конец месяца
                  </p>
                </>
              )}
            </div>
          ) : tab === 'rossko-sales' ? (
            <div className="text-right">
              {rosskoSalesLoading ? (
                <Skeleton className="ml-auto h-8 w-24" />
              ) : (
                <>
                  <p className="text-2xl font-bold tabular-nums leading-none text-ink">
                    {formatFinanceCurrency(rosskoSalesSummary.organization_income)}
                  </p>
                </>
              )}
            </div>
          ) : tab === 'upd' ? (
            <div className="text-right">
              {updLoading && !updDocs.length ? (
                <Skeleton className="ml-auto h-8 w-24" />
              ) : (
                <>
                  <p className="text-2xl font-bold tabular-nums leading-none text-ink">
                    {formatFinanceCurrency(updTotalSum)}
                  </p>
                  <p className="mt-1.5 text-xs text-ink-muted sm:text-sm">
                    {filteredUpdDocs.length} док. за {updYear || 'все годы'}
                  </p>
                </>
              )}
            </div>
          ) : null
        }
      />

      <UnderlineTabs ariaLabel="Вкладки отчётов" gapClassName="gap-5 sm:gap-6" tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'payroll' ? (
        <>
          <ReportsToolbar>
            <ReportsToolbarSlot>
              <MonthPickerField
                value={monthValue}
                onChange={(e) => setMonthValue(e.target.value || currentMonthValue())}
                className={warehousePillControlClass}
              />
            </ReportsToolbarSlot>
            <ReportsExportButton
              onClick={exportPayroll}
              busy={payrollExporting}
              disabled={payrollExporting || payrollLoading}
            />
          </ReportsToolbar>

          {payrollError ? (
            <div className="rounded-sg bg-danger-50 px-4 py-3 text-sm text-danger-700">{payrollError}</div>
          ) : null}

          {viewOrderError ? (
            <div className="rounded-sg bg-danger-50 px-4 py-3 text-sm text-danger-700">{viewOrderError}</div>
          ) : null}

          {payrollLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {!payrollRows.length ? (
                  <p className={`${warehouseEmptyShellClass} text-sm text-ink-muted`}>
                    Нет сотрудников для отчёта
                  </p>
                ) : (
                  <>
                    {payrollRows.map((row) => {
                      const isExpanded = expandedEmployeeId === row.employee_id;
                      const orders = row.orders || [];
                      return (
                        <div key={row.employee_id} className="border-b border-line pb-3">
                          <button
                            type="button"
                            className="flex w-full items-start gap-2 text-left"
                            aria-expanded={isExpanded}
                            onClick={() => toggleEmployeeExpand(row.employee_id)}
                          >
                            <ExpandChevron expanded={isExpanded} className="mt-0.5 h-4 w-4" />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-3">
                                <span className="text-sm font-semibold text-ink">{row.name}</span>
                                <span className="shrink-0 text-sm font-medium tabular-nums text-ink">
                                  {formatFinanceCurrency(row.total)}
                                </span>
                              </span>
                              <span className="mt-1 block text-xs text-ink-muted">
                                {row.completed_orders} заказ-наряд{row.completed_orders === 1 ? '' : row.completed_orders >= 2 && row.completed_orders <= 4 ? 'а' : 'ов'}
                              </span>
                              <span className="mt-0.5 block text-xs text-ink-muted">
                                Выдано {formatFinanceCurrency(row.paid)} · Остаток {formatFinanceCurrency(row.remaining)}
                              </span>
                            </span>
                          </button>
                          {isExpanded ? (
                            <div className="mt-3 space-y-3 pl-2">
                              {!orders.length ? (
                                <p className="text-sm text-ink-muted">Нет начислений по заказ-нарядам</p>
                              ) : (
                                orders.map((order) => (
                                  <div key={order.order_id} className="space-y-1 rounded-sg-sm bg-surface-muted px-3 py-2">
                                    <ReportField label="Заказ-наряд">
                                      <RepairOrderLink
                                        orderId={order.order_id}
                                        orderNumber={order.order_number}
                                        onOpen={openOrderView}
                                      />
                                    </ReportField>
                                    <ReportField label="Дата конца">{formatServerDate(order.end_at)}</ReportField>
                                    <ReportField label="Автомобиль">{vehicleLabel(order.vehicle)}</ReportField>
                                    <ReportField label="Сумма">{formatFinanceCurrency(order.amount)}</ReportField>
                                  </div>
                                ))
                              )}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                    <div className="border-t border-line pt-3">
                      <ReportField label="Сумма">{formatFinanceCurrency(payroll.total)}</ReportField>
                      <ReportField label="Выдано">{formatFinanceCurrency(payroll.total_paid)}</ReportField>
                      <ReportField label="Остаток">{formatFinanceCurrency(payroll.total_remaining)}</ReportField>
                    </div>
                  </>
                )}
              </div>
              <div className="hidden md:block">
                {!payrollRows.length ? (
                  <EmptyState illustration="empty" title="Нет данных" description="За этот месяц начислений по заказ-нарядам нет." />
                ) : (
                  <div className={autoserviceListTableWrapClass}>
                    <table className={autoserviceListTableClass}>
                      <thead>
                        <tr className={autoserviceListTheadRowClass}>
                          <th className={`w-10 ${autoserviceListThClass}`} aria-hidden="true" />
                          <th className={`min-w-0 ${autoserviceListThClass}`}>Сотрудник</th>
                          <th className={`w-32 whitespace-nowrap ${autoserviceListThRightClass}`}>Заказ-наряды</th>
                          <th className={`w-32 whitespace-nowrap ${autoserviceListThRightClass}`}>Сумма</th>
                          <th className={`w-32 whitespace-nowrap ${autoserviceListThRightClass}`}>Выдано</th>
                          <th className={`w-32 whitespace-nowrap ${autoserviceListThRightClass}`}>Остаток</th>
                        </tr>
                      </thead>
                      <tbody className={autoserviceListTbodyClass}>
                        {payrollRows.map((row) => {
                          const isExpanded = expandedEmployeeId === row.employee_id;
                          const orders = row.orders || [];
                          return (
                            <Fragment key={row.employee_id}>
                              <tr
                                className={autoserviceListTrClickableClass}
                                onClick={() => toggleEmployeeExpand(row.employee_id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    toggleEmployeeExpand(row.employee_id);
                                  }
                                }}
                                tabIndex={0}
                                role="button"
                                aria-expanded={isExpanded}
                                aria-label={`${row.name}, ${formatFinanceCurrency(row.total)}`}
                              >
                                <td className={autoserviceListTdClass}>
                                  <ExpandChevron expanded={isExpanded} />
                                </td>
                                <td className={autoserviceListTdClass}>
                                  <div className="font-semibold text-ink">{row.name}</div>
                                </td>
                                <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums text-ink-muted`}>{row.completed_orders}</td>
                                <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>{formatFinanceCurrency(row.total)}</td>
                                <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums`}>{formatFinanceCurrency(row.paid)}</td>
                                <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>{formatFinanceCurrency(row.remaining)}</td>
                              </tr>
                              {isExpanded ? (
                                <tr>
                                  <td colSpan={6} className="bg-surface-muted/40 px-4 py-3">
                                    {!orders.length ? (
                                      <p className="text-sm text-ink-muted">Нет начислений по заказ-нарядам</p>
                                    ) : (
                                      <table className={autoserviceListTableClass}>
                                        <thead>
                                          <tr className={autoserviceListTheadRowClass}>
                                            <th className={`min-w-0 ${autoserviceListThClass}`}>Номер заказ-наряда</th>
                                            <th className={`w-28 whitespace-nowrap ${autoserviceListThClass}`}>Дата конца</th>
                                            <th className={`min-w-0 ${autoserviceListThClass}`}>Автомобиль</th>
                                            <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Сумма</th>
                                          </tr>
                                        </thead>
                                        <tbody className={autoserviceListTbodyClass}>
                                          {orders.map((order) => (
                                            <tr key={order.order_id} className={autoserviceListTrClass}>
                                              <td className={autoserviceListTdClass}>
                                                <RepairOrderLink
                                                  orderId={order.order_id}
                                                  orderNumber={order.order_number}
                                                  onOpen={openOrderView}
                                                />
                                              </td>
                                              <td className={`w-28 whitespace-nowrap ${autoserviceListTdClass} tabular-nums text-ink-muted`}>
                                                {formatServerDate(order.end_at)}
                                              </td>
                                              <td className={autoserviceListTdClass}>
                                                <div className="w-0 min-w-full truncate text-ink-muted">{vehicleLabel(order.vehicle)}</div>
                                              </td>
                                              <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>
                                                {formatFinanceCurrency(order.amount)}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    )}
                                  </td>
                                </tr>
                              ) : null}
                            </Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t border-line">
                        <tr className={autoserviceListTrClass}>
                          <td className={autoserviceListTdClass} />
                          <td className={autoserviceListTdClass}>
                            <span className="font-semibold text-ink">Итого</span>
                          </td>
                          <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>{payrollOrderCount}</td>
                          <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>
                            {formatFinanceCurrency(payroll.total)}
                          </td>
                          <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>
                            {formatFinanceCurrency(payroll.total_paid)}
                          </td>
                          <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>
                            {formatFinanceCurrency(payroll.total_remaining)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      ) : tab === 'economics' ? (
        <>
          <div className="space-y-4">
            <ReportsToolbar>
              <ReportsToolbarSlot>
                <AutoserviceLiveSearchField
                  value={economicsSearchInput}
                  onChange={setEconomicsSearchInput}
                  placeholder="Номер, клиент, авто, VIN, госномер"
                  ariaLabel="Поиск заказ-нарядов"
                />
              </ReportsToolbarSlot>
              <ReportsFiltersButton open={filtersOpen} onToggle={toggleFilters} />
              <ReportsExportButton
                onClick={exportEconomics}
                busy={economicsExporting}
                disabled={economicsExporting || economicsLoading}
              />
            </ReportsToolbar>

            {filtersOpen ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block min-w-0">
                    <span className="mt-1.5 mb-1.5 block text-xs font-medium text-ink-muted">Период с</span>
                    <input
                      type="date"
                      value={dateFrom}
                      max={dateTo < todayDate ? dateTo : todayDate}
                      onChange={(e) => {
                        const next = clampFinanceDate(e.target.value, todayDate);
                        setDateFrom(next);
                        if (next > dateTo) setDateTo(next);
                      }}
                      className={warehousePillControlClass}
                    />
                  </label>
                  <label className="block min-w-0">
                    <span className="mt-1.5 mb-1.5 block text-xs font-medium text-ink-muted">Период по</span>
                    <input
                      type="date"
                      value={dateTo}
                      min={dateFrom}
                      max={todayDate}
                      onChange={(e) => {
                        const next = clampFinanceDate(e.target.value, todayDate);
                        setDateTo(next);
                        if (next < dateFrom) setDateFrom(next);
                      }}
                      className={warehousePillControlClass}
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-44 min-w-0">
                    <span className="mb-1.5 block text-xs font-medium text-ink-muted">Статус</span>
                    <PillMultiSelect
                      values={economicsStatuses}
                      onChange={setEconomicsStatuses}
                      options={ECONOMICS_STATUS_OPTIONS}
                      placeholder="Все статусы"
                      ariaLabel="Фильтр по статусу"
                    />
                  </div>
                  <div className="w-44 min-w-0">
                    <span className="mb-1.5 block text-xs font-medium text-ink-muted">Рабочая зона</span>
                    <PillMultiSelect
                      values={economicsZones}
                      onChange={setEconomicsZones}
                      options={buildOrderZoneFilterOptions(workZones)}
                      placeholder="Все зоны"
                      ariaLabel="Фильтр по рабочей зоне"
                    />
                  </div>
                  <div className="w-44 min-w-0">
                    <span className="mb-1.5 block text-xs font-medium text-ink-muted">Оплата</span>
                    <PillMultiSelect
                      values={economicsPayments}
                      onChange={setEconomicsPayments}
                      options={ECONOMICS_PAYMENT_OPTIONS}
                      placeholder="Любая оплата"
                      ariaLabel="Фильтр по статусу оплаты"
                    />
                  </div>
                  {economicsStatuses.length > 0 || economicsPayments.length > 0 || economicsZones.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEconomicsStatuses([]);
                        setEconomicsPayments([]);
                        setEconomicsZones([]);
                      }}
                      className={`${warehousePillButtonClass} shrink-0 text-ink-muted`}
                    >
                      Сбросить
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}

            <p className="text-sm text-ink-muted">
              {economicsSummary.count ?? 0} заказ-наряд{economicsSummary.count === 1 ? '' : economicsSummary.count >= 2 && economicsSummary.count <= 4 ? 'а' : 'ов'} за период по дате окончания
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { label: 'Выручка', value: economicsSummary.revenue, tone: 'brand' },
              { label: 'Себестоимость', value: economicsSummary.parts_cost, tone: 'accent' },
              { label: 'Зарплата', value: economicsSummary.payroll_total, tone: 'warning' },
              { label: 'Чистая прибыль', value: economicsSummary.net_profit, tone: 'success' },
              { label: 'Дебит', value: economicsSummary.debt_amount, tone: 'danger' },
            ].map((item) => (
              <div
                key={item.label}
                className={`rounded-sg-lg p-4 ring-1 ring-line/80 ${SUMMARY_TONES[item.tone]}`}
              >
                <p className="text-xs font-medium opacity-80">{item.label}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {economicsLoading ? '…' : formatFinanceCurrency(item.value)}
                </p>
              </div>
            ))}
          </div>

          {economicsError ? (
            <div className="rounded-sg bg-danger-50 px-4 py-3 text-sm text-danger-700">{economicsError}</div>
          ) : null}

          {viewOrderError ? (
            <div className="rounded-sg bg-danger-50 px-4 py-3 text-sm text-danger-700">{viewOrderError}</div>
          ) : null}

          {economicsLoading && !economicsItems.length ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : !economicsItems.length ? (
            <EmptyState
              illustration="empty"
              title="Нет заказ-нарядов"
              description="За выбранный период и фильтры заказ-нарядов не найдено."
            />
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {economicsItems.map((row) => {
                  const isExpanded = expandedOrderId === row.order_id;
                  return (
                    <div
                      key={row.order_id}
                      className="cursor-pointer rounded-sg-lg bg-surface p-4 ring-1 ring-line/80 transition hover:bg-surface-muted/80"
                      onClick={() => toggleOrderExpand(row.order_id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleOrderExpand(row.order_id);
                        }
                      }}
                      tabIndex={0}
                      role="button"
                      aria-expanded={isExpanded}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <ExpandChevron expanded={isExpanded} className="h-4 w-4" />
                            <RepairOrderLink
                              orderId={row.order_id}
                              orderNumber={row.order_number}
                              onOpen={openOrderView}
                            />
                            <OrderStatusBadge status={row.status} />
                            {row.is_preliminary ? (
                              <span className="rounded-full bg-warning-50 px-2 py-0.5 text-xs font-medium text-warning-700 ring-1 ring-inset ring-warning-100">
                                Предварительный расчёт
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-sm">
                            <span className="text-ink">{row.client_name || '—'}</span>
                            <span className="mx-1 text-ink-muted">·</span>
                            <span className="text-ink-muted">{vehicleLabel(row.vehicle)}</span>
                            <span className="mx-1 text-ink-muted">·</span>
                            <span className="text-ink-faint">
                              {(row.report_date || row.scheduled_at) ? formatWallClockDateTime(row.report_date || row.scheduled_at) : '—'}
                            </span>
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-lg font-semibold tabular-nums text-ink">
                            {formatFinanceCurrency(row.grand_total)}
                          </p>
                          <p className={`mt-1 text-xs font-medium ${row.payment_status === 'unpaid' ? 'text-danger-600' : 'text-ink-muted'}`}>
                            {PAYMENT_STATUS_LABELS[row.payment_status] || row.payment_status}
                            {Number(row.remaining_amount) > 0 ? ` · ${formatFinanceCurrency(row.remaining_amount)}` : ''}
                          </p>
                        </div>
                      </div>
                      {isExpanded ? (
                        <div className="mt-3 space-y-2 border-t border-line-soft pt-3">
                          <ReportField label="Сумма заказа">{formatFinanceCurrency(row.grand_total)}</ReportField>
                          <ReportField label="Себестоимость запчастей">{formatFinanceCurrency(row.parts_cost)}</ReportField>
                          <ReportField label="Зарплата мастеру">{formatFinanceCurrency(row.payroll_total)}</ReportField>
                          <ReportField label="Чистая прибыль">{formatFinanceCurrency(row.net_profit)}</ReportField>
                          <ReportField label="Оплачено">{formatFinanceCurrency(row.paid_amount)}</ReportField>
                          <ReportField label="Дебит">{formatFinanceCurrency(row.remaining_amount)}</ReportField>
                          <ReportField label="Статус">
                            {REPAIR_ORDER_STATUS_LABELS[row.status] || row.status}
                          </ReportField>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className={autoserviceListTableWrapClass}>
                <table className={autoserviceListTableClass}>
                  <thead>
                    <tr className={autoserviceListTheadRowClass}>
                      <th className={`w-10 ${autoserviceListThClass}`} aria-hidden="true" />
                      <th className={`w-20 ${autoserviceListThClass}`}>Заказ</th>
                      <th className={`w-56 ${autoserviceListThClass}`}>Клиент</th>
                      <th className={`min-w-0 ${autoserviceListThClass}`}>Автомобиль</th>
                      <th className={`w-20 whitespace-nowrap ${autoserviceListThClass}`}>Дата</th>
                      <th className={`w-28 whitespace-nowrap ${autoserviceListThRightClass}`}>Сумма</th>
                      <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Запчасти</th>
                      <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Зарплата</th>
                      <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Прибыль</th>
                      <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Дебит</th>
                      <th className={`w-32 ${autoserviceListThClass}`}>Статус</th>
                    </tr>
                  </thead>
                  <tbody className={autoserviceListTbodyClass}>
                    {economicsItems.map((row) => {
                      const isExpanded = expandedOrderId === row.order_id;
                      return (
                        <Fragment key={row.order_id}>
                          <tr
                            className={autoserviceListTrClickableClass}
                            onClick={() => toggleOrderExpand(row.order_id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleOrderExpand(row.order_id);
                              }
                            }}
                            tabIndex={0}
                            role="button"
                            aria-expanded={isExpanded}
                            aria-label={`№${row.order_number}, ${formatFinanceCurrency(row.grand_total)}`}
                          >
                            <td className={autoserviceListTdClass}>
                              <ExpandChevron expanded={isExpanded} />
                            </td>
                            <td className={autoserviceListTdClass}>
                              <RepairOrderLink
                                orderId={row.order_id}
                                orderNumber={row.order_number}
                                onOpen={openOrderView}
                              />
                            </td>
                            <td className={autoserviceListTdClass}>
                              <div className="w-0 min-w-full truncate text-ink">{row.client_name || '—'}</div>
                            </td>
                            <td className={autoserviceListTdClass}>
                              <div className="w-0 min-w-full truncate text-ink-muted">{vehicleLabel(row.vehicle)}</div>
                            </td>
                            <td className={`w-20 whitespace-nowrap ${autoserviceListTdClass} tabular-nums text-ink-muted`}>
                              {(row.report_date || row.scheduled_at) ? formatServerDate(row.report_date || row.scheduled_at) : '—'}
                            </td>
                            <td className={`w-28 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>
                              {formatFinanceCurrency(row.grand_total)}
                            </td>
                            <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums text-ink-muted`}>
                              {formatFinanceCurrency(row.parts_cost)}
                            </td>
                            <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums text-ink-muted`}>
                              {formatFinanceCurrency(row.payroll_total)}
                            </td>
                            <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>
                              {formatFinanceCurrency(row.net_profit)}
                            </td>
                            <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums ${Number(row.remaining_amount) > 0 ? 'text-danger-600' : 'text-ink-muted'}`}>
                              {formatFinanceCurrency(row.remaining_amount)}
                            </td>
                            <td className={`w-32 !py-1 ${autoserviceListTdClass}`}>
                              <OrderStatusBadge status={row.status} />
                            </td>
                          </tr>
                          {isExpanded ? (
                            <tr>
                              <td colSpan={11} className="bg-surface-muted/40 px-4 py-3">
                                <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 xl:grid-cols-6">
                                  <EconomicsDetail label="Телефон">{row.client_phone || '—'}</EconomicsDetail>
                                  <EconomicsDetail label="Оплата">
                                    {PAYMENT_STATUS_LABELS[row.payment_status] || row.payment_status}
                                  </EconomicsDetail>
                                  <EconomicsDetail label="Оплачено">
                                    {formatFinanceCurrency(row.paid_amount)}
                                  </EconomicsDetail>
                                  <EconomicsDetail label="Работ">{row.works_count}</EconomicsDetail>
                                  <EconomicsDetail label="Позиции запчастей">{row.shop_parts_count}</EconomicsDetail>
                                  <EconomicsDetail label="Расчёт">
                                    {row.is_preliminary ? 'Предварительный' : 'Фактический'}
                                  </EconomicsDetail>
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      ) : tab === 'warehouse-stock' ? (
        <>
          <div className="space-y-4">
            <ReportsToolbar>
              <ReportsToolbarSlot>
                <AutoserviceLiveSearchField
                  value={warehouseStockSearchInput}
                  onChange={setWarehouseStockSearchInput}
                  placeholder="Бренд, артикул, наименование"
                  ariaLabel="Поиск складских остатков"
                />
              </ReportsToolbarSlot>
              <ReportsFiltersButton open={filtersOpen} onToggle={toggleFilters} />
              <ReportsExportButton
                onClick={exportWarehouseStock}
                busy={warehouseStockExporting}
                disabled={warehouseStockExporting || warehouseStockLoading}
              />
            </ReportsToolbar>

            {filtersOpen ? (
              <>
                <MonthPickerField
                  value={monthValue}
                  onChange={(e) => setMonthValue(e.target.value || currentMonthValue())}
                  className={warehousePillControlClass}
                />
                <label className="inline-flex items-center gap-2 text-sm text-ink-soft">
                  <input
                    type="checkbox"
                    checked={warehouseStockHideZero}
                    onChange={(e) => setWarehouseStockHideZero(e.target.checked)}
                    className="rounded border-line-strong text-brand-600 focus:ring-brand-500"
                  />
                  Скрыть нулевые остатки
                </label>
              </>
            ) : null}

            <p className="text-sm text-ink-muted">
              {warehouseStockItems.length} позиц{warehouseStockItems.length === 1 ? 'ия' : warehouseStockItems.length >= 2 && warehouseStockItems.length <= 4 ? 'ии' : 'ий'}
              {warehouseStock.as_of ? ` · на ${warehouseStock.as_of}` : ''}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Позиций с остатком', value: warehouseStockSummary.positions },
              { label: 'Приход за месяц', value: warehouseStockSummary.received_qty },
              { label: 'Расход за месяц', value: warehouseStockSummary.expensed_qty },
              { label: 'Сумма на начало', value: formatAutoserviceWarehouseMoney(warehouseStockSummary.opening_value) },
            ].map((item) => (
              <div key={item.label} className="rounded-sg-lg border border-line bg-surface px-4 py-3">
                <p className="text-xs text-ink-muted">{item.label}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
                  {warehouseStockLoading ? '…' : item.value}
                </p>
              </div>
            ))}
          </div>

          {warehouseStockError ? (
            <div className="rounded-sg bg-danger-50 px-4 py-3 text-sm text-danger-700">{warehouseStockError}</div>
          ) : null}

          {warehouseStockLoading && !warehouseStockItems.length ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : !warehouseStockItems.length ? (
            <EmptyState
              illustration="empty"
              title="Нет данных"
              description="За выбранный месяц позиций с остатком не найдено."
            />
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {warehouseStockItems.map((row) => {
                  const { primary, secondary } = warehouseStockNameParts(row);
                  return (
                    <div key={row.id} className="rounded-sg-lg border border-line bg-surface px-3 py-3">
                      <p className="text-sm font-semibold text-ink">{primary}</p>
                      {secondary ? <p className="mt-0.5 text-xs text-ink-muted">{secondary}</p> : null}
                      <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                        <ReportField label="Остаток">{row.closing_qty} {formatShopPartUnit(row.unit)}</ReportField>
                        <ReportField label="Сумма">{formatAutoserviceWarehouseMoney(row.stock_amount)}</ReportField>
                        {warehouseStock.is_current_month ? (
                          <>
                            <ReportField label="Резерв">{row.reserved_qty ?? '—'}</ReportField>
                            <ReportField label="Доступно">{row.available_qty ?? '—'}</ReportField>
                          </>
                        ) : null}
                        <ReportField label="Приход">{row.received_qty}</ReportField>
                        <ReportField label="Расход">{row.expensed_qty}</ReportField>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className={autoserviceListTableWrapClass}>
                <table className={autoserviceListTableClass}>
                  <thead>
                    <tr className={autoserviceListTheadRowClass}>
                      <th className={`min-w-0 ${autoserviceListThClass}`}>Наименование</th>
                      <th className={`w-20 ${autoserviceListThClass}`}>Ед.</th>
                      <th className={`w-32 whitespace-nowrap ${autoserviceListThRightClass}`}>Остаток на конец</th>
                      {warehouseStock.is_current_month ? (
                        <>
                          <th className={`w-20 whitespace-nowrap ${autoserviceListThRightClass}`}>Резерв</th>
                          <th className={`w-20 whitespace-nowrap ${autoserviceListThRightClass}`}>Доступно</th>
                        </>
                      ) : null}
                      <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Цена</th>
                      <th className={`w-24 whitespace-nowrap ${autoserviceListThRightClass}`}>Сумма</th>
                    </tr>
                  </thead>
                  <tbody className={autoserviceListTbodyClass}>
                    {warehouseStockItems.map((row) => {
                      const { primary, secondary } = warehouseStockNameParts(row);
                      return (
                        <tr key={row.id} className={autoserviceListTrClass}>
                          <td className={autoserviceListTdClass}>
                            <div className="w-0 min-w-full truncate font-semibold text-ink">{primary}</div>
                            {secondary ? <p className="mt-0.5 truncate text-xs text-ink-muted">{secondary}</p> : null}
                          </td>
                          <td className={autoserviceListTdClass}>{formatShopPartUnit(row.unit)}</td>
                          <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums text-ink-muted`}>{row.closing_qty}</td>
                          {warehouseStock.is_current_month ? (
                            <>
                              <td className={`w-20 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums text-ink-muted`}>{row.reserved_qty ?? '—'}</td>
                              <td className={`w-20 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums text-ink-muted`}>{row.available_qty ?? '—'}</td>
                            </>
                          ) : null}
                          <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums text-ink-muted`}>{formatAutoserviceWarehouseMoney(row.unit_price)}</td>
                          <td className={`w-24 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>{formatAutoserviceWarehouseMoney(row.stock_amount)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {!warehouseStock.is_current_month ? (
            <p className="text-xs text-ink-muted">
              Для прошлых месяцев резерв и доступно не рассчитываются — показан фактический остаток на последний день месяца.
            </p>
          ) : null}
        </>
      ) : tab === 'rossko-sales' ? (
        <>
          <div className="space-y-4">
            <ReportsToolbar>
              <ReportsToolbarSlot>
                <AutoserviceLiveSearchField
                  value={rosskoSalesSearchInput}
                  onChange={setRosskoSalesSearchInput}
                  placeholder="Заказ, Росско №, покупатель, запчасть"
                  ariaLabel="Поиск продаж Росско"
                />
              </ReportsToolbarSlot>
              <ReportsFiltersButton open={filtersOpen} onToggle={toggleFilters} />
              <ReportsExportButton
                onClick={exportRosskoSales}
                busy={rosskoSalesExporting}
                disabled={rosskoSalesExporting || rosskoSalesLoading}
              />
            </ReportsToolbar>

            {filtersOpen ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block min-w-0">
                  <span className="mt-1.5 mb-1.5 block text-xs font-medium text-ink-muted">Период с</span>
                  <input
                    type="date"
                    value={dateFrom}
                    max={dateTo < todayDate ? dateTo : todayDate}
                    onChange={(e) => {
                      const next = clampFinanceDate(e.target.value, todayDate);
                      setDateFrom(next);
                      if (next > dateTo) setDateTo(next);
                    }}
                    className={warehousePillControlClass}
                  />
                </label>
                <label className="block min-w-0">
                  <span className="mt-1.5 mb-1.5 block text-xs font-medium text-ink-muted">Период по</span>
                  <input
                    type="date"
                    value={dateTo}
                    min={dateFrom}
                    max={todayDate}
                    onChange={(e) => {
                      const next = clampFinanceDate(e.target.value, todayDate);
                      setDateTo(next);
                      if (next < dateFrom) setDateFrom(next);
                    }}
                    className={warehousePillControlClass}
                  />
                </label>
              </div>
            ) : null}

            <p className="text-sm text-ink-muted">
              {rosskoSalesSummary.count ?? 0} операц{(rosskoSalesSummary.count ?? 0) === 1 ? 'ия' : (rosskoSalesSummary.count ?? 0) >= 2 && (rosskoSalesSummary.count ?? 0) <= 4 ? 'ии' : 'ий'} за период
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              { label: 'Продажа', value: rosskoSalesSummary.sale_total, tone: 'brand' },
              { label: 'Закупка', value: rosskoSalesSummary.supplier_total, tone: 'accent' },
              { label: 'Эквайринг', value: rosskoSalesSummary.acquiring_fee, tone: 'warning' },
              { label: 'Возвраты', value: rosskoSalesSummary.refund_total, tone: 'danger' },
              { label: 'Маржа', value: rosskoSalesSummary.margin, tone: 'success' },
              { label: 'Сайт 7%', value: rosskoSalesSummary.site_income, tone: 'accent' },
              { label: 'Организация', value: rosskoSalesSummary.organization_income, tone: 'success' },
            ].map((item) => (
              <div key={item.label} className={`rounded-sg-lg p-4 ring-1 ring-line/80 ${SUMMARY_TONES[item.tone]}`}>
                <p className="text-xs font-medium opacity-80">{item.label}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  {rosskoSalesLoading ? '…' : formatFinanceCurrency(item.value)}
                </p>
              </div>
            ))}
          </div>

          {rosskoSalesError ? (
            <div className="rounded-sg bg-danger-50 px-4 py-3 text-sm text-danger-700">{rosskoSalesError}</div>
          ) : null}

          {rosskoSalesLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : !rosskoSalesItems.length ? (
            <EmptyState
              illustration="empty"
              title="Нет продаж"
              description="За выбранный период операций Росско с сохранённой закупочной ценой не найдено."
            />
          ) : (
            <div className="space-y-3">
              {rosskoSalesItems.map((row) => {
                const isExpanded = expandedRosskoOrderId === row.order_id;
                return (
                  <div
                    key={row.order_id}
                    className="cursor-pointer rounded-sg-lg bg-surface p-4 ring-1 ring-line/80 transition hover:bg-surface-muted/80"
                    onClick={() => toggleRosskoOrderExpand(row.order_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleRosskoOrderExpand(row.order_id);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-expanded={isExpanded}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <ExpandChevron expanded={isExpanded} className="h-4 w-4" />
                          <span className="text-sm font-semibold text-ink">Заказ № {row.order_id}</span>
                          {row.rossko_order_id ? (
                            <span className="text-xs text-ink-muted">Росско № {row.rossko_order_id}</span>
                          ) : null}
                          {row.pending_acquiring ? (
                            <span className="rounded-full bg-warning-50 px-2 py-0.5 text-xs font-medium text-warning-700 ring-1 ring-inset ring-warning-100">
                              Ожидается комиссия
                            </span>
                          ) : null}
                        </div>
                        <p className="text-sm text-ink">{row.buyer_name || '—'}</p>
                        <p className="text-xs text-ink-muted">
                          {row.operation_at ? formatServerDateTime(row.operation_at) : '—'} · {row.payment_method_label}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-lg font-semibold tabular-nums text-ink">
                          {formatFinanceCurrency(row.organization_income ?? 0)}
                        </p>
                        <p className="mt-1 text-xs text-ink-muted">организации</p>
                      </div>
                    </div>
                    {isExpanded ? (
                      <div className="mt-3 space-y-2 border-t border-line-soft pt-3">
                        <ReportField label="Продажа">{formatFinanceCurrency(row.sale_total)}</ReportField>
                        <ReportField label="Закупка Росско">{formatFinanceCurrency(row.supplier_total)}</ReportField>
                        <ReportField label="Эквайринг">
                          {row.acquiring_fee != null ? formatFinanceCurrency(row.acquiring_fee) : 'Ожидается'}
                        </ReportField>
                        <ReportField label="Возврат">
                          {Number(row.refund_amount) > 0
                            ? `${formatFinanceCurrency(row.refund_amount)}${row.refund_at ? ` · ${formatServerDateTime(row.refund_at)}` : ''}`
                            : '—'}
                        </ReportField>
                        <ReportField label="Маржа">
                          {row.margin != null ? formatFinanceCurrency(row.margin) : '—'}
                        </ReportField>
                        <ReportField label="Доход сайта (7%)">
                          {row.site_income != null ? formatFinanceCurrency(row.site_income) : '—'}
                        </ReportField>
                        <ReportField label="Доход организации">
                          {row.organization_income != null ? formatFinanceCurrency(row.organization_income) : '—'}
                        </ReportField>
                        {(row.items || []).length ? (
                          <div className="pt-2">
                            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-muted">Позиции</p>
                            <div className="space-y-2">
                              {(row.items || []).map((item) => (
                                <div key={item.item_id} className="rounded-sg-sm bg-surface-muted px-3 py-2 text-sm">
                                  <p className="font-medium text-ink">
                                    {[item.brand, item.partnumber].filter(Boolean).join(' ') || item.name}
                                  </p>
                                  {item.name ? <p className="text-xs text-ink-muted">{item.name}</p> : null}
                                  <div className="mt-1 grid grid-cols-2 gap-2 text-xs text-ink-muted">
                                    <span>Кол-во: {item.quantity}</span>
                                    <span>Продажа: {formatFinanceCurrency(item.sale_total)}</span>
                                    <span>Закупка: {formatFinanceCurrency(item.supplier_total)}</span>
                                    <span>
                                      Организации:{' '}
                                      {item.organization_income != null
                                        ? formatFinanceCurrency(item.organization_income)
                                        : '—'}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : tab === 'upd' ? (
        <>
          <ReportsToolbar>
            <ReportsToolbarSlot>
              <AutoserviceLiveSearchField
                value={updSearch}
                onChange={setUpdSearch}
                placeholder="Номер УПД, заказ-наряд, покупатель"
                ariaLabel="Поиск УПД"
              />
            </ReportsToolbarSlot>
            <select
              value={updYear}
              onChange={(e) => setUpdYear(e.target.value)}
              className={`${warehousePillControlClass} shrink-0`}
              aria-label="Год"
            >
              <option value="">Все годы</option>
              {updYears.map((year) => (
                <option key={year} value={String(year)}>{year}</option>
              ))}
            </select>
          </ReportsToolbar>

          {updError ? (
            <div className="rounded-sg bg-danger-50 px-4 py-3 text-sm text-danger-700">{updError}</div>
          ) : null}

          {updLoading && !updDocs.length ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : !filteredUpdDocs.length ? (
            <EmptyState
              illustration="empty"
              title="Нет данных"
              description="УПД за выбранный период не найдены. Создайте УПД из карточки заказ-наряда."
            />
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {filteredUpdDocs.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => openUpdEdit(doc)}
                    className="block w-full rounded-sg-lg border border-line bg-surface px-3 py-3 text-left"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-ink">
                        УПД №{doc.number} от {formatServerDate(doc.doc_date)}
                      </p>
                      <p className="shrink-0 text-sm font-semibold tabular-nums text-ink">
                        {formatFinanceCurrency(doc.total_amount)}
                      </p>
                    </div>
                    <div className="mt-1 grid grid-cols-2 gap-2 text-xs text-ink-muted">
                      <ReportField label="Покупатель">
                        <span className="block truncate">{doc.buyer_name || '—'}</span>
                      </ReportField>
                      <ReportField label="ИНН">{doc.buyer_inn || '—'}</ReportField>
                    </div>
                  </button>
                ))}
              </div>

              <div className="hidden md:block">
                <div className={autoserviceListTableWrapClass}>
                  <table className={autoserviceListTableClass}>
                    <thead>
                      <tr className={autoserviceListTheadRowClass}>
                        <th className={`w-20 whitespace-nowrap ${autoserviceListThClass}`}>№</th>
                        <th className={`w-28 whitespace-nowrap ${autoserviceListThClass}`}>Дата</th>
                        <th className={`min-w-0 ${autoserviceListThClass}`}>Покупатель</th>
                        <th className={`w-36 whitespace-nowrap ${autoserviceListThClass}`}>ИНН</th>
                        <th className={`w-32 whitespace-nowrap ${autoserviceListThRightClass}`}>Сумма</th>
                      </tr>
                    </thead>
                    <tbody className={autoserviceListTbodyClass}>
                      {filteredUpdDocs.map((doc) => (
                        <tr
                          key={doc.id}
                          className={autoserviceListTrClickableClass}
                          onClick={() => openUpdEdit(doc)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openUpdEdit(doc);
                            }
                          }}
                          tabIndex={0}
                          role="button"
                          aria-label={`УПД №${doc.number} от ${formatServerDate(doc.doc_date)}`}
                        >
                          <td className={`w-20 whitespace-nowrap ${autoserviceListTdClass} font-semibold tabular-nums`}>
                            №{doc.number}
                          </td>
                          <td className={`w-28 whitespace-nowrap ${autoserviceListTdClass} tabular-nums text-ink-muted`}>
                            {formatServerDate(doc.doc_date)}
                          </td>
                          <td className={autoserviceListTdClass}>
                            <div className="w-0 min-w-full truncate text-ink-muted">{doc.buyer_name || '—'}</div>
                          </td>
                          <td className={`w-36 whitespace-nowrap ${autoserviceListTdClass} tabular-nums text-ink-muted`}>
                            {doc.buyer_inn || '—'}
                          </td>
                          <td className={`w-32 whitespace-nowrap ${autoserviceListTdRightClass} tabular-nums font-semibold`}>
                            {formatFinanceCurrency(doc.total_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      ) : null}
      <Modal
        open={Boolean(updEditDoc)}
        onClose={closeUpdEdit}
        title={updEditDoc ? `УПД №${updEditDoc.number}` : 'УПД'}
        size="sm"
        wrapperClassName="z-[120]"
      >
        {updEditDoc ? (
          <div className="space-y-4">
            <div className="space-y-1 text-sm text-ink-muted">
              <p>Покупатель: <span className="text-ink">{updEditDoc.buyer_name || '—'}</span></p>
              <p>ИНН: <span className="text-ink">{updEditDoc.buyer_inn || '—'}</span></p>
              <p>Сумма: <span className="text-ink">{formatFinanceCurrency(updEditDoc.total_amount)}</span></p>
            </div>
            <label className="block text-xs font-medium text-ink-soft">
              Номер УПД
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={updEditNumber}
                onChange={(e) => setUpdEditNumber(e.target.value)}
                disabled={updSaving}
                className="sg-pill-input mt-1 w-full"
              />
            </label>
            <label className="block text-xs font-medium text-ink-soft">
              Дата УПД
              <input
                type="date"
                value={updEditDate}
                onChange={(e) => setUpdEditDate(e.target.value)}
                disabled={updSaving}
                className="sg-pill-input sg-native-date-input mt-1 w-full"
              />
            </label>
            {updFormError ? <p className="text-sm text-danger-600">{updFormError}</p> : null}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setUpdDeleteDoc(updEditDoc)}
                disabled={updSaving}
                className="mr-auto rounded-sg-sm px-3 py-1.5 text-sm font-medium text-danger-600 transition hover:bg-danger-50 disabled:opacity-50"
              >
                Удалить
              </button>
              {updEditDoc.repair_order_id ? (
                <button
                  type="button"
                  onClick={() => openUpdPrint(updEditDoc)}
                  className={warehousePillButtonClass}
                >
                  Печать
                </button>
              ) : null}
              <button
                type="button"
                onClick={closeUpdEdit}
                disabled={updSaving}
                className={warehousePillButtonClass}
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={saveUpdEdit}
                disabled={updSaving}
                className={warehousePrimaryButtonClass}
              >
                {updSaving ? 'Сохранение…' : 'Сохранить'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
      <ConfirmDialog
        open={Boolean(updDeleteDoc)}
        onClose={() => {
          if (!updDeleting) setUpdDeleteDoc(null);
        }}
        onConfirm={handleUpdDelete}
        title="Удалить УПД?"
        message={
          updDeleteDoc
            ? `УПД №${updDeleteDoc.number} от ${formatServerDate(updDeleteDoc.doc_date)} будет удалён из реестра.`
            : ''
        }
        confirmLabel="Удалить"
        danger
        loading={updDeleting}
      />
      <RepairOrderViewModal
        order={viewOrder}
        loading={viewOrderLoading}
        enablePayment
        onOrderChange={handleOrderUpdated}
        onClose={() => {
          setViewOrder(null);
          setViewOrderLoading(false);
        }}
        onEdit={(order) => {
          setViewOrder(null);
          navigate(`/autoservice/orders/${order.id}/edit`, { state: withBackTo(location) });
        }}
      />
    </div>
  );
}
