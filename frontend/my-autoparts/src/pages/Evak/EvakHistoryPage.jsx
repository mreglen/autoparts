import { useEffect, useState } from 'react';
import {
    evakApi,
    formatEvakMoney,
    evakRouteSummary,
} from '../../utils/evakApiClient';
import { evakCardClass, evakCategoryLabel, EvakEmpty } from './evakUi';
import { EvakCategoryIcon, EvakTruckIcon } from './evakIcons';

const PERIOD_OPTIONS = [
    ['week', 'Неделя'],
    ['month', 'Месяц'],
    ['all', 'Всё время'],
];

const ItemIcon = ({ item }) => (
    item.kind === 'expense'
        ? <EvakCategoryIcon category={item.expense?.category} className="h-4 w-4 text-ink-soft" />
        : <EvakTruckIcon className="h-4 w-4 text-ink-soft" />
);

const itemTitle = (item) => {
    if (item.kind === 'expense') return `Расход: ${evakCategoryLabel(item.expense?.category)}`;
    if (item.kind === 'ride_cancelled') return 'Рейс отменён';
    return 'Рейс завершён';
};

const itemSubtitle = (item) => {
    if (item.kind === 'expense') {
        return [item.expense?.comment, item.expense?.driver_name].filter(Boolean).join(' · ') || '—';
    }
    const ride = item.ride || {};
    return [evakRouteSummary(ride.points), ride.client_name && `клиент ${ride.client_name}`, ride.client_car]
        .filter(Boolean)
        .join(' · ');
};

const itemAmount = (item) => {
    if (item.kind === 'expense') return { text: `−${formatEvakMoney(item.expense?.amount)}`, tone: 'text-danger-600' };
    if (item.kind === 'ride_cancelled') return { text: '', tone: 'text-ink-faint' };
    return { text: `+${formatEvakMoney(item.ride?.price)}`, tone: 'text-success-600' };
};

const groupKey = (dateStr) => {
    const date = new Date(dateStr);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const sameDay = (a, b) => a.toDateString() === b.toDateString();
    if (sameDay(date, today)) return 'Сегодня';
    if (sameDay(date, yesterday)) return 'Вчера';
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
};

export default function EvakHistoryPage() {
    const [items, setItems] = useState([]);
    const [dash, setDash] = useState(null);
    const [period, setPeriod] = useState('month');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        Promise.all([
            evakApi(`/history?period=${period}&limit=150`),
            evakApi(`/dashboard?period=${period}`),
        ])
            .then(([historyData, dashData]) => {
                if (cancelled) return;
                setItems(Array.isArray(historyData) ? historyData : []);
                setDash(dashData);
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
    }, [period]);

    const groups = [];
    items.forEach((item) => {
        const key = groupKey(item.date);
        const last = groups[groups.length - 1];
        if (last && last.key === key) {
            last.items.push(item);
        } else {
            groups.push({ key, items: [item] });
        }
    });

    return (
        <div className="space-y-4">
            {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">{error}</div>}

            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex overflow-hidden rounded-full border border-line bg-white">
                    {PERIOD_OPTIONS.map(([key, label]) => (
                        <button
                            key={key}
                            type="button"
                            onClick={() => setPeriod(key)}
                            className={`px-4 py-2 text-xs font-semibold transition ${period === key ? 'bg-brand-600 text-white' : 'text-ink-soft hover:bg-surface-muted'}`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                {dash && (
                    <div className={`${evakCardClass} flex items-center gap-6 px-5 py-2.5 text-xs`}>
                        <span>Выручка <b className="text-success-600">{formatEvakMoney(dash.revenue)}</b></span>
                        <span>Расходы <b className="text-danger-600">{formatEvakMoney(dash.expenses_total)}</b></span>
                        <span>Прибыль <b className="text-brand-600">{formatEvakMoney(dash.profit)}</b></span>
                        {dash.avg_check != null && <span className="hidden lg:inline">Средний чек <b>{formatEvakMoney(dash.avg_check)}</b></span>}
                    </div>
                )}
            </div>

            {loading && items.length === 0 ? (
                <EvakEmpty text="Загрузка…" />
            ) : items.length === 0 ? (
                <EvakEmpty text="За этот период операций не было" />
            ) : (
                groups.map((group) => (
                    <div key={group.key}>
                        <h2 className="mb-2 text-[13px] font-bold text-ink-soft">{group.key}</h2>
                        <div className="space-y-2">
                            {group.items.map((item, idx) => {
                                const amount = itemAmount(item);
                                return (
                                    <div key={idx} className={`${evakCardClass} flex items-center gap-3 px-4 py-3`}>
                                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-subtle">
                                            <ItemIcon item={item} />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="text-xs font-semibold text-ink">{itemTitle(item)}</div>
                                            <div className="truncate text-[11px] text-ink-muted">{itemSubtitle(item)}</div>
                                        </div>
                                        <div className="shrink-0 text-right">
                                            {amount.text && <div className={`text-sm font-bold ${amount.tone}`}>{amount.text}</div>}
                                            <div className="text-[10px] text-ink-faint">
                                                {new Date(item.date).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ))
            )}
        </div>
    );
}
