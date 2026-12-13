import { useEffect, useState } from 'react';
import {
    evakApi,
    formatEvakDateTime,
    formatEvakMoney,
    evakRouteSummary,
} from '../../utils/evakApiClient';
import Toast from '../../components/UI/Toast';
import Modal from '../../components/UI/Modal';
import {
    evakCardClass,
    EvakEmpty,
    evakInputClass,
    evakLabelClass,
    evakPrimaryButtonClass,
    EvakStatusChip,
    evakTableClass,
    evakTbodyClass,
    evakTdClass,
    evakThClass,
    evakTheadClass,
    evakTrClass,
} from './evakUi';
import { EvakPlusIcon } from './evakIcons';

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

const EMPTY_FORM = {
    driver_id: '',
    from: '',
    to: '',
    client_name: '',
    client_phone: '',
    client_car: '',
    distance_km: '',
    price: '',
    comment: '',
};

export default function EvakRidesPage() {
    const [rides, setRides] = useState([]);
    const [drivers, setDrivers] = useState([]);
    const [period, setPeriod] = useState('month');
    const [status, setStatus] = useState('');
    const [driverId, setDriverId] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [toast, setToast] = useState(null);
    const [createOpen, setCreateOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);

    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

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

    const createRide = async (e) => {
        e.preventDefault();
        if (!form.driver_id || !form.from.trim() || !form.to.trim()) {
            setToast({ message: 'Заполните водителя и точки маршрута', variant: 'error' });
            return;
        }
        setSaving(true);
        try {
            const ride = await evakApi('/rides', {
                method: 'POST',
                body: {
                    points: [
                        { address: form.from.trim(), kind: 'start' },
                        { address: form.to.trim(), kind: 'end' },
                    ],
                    driver_id: Number(form.driver_id),
                    client_name: form.client_name.trim() || null,
                    client_phone: form.client_phone.trim() || null,
                    client_car: form.client_car.trim() || null,
                    distance_km: form.distance_km ? Number(form.distance_km) : null,
                    price: form.price ? Number(form.price) : null,
                    comment: form.comment.trim() || null,
                },
            });
            setRides((prev) => [ride, ...prev]);
            setCreateOpen(false);
            setForm(EMPTY_FORM);
            setToast({ message: 'Рейс создан', variant: 'success' });
        } catch (err) {
            setToast({ message: err.message, variant: 'error' });
        } finally {
            setSaving(false);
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

            <button
                type="button"
                onClick={() => setCreateOpen(true)}
                aria-label="Новый рейс"
                className="fixed bottom-20 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg transition hover:bg-brand-700 md:bottom-6 md:right-6"
            >
                <EvakPlusIcon className="h-6 w-6" />
            </button>

            <Modal
                open={createOpen}
                onClose={() => setCreateOpen(false)}
                title="Новый рейс"
            >
                <form onSubmit={createRide} className="space-y-3">
                    <div>
                        <label className={evakLabelClass}>Водитель *</label>
                        <select value={form.driver_id} onChange={setField('driver_id')} className={evakInputClass} required>
                            <option value="">Выберите водителя</option>
                            {drivers.filter((d) => d.role === 'driver').map((d) => (
                                <option key={d.id} value={d.id}>
                                    {[d.first_name, d.last_name].filter(Boolean).join(' ') || d.username}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className={evakLabelClass}>Откуда *</label>
                        <input value={form.from} onChange={setField('from')} className={evakInputClass} placeholder="Адрес подачи" required />
                    </div>
                    <div>
                        <label className={evakLabelClass}>Куда *</label>
                        <input value={form.to} onChange={setField('to')} className={evakInputClass} placeholder="Адрес назначения" required />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={evakLabelClass}>Клиент</label>
                            <input value={form.client_name} onChange={setField('client_name')} className={evakInputClass} />
                        </div>
                        <div>
                            <label className={evakLabelClass}>Телефон</label>
                            <input value={form.client_phone} onChange={setField('client_phone')} className={evakInputClass} />
                        </div>
                    </div>
                    <div>
                        <label className={evakLabelClass}>Авто клиента</label>
                        <input value={form.client_car} onChange={setField('client_car')} className={evakInputClass} placeholder="Марка, госномер" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={evakLabelClass}>Пробег, км</label>
                            <input type="number" min="0" step="0.1" value={form.distance_km} onChange={setField('distance_km')} className={evakInputClass} />
                        </div>
                        <div>
                            <label className={evakLabelClass}>Цена, ₽</label>
                            <input type="number" min="0" step="1" value={form.price} onChange={setField('price')} className={evakInputClass} placeholder="По тарифу" />
                        </div>
                    </div>
                    <div>
                        <label className={evakLabelClass}>Комментарий</label>
                        <input value={form.comment} onChange={setField('comment')} className={evakInputClass} />
                    </div>
                    <button type="submit" disabled={saving} className={`${evakPrimaryButtonClass} w-full`}>
                        {saving ? 'Создание…' : 'Создать рейс'}
                    </button>
                </form>
            </Modal>
        </div>
    );
}
