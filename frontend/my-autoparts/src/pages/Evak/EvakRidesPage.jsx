import { useEffect, useRef, useState } from 'react';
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
    EvakDateFilter,
    evakDateQuery,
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
    const [dateFilter, setDateFilter] = useState('month');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [status, setStatus] = useState('');
    const [driverId, setDriverId] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [toast, setToast] = useState(null);
    const [createOpen, setCreateOpen] = useState(false);
    const [suggestions, setSuggestions] = useState(null); // {field, items}
    const [coords, setCoords] = useState({ from: null, to: null });
    const [route, setRoute] = useState(null);
    const [routeLoading, setRouteLoading] = useState(false);
    const [tariff, setTariff] = useState(null);
    const [priceEdited, setPriceEdited] = useState(false);
    const debounceRef = useRef(null);
    const [editRide, setEditRide] = useState(null);
    const [editForm, setEditForm] = useState(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);

    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    useEffect(() => {
        evakApi('/drivers').then(setDrivers).catch(() => {});
    }, []);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        let query = `/rides?limit=200${evakDateQuery(dateFilter, dateFrom, dateTo)}`;
        if (status) query += `&status=${status}`;
        if (driverId) query += `&driver_id=${driverId}`;
        evakApi(query)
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
    }, [dateFilter, dateFrom, dateTo, status, driverId]);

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
                        { address: form.from.trim(), kind: 'start', ...(coords.from || {}) },
                        { address: form.to.trim(), kind: 'end', ...(coords.to || {}) },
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

    // тариф компании подгружаем один раз при открытии формы создания
    useEffect(() => {
        if (!createOpen || tariff != null) return;
        evakApi('/company').then((c) => setTariff(c.tariff_per_km ? Number(c.tariff_per_km) : null)).catch(() => {});
    }, [createOpen, tariff]);

    const changeAddress = (field) => (e) => {
        const value = e.target.value;
        setForm((f) => ({ ...f, [field]: value }));
        setCoords((c) => ({ ...c, [field]: null }));
        if (debounceRef.current) clearTimeout(debounceRef.current);
        if (value.trim().length < 3) {
            setSuggestions(null);
            return;
        }
        debounceRef.current = setTimeout(async () => {
            try {
                const items = await evakApi(`/geo/suggest?q=${encodeURIComponent(value.trim())}&limit=4`);
                setSuggestions({ field, items: items || [] });
            } catch {
                setSuggestions(null);
            }
        }, 450);
    };

    const pickSuggestion = (item) => {
        if (!suggestions) return;
        setForm((f) => ({ ...f, [suggestions.field]: item.address }));
        setCoords((c) => ({ ...c, [suggestions.field]: { lat: item.lat, lon: item.lon } }));
        setSuggestions(null);
    };

    // расчёт маршрута, когда обе точки геокодированы
    useEffect(() => {
        if (!coords.from || !coords.to) {
            setRoute(null);
            return;
        }
        let cancelled = false;
        setRouteLoading(true);
        evakApi('/geo/route', {
            method: 'POST',
            body: {
                points: [
                    { address: form.from, ...coords.from },
                    { address: form.to, ...coords.to },
                ],
            },
        })
            .then((res) => {
                if (!cancelled) setRoute({ distance_km: Number(res.distance_km), duration_min: res.duration_min });
            })
            .catch(() => {
                if (!cancelled) setRoute(null);
            })
            .finally(() => {
                if (!cancelled) setRouteLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [coords.from, coords.to]); // eslint-disable-line react-hooks/exhaustive-deps

    const calcPrice = route && tariff ? Math.round(route.distance_km * tariff) : null;

    // расчётные дистанция и цена подставляются, пока админ не изменил цену вручную
    useEffect(() => {
        if (!createOpen) return;
        setForm((f) => {
            const next = { ...f };
            if (route) next.distance_km = String(route.distance_km);
            if (!priceEdited) next.price = calcPrice != null ? String(calcPrice) : '';
            return next;
        });
    }, [calcPrice, route, priceEdited, createOpen]); // eslint-disable-line react-hooks/exhaustive-deps

    const openCreate = () => {
        setForm(EMPTY_FORM);
        setCoords({ from: null, to: null });
        setRoute(null);
        setSuggestions(null);
        setPriceEdited(false);
        setCreateOpen(true);
    };

    const openEdit = (ride) => {
        setEditRide(ride);
        setEditForm({
            driver_id: String(ride.driver_id || ''),
            client_name: ride.client_name || '',
            client_phone: ride.client_phone || '',
            client_car: ride.client_car || '',
            distance_km: ride.distance_km != null ? String(ride.distance_km) : '',
            price: ride.price != null ? String(ride.price) : '',
            comment: ride.comment || '',
        });
    };

    const saveEdit = async (e) => {
        e.preventDefault();
        if (!editRide) return;
        setSaving(true);
        try {
            const updated = await evakApi(`/rides/${editRide.id}`, {
                method: 'PATCH',
                body: {
                    driver_id: editForm.driver_id ? Number(editForm.driver_id) : undefined,
                    client_name: editForm.client_name.trim() || null,
                    client_phone: editForm.client_phone.trim() || null,
                    client_car: editForm.client_car.trim() || null,
                    comment: editForm.comment.trim() || null,
                    distance_km: editForm.distance_km ? Number(editForm.distance_km) : null,
                    price: editForm.price ? Number(editForm.price) : null,
                },
            });
            setRides((prev) => prev.map((r) => (r.id === editRide.id ? { ...r, ...updated } : r)));
            setToast({ message: 'Рейс обновлён', variant: 'success' });
            setEditRide(null);
        } catch (err) {
            setToast({ message: err.message, variant: 'error' });
        } finally {
            setSaving(false);
        }
    };

    const editField = (key) => (e) => setEditForm((f) => ({ ...f, [key]: e.target.value }));

    return (
        <div className="space-y-4">
            {toast && <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />}
            {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">{error}</div>}

            {/* Фильтры */}
            <div className="flex flex-wrap items-center gap-2">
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
                <p className="mb-3 text-[11px] text-ink-faint">Нажмите на рейс — откроется редактирование</p>
                {loading && rides.length === 0 ? (
                    <EvakEmpty text="Загрузка…" />
                ) : rides.length === 0 ? (
                    <EvakEmpty text="Рейсы не найдены" />
                ) : (
                    <>
                    {/* Мобильные карточки */}
                    <div className="mt-3 space-y-2.5 md:hidden">
                        {rides.map((ride) => (
                            <div
                                key={ride.id}
                                className={`rounded-xl bg-surface-subtle p-3 ${ride.status !== 'cancelled' ? 'cursor-pointer' : ''}`}
                                onClick={() => ride.status !== 'cancelled' && openEdit(ride)}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <EvakStatusChip status={ride.status} />
                                    <span className="text-[11px] text-ink-faint">{formatEvakDateTime(ride.started_at)}</span>
                                </div>
                                <div className="mt-1.5 text-xs font-bold text-ink">{evakRouteSummary(ride.points)}</div>
                                <div className="mt-0.5 truncate text-[11px] text-ink-muted">
                                    {[ride.driver_name, ride.client_name, ride.client_phone, ride.client_car].filter(Boolean).join(' · ') || 'Клиент не указан'}
                                </div>
                                <div className="mt-2 flex items-center justify-between">
                                    <span className="text-sm font-extrabold text-ink">{formatEvakMoney(ride.price)}</span>
                                    <span className="text-[11px] text-ink-faint">{ride.distance_km != null ? ride.distance_km + ' км' : ''}</span>
                                </div>
                                {ride.status === 'active' && (
                                    <div className="mt-2 flex gap-2 border-t border-line-soft pt-2">
                                        <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); finishRide(ride, 'completed'); }}
                                            className="flex-1 rounded-lg bg-success-50 px-2 py-1.5 text-[11px] font-semibold text-success-700 hover:bg-success-100"
                                        >
                                            Завершить
                                        </button>
                                        <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); finishRide(ride, 'cancelled'); }}
                                            className="flex-1 rounded-lg bg-danger-50 px-2 py-1.5 text-[11px] font-semibold text-danger-700 hover:bg-danger-100"
                                        >
                                            Отмена
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                    {/* Десктопная таблица */}
                    <div className="hidden overflow-x-auto md:block">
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
                                    <tr key={ride.id} className={`${evakTrClass} cursor-pointer`} onClick={() => ride.status !== 'cancelled' && openEdit(ride)}>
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
                                                        onClick={(e) => { e.stopPropagation(); finishRide(ride, 'completed'); }}
                                                        className="rounded-lg bg-success-50 px-2 py-1 text-[11px] font-semibold text-success-700 hover:bg-success-100"
                                                    >
                                                        Завершить
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => { e.stopPropagation(); finishRide(ride, 'cancelled'); }}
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
                    </>
                )}
            </div>

            <button
                type="button"
                onClick={openCreate}
                aria-label="Новый рейс"
                className="fixed bottom-20 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg transition hover:bg-brand-700 md:bottom-6 md:right-6"
            >
                <EvakPlusIcon className="h-6 w-6" />
            </button>

            <Modal
                open={Boolean(editRide)}
                onClose={() => setEditRide(null)}
                title={editRide ? `Рейс №${editRide.id}` : ''}
            >
                {editRide && editForm && (
                    <form onSubmit={saveEdit} className="space-y-3">
                        <div className="rounded-xl bg-surface-subtle px-3 py-2 text-xs text-ink-muted">
                            <div className="font-semibold text-ink">{evakRouteSummary(editRide.points)}</div>
                            <div className="mt-0.5">{formatEvakDateTime(editRide.started_at)} · <EvakStatusChip status={editRide.status} /></div>
                        </div>
                        <div>
                            <label className={evakLabelClass}>Водитель</label>
                            <select value={editForm.driver_id} onChange={editField('driver_id')} className={evakInputClass}>
                                {drivers.filter((d) => d.role === 'driver').map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {[d.first_name, d.last_name].filter(Boolean).join(' ') || d.username}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={evakLabelClass}>Клиент</label>
                                <input value={editForm.client_name} onChange={editField('client_name')} className={evakInputClass} />
                            </div>
                            <div>
                                <label className={evakLabelClass}>Телефон</label>
                                <input value={editForm.client_phone} onChange={editField('client_phone')} className={evakInputClass} />
                            </div>
                        </div>
                        <div>
                            <label className={evakLabelClass}>Авто клиента</label>
                            <input value={editForm.client_car} onChange={editField('client_car')} className={evakInputClass} placeholder="Марка, госномер" />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={evakLabelClass}>Пробег, км</label>
                                <input type="number" min="0" step="0.1" value={editForm.distance_km} onChange={editField('distance_km')} className={evakInputClass} />
                            </div>
                            <div>
                                <label className={evakLabelClass}>Цена, ₽</label>
                                <input type="number" min="0" step="1" value={editForm.price} onChange={editField('price')} className={evakInputClass} placeholder="Без цены" />
                            </div>
                        </div>
                        <div>
                            <label className={evakLabelClass}>Комментарий</label>
                            <input value={editForm.comment} onChange={editField('comment')} className={evakInputClass} />
                        </div>
                        <button type="submit" disabled={saving} className={`${evakPrimaryButtonClass} w-full`}>
                            {saving ? 'Сохранение…' : 'Сохранить изменения'}
                        </button>
                    </form>
                )}
            </Modal>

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
                    {['from', 'to'].map((field) => (
                        <div key={field} className="relative">
                            <label className={evakLabelClass}>{field === 'from' ? 'Откуда *' : 'Куда *'}</label>
                            <input
                                value={form[field]}
                                onChange={changeAddress(field)}
                                className={evakInputClass}
                                placeholder={field === 'from' ? 'Адрес подачи' : 'Адрес назначения'}
                                autoComplete="off"
                                required
                            />
                            {suggestions && suggestions.field === field && suggestions.items.length > 0 && (
                                <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-[10px] border border-line bg-white shadow-lg">
                                    {suggestions.items.map((item, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => pickSuggestion(item)}
                                            className="block w-full border-b border-line-soft px-3 py-2 text-left text-xs text-ink last:border-0 hover:bg-surface-muted"
                                        >
                                            {item.address}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {coords[field] && <div className="mt-0.5 text-[10px] text-success-600">адрес найден на карте</div>}
                        </div>
                    ))}

                    {(route || routeLoading) && (
                        <div className="rounded-xl bg-brand-50 px-3.5 py-2.5 text-xs">
                            {routeLoading && !route ? (
                                <span className="text-ink-muted">Рассчитываем маршрут…</span>
                            ) : route ? (
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                                    <span className="font-bold text-ink">{route.distance_km} км</span>
                                    <span className="text-ink-muted">
                                        в пути ~{route.duration_min >= 60 ? Math.floor(route.duration_min / 60) + ' ч ' + (route.duration_min % 60) + ' мин' : route.duration_min + ' мин'}
                                    </span>
                                    {calcPrice != null && <span className="font-bold text-brand-700">расчёт: {formatEvakMoney(calcPrice)}</span>}
                                </div>
                            ) : null}
                            {tariff != null && route ? <div className="mt-0.5 text-[10px] text-ink-faint">по тарифу {formatEvakMoney(tariff)}/км — цена подставлена, можно изменить</div> : null}
                        </div>
                    )}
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
                            <input type="number" min="0" step="1" value={form.price} onChange={(e) => { setPriceEdited(true); setField('price')(e); }} className={evakInputClass} placeholder="По тарифу" />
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
