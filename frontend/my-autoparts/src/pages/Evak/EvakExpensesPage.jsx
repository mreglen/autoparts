import { useEffect, useState } from 'react';
import { evakApi, formatEvakDateTime, formatEvakMoney } from '../../utils/evakApiClient';
import Toast from '../../components/UI/Toast';
import {
    evakCardClass,
    evakCategoryLabel,
    EvakEmpty,
    evakTableClass,
    evakTbodyClass,
    evakTdClass,
    evakThClass,
    evakTheadClass,
    evakTrClass,
} from './evakUi';
import { EvakXIcon } from './evakIcons';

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

    useEffect(() => {
        let cancelled = false;
        Promise.all([
            evakApi('/dashboard?period=month'),
            evakApi('/expenses?period=month&limit=200'),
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
    }, []);

    const removeExpense = async (expense) => {
        try {
            await evakApi(`/expenses/${expense.id}`, { method: 'DELETE' });
            setExpenses((prev) => prev.filter((e) => e.id !== expense.id));
            setToast({ message: 'Расход удалён', variant: 'success' });
        } catch (err) {
            setToast({ message: err.message, variant: 'error' });
        }
    };

    const byCategory = dash?.expenses_by_category || [];
    const maxCategory = Math.max(1, ...byCategory.map((c) => Number(c.total) || 0));
    const sortedCategories = [...byCategory].sort(
        (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category),
    );
    const byTruck = dash?.expenses_by_truck || [];

    return (
        <div className="grid gap-5 xl:grid-cols-[340px_1fr]">
            {toast && <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />}
            {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 xl:col-span-2">{error}</div>}

            {/* Сводка */}
            <div className={`${evakCardClass} h-fit p-5`}>
                <h2 className="text-[15px] font-bold text-ink">Сводка за месяц</h2>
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
                    <div className="mt-3 overflow-x-auto">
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
                                                onClick={() => removeExpense(expense)}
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
                )}
            </div>
        </div>
    );
}
