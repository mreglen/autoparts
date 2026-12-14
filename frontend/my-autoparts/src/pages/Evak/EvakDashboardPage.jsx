import { useEffect, useState } from 'react';
import {
    evakApi,
    formatEvakDateTime,
    formatEvakMoney,
    evakRouteSummary,
} from '../../utils/evakApiClient';
import { evakCardClass, EvakDateFilter, evakDateQuery, EvakEmpty, EvakStatusChip, evakTableClass, evakTbodyClass, evakTdClass, evakThClass, evakTheadClass, evakTrClass } from './evakUi';
import { EvakChartIcon, EvakTruckIcon, EvakTrendUpIcon, EvakWalletIcon } from './evakIcons';

const KPI_TONES = [
    ['bg-success-50 text-success-600', EvakTrendUpIcon],
    ['bg-danger-50 text-danger-600', EvakWalletIcon],
    ['bg-brand-50 text-brand-600', EvakChartIcon],
    ['bg-warning-50 text-warning-600', EvakTruckIcon],
];

export default function EvakDashboardPage() {
    const [dash, setDash] = useState(null);
    const [rides, setRides] = useState([]);
    const [error, setError] = useState('');
    const [dateFilter, setDateFilter] = useState('month');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');

    useEffect(() => {
        let cancelled = false;
        const dq = evakDateQuery(dateFilter, dateFrom, dateTo);
        Promise.all([
            evakApi(`/dashboard?x=1${dq}`),
            evakApi(`/rides?limit=7${dq}`),
        ])
            .then(([dashData, ridesData]) => {
                if (cancelled) return;
                setDash(dashData);
                setRides(Array.isArray(ridesData) ? ridesData : []);
            })
            .catch((err) => {
                if (!cancelled) setError(err.message);
            });
        return () => {
            cancelled = true;
        };
    }, [dateFilter, dateFrom, dateTo]);

    if (error) {
        return <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">{error}</div>;
    }
    if (!dash) {
        return <div className="py-16 text-center text-sm text-ink-faint">Загрузка…</div>;
    }

    const kpis = [
        ['Выручка', formatEvakMoney(dash.revenue)],
        ['Расходы', formatEvakMoney(dash.expenses_total)],
        ['Прибыль', formatEvakMoney(dash.profit)],
        ['Рейсов', String(dash.rides_count ?? 0)],
    ];
    const daily = dash.revenue_by_day || [];
    const maxDay = Math.max(1, ...daily.map((d) => Number(d.total) || 0));

    return (
        <div className="space-y-5">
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
            {/* KPI */}
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                {kpis.map(([label, value], i) => (
                    <div key={label} className={`${evakCardClass} p-5`}>
                        <div className="flex items-center gap-3">
                            <div className={`flex h-10 w-10 items-center justify-center rounded-[10px] ${KPI_TONES[i][0]}`}>
                                {(() => { const Icon = KPI_TONES[i][1]; return <Icon className="h-5 w-5" />; })()}
                            </div>
                            <div>
                                <div className="text-[13px] font-medium text-ink-muted">{label}</div>
                                <div className="text-xl font-extrabold text-ink">{value}</div>
                            </div>
                        </div>
                        {i === 3 && dash.active_count > 0 && (
                            <div className="mt-1.5 text-[11px] text-ink-faint">{dash.active_count} активных сейчас</div>
                        )}
                        {i === 2 && dash.cost_per_km != null && (
                            <div className="mt-1.5 text-[11px] text-ink-faint">расход {dash.cost_per_km} ₽/км</div>
                        )}
                    </div>
                ))}
            </div>

            <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
                {/* График выручки */}
                <div className={`${evakCardClass} p-5`}>
                    <h2 className="text-[15px] font-bold text-ink">Выручка по дням</h2>
                    <p className="text-[11px] text-ink-faint">за выбранный период</p>
                    {daily.length === 0 ? (
                        <EvakEmpty text="Пока нет завершённых рейсов" />
                    ) : (
                        <div className="mt-4 flex h-44 items-end gap-2 overflow-x-auto">
                            {daily.map((d, idx) => (
                                <div key={d.day} className="flex min-w-7 flex-1 flex-col items-center justify-end gap-1 self-stretch">
                                    <div
                                        title={`${d.day}: ${formatEvakMoney(d.total)}`}
                                        className={`w-full max-w-8 rounded-t-md ${idx === daily.length - 1 ? 'bg-brand-600' : 'bg-brand-100'}`}
                                        style={{ height: `${Math.max(4, Math.round((Number(d.total) / maxDay) * 100))}%` }}
                                    />
                                    <span className="text-[9px] text-ink-faint">{Number(d.day.slice(-2))}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Активные рейсы */}
                <div className={`${evakCardClass} p-5`}>
                    <div className="flex items-center justify-between">
                        <h2 className="text-[15px] font-bold text-ink">Активные рейсы</h2>
                        {dash.active_count > 0 && (
                            <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700">
                                {dash.active_count} в пути
                            </span>
                        )}
                    </div>
                    <div className="mt-3 space-y-2.5">
                        {(dash.active_rides || []).length === 0 && <EvakEmpty text="Нет активных рейсов" />}
                        {(dash.active_rides || []).map((ride) => (
                            <div key={ride.id} className="rounded-xl bg-surface-subtle p-3">
                                <div className="text-xs font-semibold text-brand-700">
                                    {ride.driver_name || 'Водитель'} · выехал {formatEvakDateTime(ride.started_at).split(',').pop()?.trim() || ''}
                                </div>
                                <div className="mt-1 truncate text-xs font-semibold text-ink">{evakRouteSummary(ride.points)}</div>
                                <div className="mt-0.5 text-[11px] text-ink-muted">
                                    {[ride.client_name, ride.client_car].filter(Boolean).join(' · ') || 'Клиент не указан'}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Последние рейсы */}
            <div className={`${evakCardClass} p-5`}>
                <h2 className="text-[15px] font-bold text-ink">Последние рейсы</h2>
                {rides.length === 0 ? (
                    <EvakEmpty text="Рейсов пока не было" />
                ) : (
                    <>
                    {/* Мобильные карточки */}
                    <div className="mt-3 space-y-2 md:hidden">
                        {rides.map((ride) => (
                            <div key={ride.id} className="rounded-xl bg-surface-subtle p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <EvakStatusChip status={ride.status} />
                                    <span className="text-[11px] text-ink-faint">{formatEvakDateTime(ride.started_at)}</span>
                                </div>
                                <div className="mt-1.5 text-xs font-bold text-ink">{evakRouteSummary(ride.points)}</div>
                                <div className="mt-0.5 truncate text-[11px] text-ink-muted">
                                    {[ride.driver_name, ride.client_name, ride.client_car].filter(Boolean).join(' · ') || 'Клиент не указан'}
                                </div>
                                <div className="mt-1.5 flex items-center justify-between">
                                    <span className="text-sm font-extrabold text-ink">{formatEvakMoney(ride.price)}</span>
                                    <span className="text-[11px] text-ink-faint">{ride.distance_km != null ? ride.distance_km + ' км' : ''}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                    {/* Десктопная таблица */}
                    <div className="mt-3 hidden overflow-x-auto md:block">
                        <table className={evakTableClass}>
                            <thead>
                                <tr className={evakTheadClass}>
                                    <th className={`${evakThClass} w-28`}>Дата</th>
                                    <th className={`${evakThClass} w-28`}>Водитель</th>
                                    <th className={`${evakThClass} w-40`}>Клиент</th>
                                    <th className={evakThClass}>Маршрут</th>
                                    <th className={`${evakThClass} w-14`}>Км</th>
                                    <th className={`${evakThClass} w-24`}>Сумма</th>
                                    <th className={`${evakThClass} w-24`}>Статус</th>
                                </tr>
                            </thead>
                            <tbody className={evakTbodyClass}>
                                {rides.map((ride) => (
                                    <tr key={ride.id} className={evakTrClass}>
                                        <td className={evakTdClass}>{formatEvakDateTime(ride.started_at)}</td>
                                        <td className={evakTdClass}>{ride.driver_name || '—'}</td>
                                        <td className={`${evakTdClass} truncate`}>{[ride.client_name, ride.client_car].filter(Boolean).join(' · ') || '—'}</td>
                                        <td className={`${evakTdClass} truncate`}>{evakRouteSummary(ride.points)}</td>
                                        <td className={evakTdClass}>{ride.distance_km ?? '—'}</td>
                                        <td className={`${evakTdClass} font-semibold`}>{formatEvakMoney(ride.price)}</td>
                                        <td className={evakTdClass}><EvakStatusChip status={ride.status} /></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    </>
                )}
            </div>
        </div>
    );
}
