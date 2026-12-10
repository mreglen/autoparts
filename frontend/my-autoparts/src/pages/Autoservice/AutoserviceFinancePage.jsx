import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { apiAxios, apiRequest } from '../../utils/apiClient';
import { readStaleCache, writeStaleCache } from '../../utils/staleDataCache';
import { useAuthReady } from '../../hooks/useAuthReady';
import {
  clampFinanceDate,
  formatFinanceCurrency,
  getFinanceTodayDate,
  getMonthRangeDefaults,
} from '../Finance/financeDisplay';

import { formatServerDateTime } from '../../utils/serverDate';
import MobileCollapsibleFilters from '../../components/MobileCollapsibleFilters/MobileCollapsibleFilters';
import { Button, ConfirmDialog, Modal, Skeleton, UnderlineTabs } from '../../components/UI';
import RepairOrderViewModal from '../../components/Autoservice/RepairOrderViewModal';
import AutoserviceExpenseModal from '../../components/Autoservice/AutoserviceExpenseModal';
import Toast from '../../components/UI/Toast';
import { MOBILE_PULL_REFRESH_EVENT } from '../../utils/mobileRouteRefresh';
import { readPageFilters, usePersistedPageFilters } from '../../utils/pageFilterStorage';
import {
  FINANCE_METHOD_LABELS,
} from '../../utils/financeReceiptSearch';
import {
  autoserviceListTableClass,
  autoserviceListTableWrapClass,
  autoserviceListTbodyClass,
  autoserviceListTdClass,
  autoserviceListTdRightClass,
  autoserviceListThClass,
  autoserviceListThRightClass,
  autoserviceListTheadRowClass,
  autoserviceListTrClickableClass,
  warehouseEmptyShellClass,
  warehousePillControlClass,
  warehouseToolbarClass,
  autoserviceListPrimaryButtonClass,
} from '../../utils/warehouseListUi';

const FINANCE_FILTERS_KEY = 'autoservice-finance';

const TABS = [
  { id: 'receipts', label: 'Поступления' },
  { id: 'expenses', label: 'Расходы' },
];

const ALL_METHODS = [
  { id: 'all', label: 'Все' },
  { id: 'card', label: 'Карта' },
  { id: 'cash', label: 'Наличные' },
  { id: 'bank', label: 'Расчётный счёт' },
];

const EXPENSE_PINNED_ARTICLES = ['Заработная плата', 'Прочее'];
const EXPENSE_SALARY_ARTICLE = 'Заработная плата';

const METHOD_COLORS = {
  card: 'bg-blue-50 text-blue-700',
  cash: 'bg-green-50 text-green-700',
  bank: 'bg-amber-50 text-amber-700',
};

function MethodSegmentedFilter({ methods, selected, onChange }) {
  const containerRef = useRef(null);
  const [thumb, setThumb] = useState(null);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const active = container?.querySelector('[data-selected="true"]');
    if (!active) {
      setThumb(null);
      return;
    }
    setThumb({
      left: active.offsetLeft,
      top: active.offsetTop,
      width: active.offsetWidth,
      height: active.offsetHeight,
    });
  }, []);

  useLayoutEffect(() => {
    measure();
  }, [measure, selected]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  return (
    <div ref={containerRef} className={`${warehouseToolbarClass} relative`}>
      {thumb ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute rounded-full bg-surface shadow-sm ring-1 ring-line transition-all duration-200 ease-out"
          style={{
            left: thumb.left,
            top: thumb.top,
            width: thumb.width,
            height: thumb.height,
          }}
        />
      ) : null}
      {methods.map((method) => {
        const active = selected === method.id;
        return (
          <button
            key={method.id}
            type="button"
            data-selected={active || undefined}
            onClick={() => onChange(method.id)}
            className={`relative z-10 inline-flex h-9 shrink-0 items-center rounded-full px-4 text-sm font-medium transition ${
              active ? 'text-ink' : 'text-ink-muted hover:bg-surface/60 hover:text-ink'
            }`}
          >
            {method.label}
          </button>
        );
      })}
    </div>
  );
}

function receiptsWord(count) {
  if (count === 1) return 'поступление';
  if (count >= 2 && count <= 4) return 'поступления';
  return 'поступлений';
}

function expensesWord(count) {
  if (count === 1) return 'расход';
  if (count >= 2 && count <= 4) return 'расхода';
  return 'расходов';
}

function formatExpenseDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function MethodBadge({ method }) {
  const label = FINANCE_METHOD_LABELS[method] || method || '—';
  const colorClass = METHOD_COLORS[method] || 'bg-surface-subtle text-ink-soft';
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${colorClass}`}>
      {label}
    </span>
  );
}

function FinanceField({ label, children }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="shrink-0 text-ink-muted">{label}</span>
      <span className="min-w-0 text-right font-medium text-ink break-words">{children}</span>
    </div>
  );
}

const paymentDateInputClass =
  'sg-pill-input sg-native-date-input w-full min-w-[9.5rem] disabled:cursor-wait disabled:opacity-60';

function PaymentReceiptDateField({ row, todayDate, saving, onSave }) {
  const [draft, setDraft] = useState(() => {
    const d = new Date(row.paid_at || row.created_at);
    return d.toISOString().slice(0, 10);
  });

  useEffect(() => {
    const d = new Date(row.paid_at || row.created_at);
    setDraft(d.toISOString().slice(0, 10));
  }, [row.paid_at, row.created_at, row.id]);

  const handleChange = async (nextValue) => {
    const clamped = clampFinanceDate(nextValue, todayDate);
    setDraft(clamped);
    const current = new Date(row.paid_at || row.created_at).toISOString().slice(0, 10);
    if (!clamped || clamped === current) return;
    await onSave(row.id, clamped);
  };

  return (
    <input
      type="date"
      className={paymentDateInputClass}
      value={draft}
      max={todayDate}
      disabled={saving}
      onChange={(e) => handleChange(e.target.value)}
      aria-label={`Дата поступления № ${row.sequential_number}`}
    />
  );
}

function FinanceExpenseRows({ rows, onOpen, emptyText = 'Нет расходов за период' }) {
  if (!rows.length) {
    return (
      <p className={`${warehouseEmptyShellClass} text-sm text-ink-muted`}>
        {emptyText}
      </p>
    );
  }

  return (
    <>
      <div className="md:hidden divide-y divide-line-soft">
        {rows.map((row) => (
          <div
            role="button"
            tabIndex={0}
            key={row.id}
            onClick={() => onOpen(row)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onOpen(row); }}
            className="block w-full cursor-pointer py-2.5 text-left transition hover:bg-surface-muted/50"
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-sm font-semibold text-ink">
                {row.article_name || row.type_label || row.type}
              </span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-ink">
                {formatFinanceCurrency(row.amount)}
              </span>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-xs text-ink-muted">
                {formatExpenseDate(row.expense_date)}
                {row.employee_name ? ` · ${row.employee_name}` : ''}
              </span>
              <span className="min-w-0 truncate text-xs text-ink-muted">
                {row.created_by_name}
              </span>
            </div>
            {row.description ? (
              <div className="mt-0.5 truncate text-xs text-ink-muted">
                {row.description}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <div className={autoserviceListTableWrapClass}>
        <table className={autoserviceListTableClass}>
          <thead>
            <tr className={autoserviceListTheadRowClass}>
              <th className={`w-32 ${autoserviceListThClass}`}>Дата</th>
              <th className={`w-40 ${autoserviceListThClass}`}>Статьи расходов</th>
              <th className={`w-36 ${autoserviceListThClass}`}>Сотрудник</th>
              <th className={`min-w-0 pl-4 ${autoserviceListThClass}`}>Ответственный</th>
              <th className={`min-w-0 ${autoserviceListThClass}`}>Комментарий</th>
              <th className={`w-28 whitespace-nowrap ${autoserviceListThRightClass}`}>Сумма</th>
            </tr>
          </thead>
          <tbody className={autoserviceListTbodyClass}>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={autoserviceListTrClickableClass}
                onClick={() => onOpen(row)}
              >
                <td className={`${autoserviceListTdClass} whitespace-nowrap text-ink-muted`}>
                  {formatExpenseDate(row.expense_date)}
                </td>
                <td className={`${autoserviceListTdClass} truncate`}>
                  {row.article_name || row.type_label || row.type}
                </td>
                <td className={`${autoserviceListTdClass} truncate text-ink-muted`}>
                  {row.employee_name || '—'}
                </td>
                <td className={`${autoserviceListTdClass} truncate pl-4`}>
                  {row.created_by_name || '—'}
                </td>
                <td className={`${autoserviceListTdClass} truncate text-ink-muted`}>
                  {row.description || '—'}
                </td>
                <td className={`${autoserviceListTdRightClass} font-semibold tabular-nums`}>
                  {formatFinanceCurrency(row.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function FinanceReceiptRows({ rows, onOpen, onOpenOrder, emptyText = 'Нет поступлений за период' }) {
  if (!rows.length) {
    return (
      <p className={`${warehouseEmptyShellClass} text-sm text-ink-muted`}>
        {emptyText}
      </p>
    );
  }

  return (
    <>
      <div className="md:hidden divide-y divide-line-soft">
        {rows.map((row) => (
          <div
            role="button"
            tabIndex={0}
            key={row.id}
            onClick={() => onOpen(row)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onOpen(row); }}
            className="block w-full cursor-pointer py-2.5 text-left transition hover:bg-surface-muted/50"
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-sm font-semibold text-ink">
                {row.client_name || '—'}
              </span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-ink">
                {formatFinanceCurrency(row.amount)}
              </span>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-xs text-ink-muted">
                {formatServerDateTime(row.paid_at || row.created_at)}
                {' · '}
                {row.repair_order_number ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenOrder?.(row.repair_order_id);
                    }}
                    className="font-medium text-brand-600 hover:underline"
                  >
                    Заказ-наряд № {row.repair_order_number}
                  </button>
                ) : '—'}
              </span>
              <MethodBadge method={row.method} />
            </div>
          </div>
        ))}
      </div>

      <div className={autoserviceListTableWrapClass}>
        <table className={autoserviceListTableClass}>
          <thead>
            <tr className={autoserviceListTheadRowClass}>
              <th className={`w-36 ${autoserviceListThClass}`}>Дата</th>
              <th className={`min-w-0 pl-4 ${autoserviceListThClass}`}>Клиент</th>
              <th className={`w-32 ${autoserviceListThClass}`}>Способ оплаты</th>
              <th className={`w-28 whitespace-nowrap ${autoserviceListThRightClass}`}>Сумма</th>
              <th className={`w-44 pl-3 text-center ${autoserviceListThClass}`}>Документ</th>
            </tr>
          </thead>
          <tbody className={autoserviceListTbodyClass}>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={autoserviceListTrClickableClass}
                onClick={() => onOpen(row)}
              >
                <td className={`${autoserviceListTdClass} whitespace-nowrap text-ink-muted`}>
                  {formatServerDateTime(row.paid_at || row.created_at)}
                </td>
                <td className={`${autoserviceListTdClass} truncate pl-4 font-semibold`}>
                  {row.client_name || '—'}
                </td>
                <td className={autoserviceListTdClass}>
                  <MethodBadge method={row.method} />
                </td>
                <td className={`${autoserviceListTdRightClass} font-semibold tabular-nums`}>
                  {formatFinanceCurrency(row.amount)}
                </td>
                <td className={`${autoserviceListTdClass} pl-3 text-center tabular-nums`}>
                  {row.repair_order_number ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenOrder?.(row.repair_order_id);
                      }}
                      className="cursor-pointer border-0 bg-transparent p-0 font-medium text-brand-600 hover:underline"
                    >
                      Заказ-наряд № {row.repair_order_number}
                    </button>
                  ) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function AutoserviceFinancePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuthReady();
  const defaults = useMemo(() => getMonthRangeDefaults(), []);
  const todayDate = useMemo(() => getFinanceTodayDate(), []);
  const [storedFilters] = useState(() => readPageFilters(FINANCE_FILTERS_KEY));
  const [dateFrom, setDateFrom] = useState(() => (
    clampFinanceDate(storedFilters.dateFrom || defaults.dateFrom, todayDate)
  ));
  const [dateTo, setDateTo] = useState(() => (
    clampFinanceDate(storedFilters.dateTo || defaults.dateTo, todayDate)
  ));
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState('');
  const cacheScope = user?.organization_id || user?.id || 'boot';
  const [initialCache] = useState(() => readStaleCache(
    `aso-finance:${cacheScope}:${storedFilters.dateFrom || ''}:${storedFilters.dateTo || ''}`,
  ));
  const [data, setData] = useState(() => initialCache || { totals: {}, total_amount: 0, count: 0, items: [] });

  const [selectedMethod, setSelectedMethod] = useState(() => (
    ALL_METHODS.some((option) => option.id === storedFilters.selectedMethod)
      ? storedFilters.selectedMethod
      : 'all'
  ));
  const [savingPaymentId, setSavingPaymentId] = useState(null);
  const [detailsPayment, setDetailsPayment] = useState(null);
  const [deletePayment, setDeletePayment] = useState(null);
  const [deletingPaymentId, setDeletingPaymentId] = useState(null);
  const [viewRepairOrder, setViewRepairOrder] = useState(null);
  const [viewRepairOrderLoading, setViewRepairOrderLoading] = useState(false);
  const [filterSwitching, setFilterSwitching] = useState(false);
  const [exporting, setExporting] = useState(false);
  const filterSwitchTimerRef = useRef(null);

  const [activeTab, setActiveTab] = useState(() => (
    storedFilters.activeTab === 'expenses' || location.state?.tab === 'expenses'
      ? 'expenses'
      : 'receipts'
  ));
  const [expenseArticleFilter, setExpenseArticleFilter] = useState(() => {
    const stored = storedFilters.expenseArticleFilter ?? storedFilters.expenseTypeFilter;
    if (stored === 'salary' || stored === 'Зарплата') return EXPENSE_SALARY_ARTICLE;
    if (stored === 'other' || stored === 'Прочее') return 'Прочее';
    return typeof stored === 'string' && stored ? stored : 'all';
  });
  const [expensesData, setExpensesData] = useState(() => readStaleCache(
    `aso-finexp:${cacheScope}:${storedFilters.dateFrom || ''}:${storedFilters.dateTo || ''}`,
  ) || { total_amount: 0, count: 0, items: [] });
  const [expensesLoading, setExpensesLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [editExpense, setEditExpense] = useState(null);
  const [detailsExpense, setDetailsExpense] = useState(null);
  const [deleteExpense, setDeleteExpense] = useState(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [employeesLoading, setEmployeesLoading] = useState(false);
  const [expenseArticles, setExpenseArticles] = useState([]);

  usePersistedPageFilters(FINANCE_FILTERS_KEY, { dateFrom, dateTo, selectedMethod, activeTab, expenseArticleFilter });

  const handleMethodChange = useCallback((methodId) => {
    setSelectedMethod(methodId);
    setFilterSwitching(true);
    if (filterSwitchTimerRef.current) clearTimeout(filterSwitchTimerRef.current);
    filterSwitchTimerRef.current = setTimeout(() => setFilterSwitching(false), 350);
  }, []);

  useEffect(() => () => {
    if (filterSwitchTimerRef.current) clearTimeout(filterSwitchTimerRef.current);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ date_from: dateFrom, date_to: dateTo });
      const response = await apiRequest(`/autoservice/finance/receipts?${params.toString()}`);
      const nextData = response || { totals: {}, total_amount: 0, count: 0, items: [] };
      setData(nextData);
      writeStaleCache(`aso-finance:${cacheScope}:${dateFrom}:${dateTo}`, nextData);
    } catch (e) {
      setError(e?.message || 'Не удалось загрузить поступления');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, cacheScope]);

  const loadExpenses = useCallback(async () => {
    setExpensesLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ date_from: dateFrom, date_to: dateTo });
      const response = await apiRequest(`/autoservice/finance/expenses?${params.toString()}`);
      const nextData = response || { total_amount: 0, count: 0, items: [] };
      setExpensesData(nextData);
      writeStaleCache(`aso-finexp:${cacheScope}:${dateFrom}:${dateTo}`, nextData);
    } catch (e) {
      setError(e?.message || 'Не удалось загрузить расходы');
    } finally {
      setExpensesLoading(false);
    }
  }, [dateFrom, dateTo, cacheScope]);

  const loadEmployees = useCallback(async () => {
    setEmployeesLoading(true);
    try {
      const response = await apiRequest('/autoservice/service-employees');
      setEmployees(Array.isArray(response) ? response : []);
    } catch (e) {
      setEmployees([]);
    } finally {
      setEmployeesLoading(false);
    }
  }, []);

  const loadExpenseArticles = useCallback(async () => {
    try {
      const response = await apiRequest('/autoservice/expense-articles');
      setExpenseArticles(Array.isArray(response) ? response : []);
    } catch (e) {
      setExpenseArticles([]);
    }
  }, []);

  useEffect(() => {
    if (location.state?.tab === 'expenses' || location.state?.expenseCreated) {
      setActiveTab('expenses');
    }
    if (location.state?.expenseCreated) {
      setNotice('Расход добавлен');
      loadExpenses();
      const { expenseCreated: _expenseCreated, ...restState } = location.state || {};
      navigate(`${location.pathname}${location.search}`, {
        replace: true,
        state: restState,
      });
    }
  }, [location.state, location.pathname, location.search, loadExpenses, navigate]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (activeTab === 'expenses') {
      loadExpenses();
      loadEmployees();
      loadExpenseArticles();
    }
  }, [activeTab, loadExpenses, loadEmployees, loadExpenseArticles]);

  useEffect(() => {
    const onPullRefresh = (event) => {
      if (event.detail?.pathname === '/autoservice/finance') {
        if (activeTab === 'expenses') loadExpenses();
        else load();
      }
    };
    window.addEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
    return () => window.removeEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
  }, [load, loadExpenses, activeTab]);

  const handlePaymentDateSave = async (paymentId, paidAt) => {
    setSavingPaymentId(paymentId);
    setError('');
    try {
      const updated = await apiRequest(`/autoservice/finance/receipts/${paymentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ paid_at: paidAt }),
      });
      setDetailsPayment((prev) => (prev && prev.id === paymentId ? { ...prev, ...updated } : prev));
      await load();
    } catch (e) {
      setError(e?.message || 'Не удалось изменить дату поступления');
    } finally {
      setSavingPaymentId(null);
    }
  };

  const handleDeletePaymentConfirm = async () => {
    if (!deletePayment) return;
    setDeletingPaymentId(deletePayment.id);
    setError('');
    try {
      await apiRequest(`/autoservice/finance/receipts/${deletePayment.id}`, {
        method: 'DELETE',
      });
      setDeletePayment(null);
      setDetailsPayment(null);
      await load();
    } catch (e) {
      setError(e?.message || 'Не удалось отменить оплату');
    } finally {
      setDeletingPaymentId(null);
    }
  };

  const exportReport = useCallback(async () => {
    setExporting(true);
    setError('');
    try {
      const isExpenses = activeTab === 'expenses';
      const url = isExpenses
        ? '/autoservice/finance/expenses.xlsx'
        : '/autoservice/finance/receipts.xlsx';
      const prefix = isExpenses ? 'autoservice_expenses' : 'autoservice_payments';
      const response = await apiAxios.get(url, {
        params: { date_from: dateFrom, date_to: dateTo },
        responseType: 'blob',
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const objectUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${prefix}_${dateFrom}_${dateTo}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(objectUrl);
    } catch (e) {
      setError(e?.message || 'Не удалось выгрузить Excel');
    } finally {
      setExporting(false);
    }
  }, [dateFrom, dateTo, activeTab]);

  const openRepairOrder = useCallback(async (orderId) => {
    if (!orderId) return;
    setViewRepairOrderLoading(true);
    try {
      const order = await apiRequest(`/autoservice/repair-orders/${orderId}`);
      setViewRepairOrder(order);
    } catch (err) {
      setError(err?.message || 'Не удалось открыть заказ-наряд');
    } finally {
      setViewRepairOrderLoading(false);
    }
  }, []);

  const handleUpdateExpense = async (values) => {
    if (!editExpense?.id) return;
    setError('');
    try {
      const payload = {
        type: values.type,
        article_id: values.article_id ?? null,
        amount: values.amount,
        expense_date: values.expense_date,
        description: values.description || null,
        employee_id: values.type === 'salary' ? values.employee_id : null,
      };
      await apiRequest(`/autoservice/finance/expenses/${editExpense.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setEditExpense(null);
      setDetailsExpense(null);
      await loadExpenses();
    } catch (err) {
      setError(err?.message || 'Не удалось сохранить изменения');
      throw err;
    }
  };

  const handleDeleteExpenseConfirm = async () => {
    if (!deleteExpense) return;
    setDeletingExpenseId(deleteExpense.id);
    setError('');
    try {
      await apiRequest(`/autoservice/finance/expenses/${deleteExpense.id}`, {
        method: 'DELETE',
      });
      setDeleteExpense(null);
      setDetailsExpense(null);
      await loadExpenses();
    } catch (e) {
      setError(e?.message || 'Не удалось удалить расход');
    } finally {
      setDeletingExpenseId(null);
    }
  };

  const getEmployeePayrollInfo = async (employeeId, expenseDate) => {
    const base = expenseDate ? new Date(`${expenseDate}T00:00:00`) : new Date(dateFrom);
    const year = base.getFullYear();
    const month = base.getMonth() + 1;
    try {
      const params = new URLSearchParams({ year, month });
      const response = await apiRequest(`/autoservice/finance/expenses/employee-payroll/${employeeId}?${params.toString()}`);
      return response;
    } catch (e) {
      setError(e?.message || 'Не удалось загрузить информацию о зарплате');
      return null;
    }
  };

  const items = useMemo(() => data.items || [], [data.items]);

  const filteredRows = useMemo(() => {
    if (selectedMethod === 'all') return items;
    return items.filter((row) => row.method === selectedMethod);
  }, [items, selectedMethod]);

  const selectedLabel = useMemo(() => {
    const found = ALL_METHODS.find((m) => m.id === selectedMethod);
    return found?.label || 'Все';
  }, [selectedMethod]);

  const selectedTotal = useMemo(() => {
    if (selectedMethod === 'all') return data.total_amount || 0;
    return filteredRows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  }, [filteredRows, selectedMethod, data.total_amount]);

  const expenseItems = useMemo(() => expensesData.items || [], [expensesData.items]);

  const expenseArticleOptions = useMemo(() => {
    const labels = new Map();
    const add = (raw) => {
      const label = (raw || '').trim();
      if (label) labels.set(label.toLowerCase(), label);
    };
    EXPENSE_PINNED_ARTICLES.forEach(add);
    expenseArticles.forEach((a) => add(a.name));
    expenseItems.forEach((row) =>
      add(row.article_name || (row.type === 'salary' ? EXPENSE_SALARY_ARTICLE : row.type_label)),
    );
    const pinned = EXPENSE_PINNED_ARTICLES.map((name) => ({ id: name, label: name }));
    const rest = [...labels.entries()]
      .filter(([key]) => !EXPENSE_PINNED_ARTICLES.some((p) => p.toLowerCase() === key))
      .map(([, label]) => label)
      .sort((a, b) => a.localeCompare(b, 'ru'))
      .map((label) => ({ id: label, label }));
    return [{ id: 'all', label: 'Все' }, ...pinned, ...rest];
  }, [expenseArticles, expenseItems]);

  const expenseArticleFilterActive = expenseArticleOptions.some(
    (option) => option.id === expenseArticleFilter,
  )
    ? expenseArticleFilter
    : 'all';

  const filteredExpenseRows = useMemo(() => {
    if (expenseArticleFilterActive === 'all') return expenseItems;
    const wanted = expenseArticleFilterActive.toLowerCase();
    return expenseItems.filter(
      (row) =>
        (
          row.article_name ||
          (row.type === 'salary' ? EXPENSE_SALARY_ARTICLE : row.type_label) ||
          row.type ||
          ''
        )
          .trim()
          .toLowerCase() === wanted,
    );
  }, [expenseItems, expenseArticleFilterActive]);

  const expensesDisplayTotal = useMemo(() => {
    if (expenseArticleFilterActive === 'all') return expensesData.total_amount || 0;
    return filteredExpenseRows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  }, [filteredExpenseRows, expenseArticleFilterActive, expensesData.total_amount]);

  const expenseArticleLabelText = useMemo(() => {
    const found = expenseArticleOptions.find((option) => option.id === expenseArticleFilterActive);
    return found?.label || 'Все';
  }, [expenseArticleOptions, expenseArticleFilterActive]);

  const headerStats = activeTab === 'expenses'
    ? {
        total: expensesDisplayTotal,
        totalLabel: expenseArticleLabelText,
        count: filteredExpenseRows.length,
        countLabel: expensesWord(filteredExpenseRows.length),
        loading: expensesLoading,
      }
    : {
        total: selectedTotal,
        totalLabel: selectedLabel,
        count: filteredRows.length,
        countLabel: receiptsWord(filteredRows.length),
        loading: loading || filterSwitching,
      };

  return (
    <div className="min-w-0 space-y-4 lg:mt-5">
      <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="flex items-center justify-between gap-3 max-lg:w-full">
          <h1 className="text-2xl font-bold text-ink max-lg:hidden sm:text-[1.75rem]">Финансы</h1>
          <button
            type="button"
            onClick={exportReport}
            disabled={exporting}
            className="inline-flex h-9 items-center rounded-full bg-surface-subtle px-4 text-sm font-medium text-ink-soft transition hover:bg-surface-muted disabled:opacity-60"
          >
            {exporting ? 'Выгрузка…' : 'Экспорт xlsx'}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:flex sm:shrink-0 sm:gap-8">
          <div className="text-center">
            {headerStats.loading ? (
              <Skeleton className="mx-auto h-8 w-24 sm:h-9" />
            ) : (
              <div className="text-2xl font-bold tabular-nums leading-none text-ink sm:text-[1.75rem]">
                {formatFinanceCurrency(headerStats.total)}
              </div>
            )}
            <div className="mt-1.5 text-xs text-ink-muted sm:text-sm">{headerStats.totalLabel}</div>
          </div>
          <div className="text-center">
            {headerStats.loading ? (
              <Skeleton className="mx-auto h-8 w-12 sm:h-9" />
            ) : (
              <div className="text-2xl font-bold tabular-nums leading-none text-brand-600 sm:text-[1.75rem]">
                {headerStats.count}
              </div>
            )}
            <div className="mt-1.5 text-xs text-ink-muted sm:text-sm">{headerStats.countLabel}</div>
          </div>
        </div>
      </div>

      <MobileCollapsibleFilters title="Период">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block min-w-0">
            <span className="mb-1.5 block text-xs font-medium text-ink-muted">Период с</span>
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
            <span className="mb-1.5 block text-xs font-medium text-ink-muted">Период по</span>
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
      </MobileCollapsibleFilters>

      <Toast message={error} variant="error" onClose={() => setError('')} />
      <Toast message={notice} variant="success" onClose={() => setNotice('')} />

      <UnderlineTabs
        className="mb-4"
        ariaLabel="Разделы финансов"
        gapClassName="gap-4"
        tabs={TABS}
        value={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === 'receipts' ? (
        <>
          <MethodSegmentedFilter
        methods={ALL_METHODS}
        selected={selectedMethod}
        onChange={handleMethodChange}
      />

      {(loading || filterSwitching) && filteredRows.length === 0 ? (
        <div className="space-y-3">
          <div className="space-y-3 md:hidden">
            {[1, 2, 3].map((i) => (
              <div key={i} className="space-y-3 rounded-sg-lg bg-surface p-4 ring-1 ring-line/80">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-3/5" />
              </div>
            ))}
          </div>
          <div className="hidden overflow-hidden rounded-sg-lg bg-surface ring-1 ring-line/80 md:block">
            <div className="space-y-0 divide-y divide-line-soft px-4 py-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center gap-4 py-3">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 flex-1" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <FinanceReceiptRows
          rows={filteredRows}
          onOpen={setDetailsPayment}
          onOpenOrder={openRepairOrder}
          emptyText="Нет поступлений за период"
        />
      )}
        </>
      ) : null}

      {activeTab === 'expenses' ? (
        <>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <select
              value={expenseArticleFilterActive}
              onChange={(e) => setExpenseArticleFilter(e.target.value)}
              className="sg-pill-input h-9 w-full sm:w-64"
              aria-label="Фильтр по статье расхода"
            >
              {expenseArticleOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => navigate('/autoservice/finance/expenses/new')}
              className={autoserviceListPrimaryButtonClass}
            >
              Добавить расход
            </button>
          </div>

          {expensesLoading && (expensesData.items || []).length === 0 ? (
            <div className="space-y-3">
              <div className="space-y-3 md:hidden">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="space-y-3 rounded-sg-lg bg-surface p-4 ring-1 ring-line/80">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-4 w-3/5" />
                  </div>
                ))}
              </div>
              <div className="hidden overflow-hidden rounded-sg-lg bg-surface ring-1 ring-line/80 md:block">
                <div className="space-y-0 divide-y divide-line-soft px-4 py-2">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="flex items-center gap-4 py-3">
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-4 flex-1" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <FinanceExpenseRows
              rows={filteredExpenseRows}
              onOpen={setDetailsExpense}
              emptyText={expenseArticleFilterActive === 'all' ? 'Нет расходов за период' : 'Нет расходов по этой статье'}
            />
          )}
        </>
      ) : null}

      <Modal
        open={Boolean(detailsPayment)}
        onClose={() => {
          if (!deletingPaymentId) setDetailsPayment(null);
        }}
        title={detailsPayment ? `Поступление № ${detailsPayment.sequential_number}` : ''}
        size="sm"
        footer={detailsPayment ? (
          <div className="flex flex-wrap justify-end gap-2 max-md:flex-col">
            <Button
              variant="secondary"
              onClick={() => setDetailsPayment(null)}
              disabled={Boolean(deletingPaymentId)}
              className="max-md:min-h-11"
            >
              Закрыть
            </Button>
            <Button
              variant="danger"
              onClick={() => setDeletePayment(detailsPayment)}
              disabled={Boolean(deletingPaymentId)}
              className="max-md:min-h-11"
            >
              Отменить оплату
            </Button>
          </div>
        ) : null}
      >
        {detailsPayment ? (
          <div className="space-y-1.5">
            <FinanceField label="Клиент">{detailsPayment.client_name || '—'}</FinanceField>
            <FinanceField label="Телефон">{detailsPayment.client_phone || '—'}</FinanceField>
            <FinanceField label="Заказ-наряд">№ {detailsPayment.repair_order_number || '—'}</FinanceField>
            <FinanceField label="Способ">{FINANCE_METHOD_LABELS[detailsPayment.method] || detailsPayment.method}</FinanceField>
            <FinanceField label="Сумма">{formatFinanceCurrency(detailsPayment.amount)}</FinanceField>
            <div className="flex justify-between gap-3 pt-1 text-sm">
              <span className="shrink-0 text-ink-muted">Дата</span>
              <PaymentReceiptDateField
                row={detailsPayment}
                todayDate={todayDate}
                saving={savingPaymentId === detailsPayment.id}
                onSave={handlePaymentDateSave}
              />
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deletePayment)}
        onClose={() => {
          if (!deletingPaymentId) setDeletePayment(null);
        }}
        onConfirm={handleDeletePaymentConfirm}
        title="Отменить оплату?"
        message={
          deletePayment
            ? `Поступление № ${deletePayment.sequential_number} на сумму ${formatFinanceCurrency(deletePayment.amount)} по заказ-наряду № ${deletePayment.repair_order_number} будет удалено.`
            : ''
        }
        confirmLabel="Удалить"
        danger
        loading={Boolean(deletingPaymentId)}
      />

      <RepairOrderViewModal
        order={viewRepairOrder}
        loading={viewRepairOrderLoading}
        enablePayment
        wrapperZIndex="var(--sg-z-modal-elevated-shell)"
        onClose={() => setViewRepairOrder(null)}
        onOrderChange={(updated) => setViewRepairOrder(updated)}
      />

      <AutoserviceExpenseModal
        open={Boolean(editExpense)}
        onClose={() => setEditExpense(null)}
        onSubmit={handleUpdateExpense}
        employees={employees}
        employeesLoading={employeesLoading}
        articles={expenseArticles}
        initialData={editExpense}
        dateFrom={dateFrom}
        getEmployeePayrollInfo={getEmployeePayrollInfo}
      />

      <Modal
        open={Boolean(detailsExpense)}
        onClose={() => {
          if (!deletingExpenseId) setDetailsExpense(null);
        }}
        title="Детали расхода"
        size="sm"
        footer={detailsExpense ? (
          <div className="flex flex-wrap justify-end gap-2 max-md:flex-col">
            <Button
              variant="secondary"
              onClick={() => setDetailsExpense(null)}
              disabled={Boolean(deletingExpenseId)}
              className="max-md:min-h-11"
            >
              Закрыть
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setEditExpense(detailsExpense);
                setDetailsExpense(null);
              }}
              disabled={Boolean(deletingExpenseId)}
              className="max-md:min-h-11"
            >
              Редактировать
            </Button>
            <Button
              variant="danger"
              onClick={() => setDeleteExpense(detailsExpense)}
              disabled={Boolean(deletingExpenseId)}
              className="max-md:min-h-11"
            >
              Удалить
            </Button>
          </div>
        ) : null}
      >
        {detailsExpense ? (
          <div className="space-y-1.5">
            <FinanceField label="Статья расхода">{detailsExpense.article_name || detailsExpense.type_label || detailsExpense.type}</FinanceField>
            <FinanceField label="Сумма">{formatFinanceCurrency(detailsExpense.amount)}</FinanceField>
            <FinanceField label="Дата">{formatExpenseDate(detailsExpense.expense_date)}</FinanceField>
            <FinanceField label="Сотрудник">{detailsExpense.employee_name || '—'}</FinanceField>
            <FinanceField label="Ответственный">{detailsExpense.created_by_name || '—'}</FinanceField>
            {detailsExpense.description ? (
              <FinanceField label="Описание">{detailsExpense.description}</FinanceField>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteExpense)}
        onClose={() => {
          if (!deletingExpenseId) setDeleteExpense(null);
        }}
        onConfirm={handleDeleteExpenseConfirm}
        title="Удалить расход?"
        message={
          deleteExpense
            ? `Расход «${deleteExpense.article_name || deleteExpense.type_label}» на сумму ${formatFinanceCurrency(deleteExpense.amount)} будет удалён.`
            : ''
        }
        confirmLabel="Удалить"
        danger
        loading={Boolean(deletingExpenseId)}
      />
    </div>
  );
}
