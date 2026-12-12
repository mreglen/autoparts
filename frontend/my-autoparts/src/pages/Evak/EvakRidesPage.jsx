import { useEffect, useState } from 'react';
import {
    evakApi,
    formatEvakDateTime,
    formatEvakMoney,
    evakRouteSummary,
} from '../../utils/evakApiClient';
import Toast from '../../components/UI/Toast';
import {
    evakCardClass,
    EvakEmpty,
    evakInputClass,
    EvakStatusChip,
    evakTableClass,
    evakTbodyClass,
    evakTdClass,
    evakThClass,
    evakTheadClass,
    evakTrClass,
} from './evakUi';

const PERIOD_OPTIONS = [
    ['week', 'Неделя'],
    ['month', 'Месяц'],
    ['all', 'Всё время'],
];

const STATUS_OPTIONS = [
    ['', 'Все статусы'],
    ['active', 'В пути'],
    ['completed', 'Завершённые'],
    ['cancelled', 'Отменённые'],
];

export default function EvakRidesPage() {
    const [rides, setRides] = useState([]);
    const [drivers, setDrivers] = useState([]);
    const [period, setPeriod] = useState('month');
    const [status, setStatus] = useState('');
    const [driverId, setDriverId] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [toast, setToast] = useState(null);

    useEffect(() => {
        evakApi('/drivers').then(setDrivers).catch(() => {});
    }, []);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        const params = new URLSearchParams({ period, limit: '200' });
        if (status) params.set('status', status);
        if (driverId) params.set('driver_id', driverId);
        evakApi(`/rides?${params}`)
            .then((data) => {
                if (!cancelled) setRides(Array.isArray(data) ? data : []);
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
    }, [period, status, driverId]);

    const finishRide = async (ride, newStatus) => {
        try {
            await evakApi(`/rides/${ride.id}/finish`, { method: 'POST', body: { status: newStatus } });
            setRides((prev) => prev.map((r) => (r.id === ride.id ? { ...r, status: newStatus } : r)));
            setToast({ message: newStatus === 'completed' ? 'Рейс завершён' : 'Рейс отменён', variant: 'success' });
        } catch (err) {
            setToast({ message: err.message, variant: 'error' });
        }
    };

    return (
        <div className="space-y-4">
            {toast && <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />}
            {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">{error}</div>}

            {/* Фильтры */}
            <div className="flex flex-wrap items-center gap-2">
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
                <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${evakInputClass} w-auto`}>
                    {STATUS_OPTIONS.map(([key, label]) => (
                        <option key={key} value={key}>{label}</option>
                    ))}
                </select>
                <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className={`${evakInputClass} w-auto`}>
                    <option value="">Все водители</option>
                    {drivers.filter((d) => d.role === 'driver').map((d) => (
                        <option key={d.id} value={d.id}>
                            {[d.first_name, d.last_name].filter(Boolean).join(' ') || d.username}
                        </option>
                    ))}
                </select>
            </div>

            <div className={`${evakCardClass} p-5`}>
                {loading && rides.length === 0 ? (
                    <EvakEmpty text="Загрузка…" />
                ) : rides.length === 0 ? (
                    <EvakEmpty text="Рейсы не найдены" />
                ) : (
                    <div className="overflow-x-auto">
                        <table className={evakTableClass}>
                            <thead>
                                <tr className={evakTheadClass}>
                                    <th className={`${evakThClass} w-28`}>Дата</th>
                                    <th className={`${evakThClass} w-28`}>Водитель</th>
                                    <th className={`${evakThClass} w-32`}>Клиент</th>
                                    <th className={`${evakThClass} w-36`}>Телефон</th>
                                    <th className={evakThClass}>Маршрут</th>
                                    <th className={`${evakThClass} w-14`}>Км</th>
                                    <th className={`${evakThClass} w-24`}>Сумма</th>
                                    <th className={`${evakThClass} w-24`}>Статус</th>
                                    <th className={`${evakThClass} w-28`}></th>
                                </tr>
                            </thead>
                            <tbody className={evakTbodyClass}>
                                {rides.map((ride) => (
                                    <tr key={ride.id} className={evakTrClass}>
                                        <td className={evakTdClass}>{formatEvakDateTime(ride.started_at)}</td>
                                        <td className={evakTdClass}>{ride.driver_name || '—'}</td>
                                        <td className={`${evakTdClass} truncate`}>
                                            {ride.client_name || '—'}
                                            {ride.client_car && <span className="text-ink-faint"> · {ride.client_car}</span>}
                                        </td>
                                        <td className={evakTdClass}>{ride.client_phone || '—'}</td>
                                        <td className={`${evakTdClass} truncate`} title={evakRouteSummary(ride.points)}>
                                            {evakRouteSummary(ride.points)}
                                        </td>
                                        <td className={evakTdClass}>{ride.distance_km ?? '—'}</td>
                                        <td className={`${evakTdClass} font-semibold`}>{formatEvakMoney(ride.price)}</td>
                                        <td className={evakTdClass}><EvakStatusChip status={ride.status} /></td>
                                        <td className={`${evakTdClass} text-right`}>
                                            {ride.status === 'active' && (
                                                <span className="space-x-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => finishRide(ride, 'completed')}
                                                        className="rounded-lg bg-success-50 px-2 py-1 text-[11px] font-semibold text-success-700 hover:bg-success-100"
                                                    >
                                                        Завершить
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => finishRide(ride, 'cancelled')}
                                                        className="rounded-lg bg-danger-50 px-2 py-1 text-[11px] font-semibold text-danger-700 hover:bg-danger-100"
                                                    >
                                                        Отмена
                                                    </button>
                                                </span>
                                            )}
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
