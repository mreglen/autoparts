import { useEffect, useState } from 'react';
import { evakApi, formatEvakDateTime, formatEvakMoney } from '../../utils/evakApiClient';
import Toast from '../../components/UI/Toast';
import Modal, { ConfirmDialog } from '../../components/UI/Modal';
import {
    evakCardClass,
    evakCategoryLabel,
    EvakDateFilter,
    evakDateQuery,
    EvakEmpty,
    evakInputClass,
    evakLabelClass,
    evakPrimaryButtonClass,
    evakTableClass,
    evakTbodyClass,
    evakTdClass,
    evakThClass,
    evakTheadClass,
    evakTrClass,
} from './evakUi';
import { EvakPlusIcon, EvakXIcon } from './evakIcons';

const CATEGORY_ORDER = ['fuel', 'repair', 'wash', 'tires', 'other'];
const CATEGORY_TONES = {
    fuel: 'bg-brand-600',
    repair: 'bg-warning-600',
    wash: 'bg-success-600',
    tires: 'bg-accent-600',
    other: 'bg-ink-faint',
};

export default function EvakExpensesPage() {
    const [dash, setDash] = useState(null);
    const [expenses, setExpenses] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [toast, setToast] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [drivers, setDrivers] = useState([]);
    const [createOpen, setCreateOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [reloadNonce, setReloadNonce] = useState(0);
    const [form, setForm] = useState({ driver_id: '', category: 'fuel', amount: '', expense_date: '', comment: '' });
    const [deleting, setDeleting] = useState(false);
    const [dateFilter, setDateFilter] = useState('month');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');

    useEffect(() => {
        evakApi('/drivers').then((data) => setDrivers(Array.isArray(data) ? data : [])).catch(() => {});
    }, []);

    useEffect(() => {
        let cancelled = false;
        const dq = evakDateQuery(dateFilter, dateFrom, dateTo);
        Promise.all([
            evakApi(`/dashboard?x=1${dq}`),
            evakApi(`/expenses?limit=200${dq}`),
        ])
            .then(([dashData, expensesData]) => {
                if (cancelled) return;
                setDash(dashData);
                setExpenses(Array.isArray(expensesData) ? expensesData : []);
            })
            .catch((err) => {
                if (!cancelled) setError(err.message);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [dateFilter, dateFrom, dateTo, reloadNonce]);

    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const createExpense = async (e) => {
        e.preventDefault();
        if (!form.amount || Number(form.amount) <= 0) {
            setToast({ message: 'Укажите сумму расхода', variant: 'error' });
            return;
        }
        setSaving(true);
        try {
            await evakApi('/expenses', {
                method: 'POST',
                body: {
                    category: form.category,
                    amount: Number(form.amount),
                    comment: form.comment.trim() || null,
                    expense_date: form.expense_date ? new Date(form.expense_date).toISOString() : null,
                    driver_id: form.driver_id ? Number(form.driver_id) : null,
                },
            });
            setToast({ message: 'Расход добавлен', variant: 'success' });
            setCreateOpen(false);
            setForm({ driver_id: '', category: 'fuel', amount: '', expense_date: '', comment: '' });
            setReloadNonce((n) => n + 1);
        } catch (err) {
            setToast({ message: err.message, variant: 'error' });
        } finally {
            setSaving(false);
        }
    };

    const removeExpense = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await evakApi(`/expenses/${deleteTarget.id}`, { method: 'DELETE' });
            setExpenses((prev) => prev.filter((e) => e.id !== deleteTarget.id));
            setToast({ message: 'Расход удалён', variant: 'success' });
            setDeleteTarget(null);
        } catch (err) {
            setToast({ message: err.message, variant: 'error' });
        } finally {
            setDeleting(false);
        }
    };

    const byCategory = dash?.expenses_by_category || [];
    const maxCategory = Math.max(1, ...byCategory.map((c) => Number(c.total) || 0));
    const sortedCategories = [...byCategory].sort(
        (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category),
    );
    const byTruck = dash?.expenses_by_truck || [];

    return (
        <div className="space-y-4">
            <EvakDateFilter
                filter={dateFilter}
                onFilterChange={setDateFilter}
                dateFrom={dateFrom}
                dateTo={dateTo}
                onDatesChange={(from, to) => {
                    setDateFrom(from);
                    setDateTo(to);
                }}
            />
        <div className="grid gap-5 xl:grid-cols-[340px_1fr]">
            {toast && <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />}
            {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 xl:col-span-2">{error}</div>}

            {/* Сводка */}
            <div className={`${evakCardClass} h-fit p-5`}>
                <h2 className="text-[15px] font-bold text-ink">Сводка за период</h2>
                <div className="mt-2 text-3xl font-extrabold text-ink">{formatEvakMoney(dash?.expenses_total)}</div>
                <div className="mt-1 text-xs text-ink-muted">{expenses.length} операций за период</div>

                <h3 className="mt-6 text-[10px] font-bold uppercase tracking-wide text-ink-faint">По категориям</h3>
                <div className="mt-2 space-y-4">
                    {sortedCategories.length === 0 && <div className="py-3 text-xs text-ink-faint">Нет данных</div>}
                    {sortedCategories.map((cat) => (
                        <div key={cat.category}>
                            <div className="flex items-center justify-between text-[13px]">
                                <span className="font-medium text-ink-soft">{evakCategoryLabel(cat.category)}</span>
                                <span className="font-bold text-ink">{formatEvakMoney(cat.total)}</span>
                            </div>
                            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-subtle">
                                <div
                                    className={`h-full rounded-full ${CATEGORY_TONES[cat.category] || 'bg-ink-faint'}`}
                                    style={{ width: `${Math.max(2, Math.round((Number(cat.total) / maxCategory) * 100))}%` }}
                                />
                            </div>
                        </div>
                    ))}
                </div>

                {byTruck.length > 0 && (
                    <>
                        <h3 className="mt-6 text-[10px] font-bold uppercase tracking-wide text-ink-faint">По эвакуаторам</h3>
                        <div className="mt-2 space-y-2">
                            {byTruck.map((row) => (
                                <div key={row.truck_id} className="flex items-center justify-between rounded-[10px] bg-surface-subtle px-3 py-2.5 text-xs">
                                    <span className="font-semibold text-ink">{row.truck_label || `Эвакуатор #${row.truck_id}`}</span>
                                    <span className="font-bold text-danger-600">{formatEvakMoney(row.total)}</span>
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </div>

            {/* Операции */}
            <div className={`${evakCardClass} p-5`}>
                <h2 className="text-[15px] font-bold text-ink">Операции</h2>
                {loading && expenses.length === 0 ? (
                    <EvakEmpty text="Загрузка…" />
                ) : expenses.length === 0 ? (
                    <EvakEmpty text="Расходов пока не было" />
                ) : (
                    <>
                    {/* Мобильные карточки */}
                    <div className="mt-3 space-y-2 md:hidden">
                        {expenses.map((expense) => (
                            <div key={expense.id} className="flex items-center gap-3 rounded-xl bg-surface-subtle px-3 py-2.5">
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold text-ink">{evakCategoryLabel(expense.category)}</div>
                                    <div className="truncate text-[11px] text-ink-muted">
                                        {[formatEvakDateTime(expense.expense_date), expense.driver_name, expense.comment].filter(Boolean).join(' · ')}
                                    </div>
                                </div>
                                <div className="shrink-0 text-right">
                                    <div className="text-sm font-bold text-danger-600">{formatEvakMoney(expense.amount)}</div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setDeleteTarget(expense)}
                                    className="shrink-0 rounded-lg p-1.5 text-ink-faint transition hover:bg-danger-50 hover:text-danger-700"
                                    aria-label="Удалить расход"
                                >
                                    <EvakXIcon className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        ))}
                    </div>
                    {/* Десктопная таблица */}
                    <div className="mt-3 hidden overflow-x-auto md:block">
                        <table className={evakTableClass}>
                            <thead>
                                <tr className={evakTheadClass}>
                                    <th className={`${evakThClass} w-24`}>Дата</th>
                                    <th className={`${evakThClass} w-32`}>Водитель</th>
                                    <th className={`${evakThClass} w-28`}>Категория</th>
                                    <th className={evakThClass}>Описание</th>
                                    <th className={`${evakThClass} w-24`}>Сумма</th>
                                    <th className={`${evakThClass} w-16`}></th>
                                </tr>
                            </thead>
                            <tbody className={evakTbodyClass}>
                                {expenses.map((expense) => (
                                    <tr key={expense.id} className={evakTrClass}>
                                        <td className={evakTdClass}>{formatEvakDateTime(expense.expense_date).split(',')[0]}</td>
                                        <td className={evakTdClass}>{expense.driver_name || '—'}</td>
                                        <td className={evakTdClass}>{evakCategoryLabel(expense.category)}</td>
                                        <td className={`${evakTdClass} truncate`}>{expense.comment || '—'}</td>
                                        <td className={`${evakTdClass} font-bold text-danger-600`}>{formatEvakMoney(expense.amount)}</td>
                                        <td className={`${evakTdClass} text-right`}>
                                            <button
                                                type="button"
                                                onClick={() => setDeleteTarget(expense)}
                                                className="rounded-lg p-1.5 text-ink-faint transition hover:bg-danger-50 hover:text-danger-700"
                                                aria-label="Удалить расход"
                                            >
                                                <EvakXIcon className="h-3.5 w-3.5" />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    </>
                )}
            </div>
        </div>

            <button
                type="button"
                onClick={() => setCreateOpen(true)}
                aria-label="Добавить расход"
                className="fixed bottom-20 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg transition hover:bg-brand-700 md:bottom-6 md:right-6"
            >
                <EvakPlusIcon className="h-6 w-6" />
            </button>

            <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Новый расход">
                <form onSubmit={createExpense} className="space-y-3">
                    <div>
                        <label className={evakLabelClass}>Водитель</label>
                        <select value={form.driver_id} onChange={setField('driver_id')} className={evakInputClass}>
                            <option value="">Я (админ)</option>
                            {drivers.filter((d) => d.role === 'driver').map((d) => (
                                <option key={d.id} value={d.id}>
                                    {[d.first_name, d.last_name].filter(Boolean).join(' ') || d.username}
                                </option>
                            ))}
                        </select>
                        <p className="mt-1 text-[11px] text-ink-faint">эвакуатор подставится автоматически по водителю</p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={evakLabelClass}>Категория</label>
                            <select value={form.category} onChange={setField('category')} className={evakInputClass}>
                                {['fuel', 'repair', 'wash', 'tires', 'other'].map((c) => (
                                    <option key={c} value={c}>{evakCategoryLabel(c)}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className={evakLabelClass}>Сумма, ₽ *</label>
                            <input type="number" min="1" step="1" required value={form.amount} onChange={setField('amount')} className={evakInputClass} />
                        </div>
                    </div>
                    <div>
                        <label className={evakLabelClass}>Дата и время</label>
                        <input type="datetime-local" value={form.expense_date} onChange={setField('expense_date')} className={evakInputClass} />
                        <p className="mt-1 text-[11px] text-ink-faint">пусто = сейчас</p>
                    </div>
                    <div>
                        <label className={evakLabelClass}>Комментарий</label>
                        <input value={form.comment} onChange={setField('comment')} className={evakInputClass} placeholder="Например: заправка перед рейсом" />
                    </div>
                    <button type="submit" disabled={saving} className={`${evakPrimaryButtonClass} w-full`}>
                        {saving ? 'Сохранение…' : 'Добавить расход'}
                    </button>
                </form>
            </Modal>

            <ConfirmDialog
                open={Boolean(deleteTarget)}
                onClose={() => {
                    if (!deleting) setDeleteTarget(null);
                }}
                onConfirm={removeExpense}
                title="Удалить расход?"
                message={
                    deleteTarget
                        ? `${evakCategoryLabel(deleteTarget.category)} на сумму ${formatEvakMoney(deleteTarget.amount)} будет удалён без возможности восстановления.`
                        : ''
                }
                confirmLabel="Удалить"
                danger
                loading={deleting}
            />
        </div>
    );
}
