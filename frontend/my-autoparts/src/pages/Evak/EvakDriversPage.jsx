import { useEffect, useState } from 'react';
import {
    evakApi,
    formatEvakDateTime,
    formatEvakMoney,
    evakRouteSummary,
} from '../../utils/evakApiClient';
import Toast from '../../components/UI/Toast';
import Modal, { ConfirmDialog } from '../../components/UI/Modal';
import {
    evakCardClass,
    EvakEmpty,
    evakInputClass,
    evakLabelClass,
    evakPrimaryButtonClass,
    EvakStatusChip,
    evakCategoryLabel,
} from './evakUi';
import { EvakTruckIcon } from './evakIcons';

const emptyDriverForm = { username: '', password: '', first_name: '', last_name: '', phone: '' };
const emptyTruckForm = { plate_number: '', model: '', driver_user_id: '' };
const emptyEditForm = { first_name: '', last_name: '', phone: '', password: '' };

const driverName = (d) => [d?.first_name, d?.last_name].filter(Boolean).join(' ') || d?.username || '';

export default function EvakDriversPage() {
    const [drivers, setDrivers] = useState([]);
    const [trucks, setTrucks] = useState([]);
    const [company, setCompany] = useState(null);
    const [driverForm, setDriverForm] = useState(emptyDriverForm);
    const [truckForm, setTruckForm] = useState(emptyTruckForm);
    const [tariff, setTariff] = useState('');
    const [error, setError] = useState('');
    const [toast, setToast] = useState(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [saving, setSaving] = useState('');

    const [selected, setSelected] = useState(null);
    const [editForm, setEditForm] = useState(emptyEditForm);
    const [boundTruckIds, setBoundTruckIds] = useState([]);
    const [history, setHistory] = useState(null);

    const load = () => {
        Promise.all([evakApi('/drivers'), evakApi('/trucks'), evakApi('/company')])
            .then(([driversData, trucksData, companyData]) => {
                setDrivers(driversData || []);
                setTrucks(trucksData || []);
                setCompany(companyData);
                setTariff(String(companyData?.tariff_per_km ?? ''));
            })
            .catch((err) => setError(err.message));
    };

    useEffect(load, []);

    const showError = (err) => setToast({ message: err.message, variant: 'error' });

    const openDriver = (driver) => {
        setSelected(driver);
        setEditForm({
            first_name: driver.first_name || '',
            last_name: driver.last_name || '',
            phone: driver.phone || '',
            password: '',
        });
        setBoundTruckIds(trucks.filter((t) => t.driver_user_id === driver.id).map((t) => t.id));
        setHistory(null);
        const params = `driver_id=${driver.id}&period=all&limit=100`;
        Promise.all([evakApi(`/rides?${params}`), evakApi(`/expenses?${params}`)])
            .then(([ridesData, expensesData]) => {
                const events = [
                    ...(ridesData || []).map((r) => ({ kind: 'ride', date: r.finished_at || r.started_at, ride: r })),
                    ...(expensesData || []).map((e) => ({ kind: 'expense', date: e.expense_date, expense: e })),
                ];
                events.sort((a, b) => String(b.date).localeCompare(String(a.date)));
                setHistory(events.slice(0, 50));
            })
            .catch(() => setHistory([]));
    };

    const closeDriver = () => {
        setSelected(null);
        setHistory(null);
    };

    const addDriver = async (e) => {
        e.preventDefault();
        setSaving('driver');
        try {
            await evakApi('/drivers', { method: 'POST', body: driverForm });
            setDriverForm(emptyDriverForm);
            setToast({ message: 'Водитель добавлен. Передайте ему логин и пароль для входа в приложение.', variant: 'success' });
            load();
        } catch (err) {
            showError(err);
        } finally {
            setSaving('');
        }
    };

    const saveDriver = async () => {
        if (!selected) return;
        setSaving('edit');
        try {
            const body = {
                first_name: editForm.first_name,
                last_name: editForm.last_name,
                phone: editForm.phone,
            };
            if (editForm.password.trim()) body.password = editForm.password.trim();
            const updated = await evakApi(`/drivers/${selected.id}`, { method: 'PATCH', body });
            setToast({ message: 'Данные водителя сохранены', variant: 'success' });
            setSelected((prev) => (prev ? { ...prev, ...updated } : prev));
            setEditForm((p) => ({ ...p, password: '' }));
            load();
        } catch (err) {
            showError(err);
        } finally {
            setSaving('');
        }
    };

    const toggleDriver = async (driver) => {
        try {
            await evakApi(`/drivers/${driver.id}`, { method: 'PATCH', body: { is_active: !driver.is_active } });
            if (selected?.id === driver.id) setSelected((prev) => (prev ? { ...prev, is_active: !driver.is_active } : prev));
            load();
        } catch (err) {
            showError(err);
        }
    };

    const deleteDriver = async () => {
        if (!selected) return;
        setSaving('delete');
        try {
            await evakApi(`/drivers/${selected.id}`, { method: 'DELETE' });
            setToast({ message: 'Водитель удалён', variant: 'success' });
            closeDriver();
            load();
        } catch (err) {
            showError(err);
        } finally {
            setSaving('');
        }
    };

    const toggleTruckBinding = (truckId) => {
        setBoundTruckIds((prev) => (prev.includes(truckId) ? prev.filter((id) => id !== truckId) : [...prev, truckId]));
    };

    const saveTruckBindings = async () => {
        if (!selected) return;
        setSaving('bindings');
        try {
            const current = trucks.filter((t) => t.driver_user_id === selected.id).map((t) => t.id);
            const toBind = boundTruckIds.filter((id) => !current.includes(id));
            const toUnbind = current.filter((id) => !boundTruckIds.includes(id));
            await Promise.all([
                ...toBind.map((id) => evakApi(`/trucks/${id}`, { method: 'PATCH', body: { driver_user_id: selected.id } })),
                ...toUnbind.map((id) => evakApi(`/trucks/${id}`, { method: 'PATCH', body: { driver_user_id: null } })),
            ]);
            setToast({ message: 'Привязка эвакуаторов сохранена', variant: 'success' });
            load();
        } catch (err) {
            showError(err);
        } finally {
            setSaving('');
        }
    };

    const addTruck = async (e) => {
        e.preventDefault();
        setSaving('truck');
        try {
            await evakApi('/trucks', {
                method: 'POST',
                body: {
                    plate_number: truckForm.plate_number,
                    model: truckForm.model || undefined,
                    driver_user_id: truckForm.driver_user_id ? Number(truckForm.driver_user_id) : undefined,
                },
            });
            setTruckForm(emptyTruckForm);
            setToast({ message: 'Эвакуатор добавлен', variant: 'success' });
            load();
        } catch (err) {
            showError(err);
        } finally {
            setSaving('');
        }
    };

    const saveTariff = async (e) => {
        e.preventDefault();
        setSaving('tariff');
        try {
            await evakApi('/company', { method: 'PATCH', body: { tariff_per_km: tariff } });
            setToast({ message: 'Тариф сохранён', variant: 'success' });
        } catch (err) {
            showError(err);
        } finally {
            setSaving('');
        }
    };

    const currentBindings = selected ? trucks.filter((t) => t.driver_user_id === selected.id).map((t) => t.id) : [];
    const bindingsDirty = selected
        && (boundTruckIds.some((id) => !currentBindings.includes(id)) || currentBindings.some((id) => !boundTruckIds.includes(id)));

    return (
        <div className="grid gap-5 xl:grid-cols-2">
            {toast && <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />}
            {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 xl:col-span-2">{error}</div>}

            {/* Водители */}
            <div className={`${evakCardClass} p-5`}>
                <h2 className="text-[15px] font-bold text-ink">Водители</h2>
                <p className="mt-0.5 text-[11px] text-ink-muted">Нажмите на водителя — данные, эвакуаторы, история, удаление</p>

                <div className="mt-3 space-y-2">
                    {drivers.filter((d) => d.role === 'driver').length === 0 && <EvakEmpty text="Водителей пока нет" />}
                    {drivers.filter((d) => d.role === 'driver').map((driver) => {
                        const driverTrucks = trucks.filter((t) => t.driver_user_id === driver.id);
                        return (
                            <button
                                key={driver.id}
                                type="button"
                                onClick={() => openDriver(driver)}
                                className="flex w-full items-center gap-3 rounded-xl bg-surface-subtle px-3 py-2.5 text-left transition hover:bg-surface-muted"
                            >
                                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                                    {driverName(driver).slice(0, 2).toUpperCase()}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold text-ink">{driverName(driver)}</div>
                                    <div className="text-[11px] text-ink-muted">
                                        логин <b>{driver.username}</b>{driver.phone ? ` · ${driver.phone}` : ''}
                                    </div>
                                    {driverTrucks.length > 0 && (
                                        <div className="mt-0.5 truncate text-[10px] text-ink-faint">
                                            {driverTrucks.map((t) => t.plate_number).join(', ')}
                                        </div>
                                    )}
                                </div>
                                <span className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                    driver.is_active ? 'bg-success-50 text-success-700' : 'bg-danger-50 text-danger-700'
                                }`}>
                                    {driver.is_active ? 'Активен' : 'Отключён'}
                                </span>
                            </button>
                        );
                    })}
                </div>

                <form onSubmit={addDriver} className="mt-4 space-y-3 border-t border-line-soft pt-4">
                    <h3 className="text-[13px] font-bold text-ink">Добавить водителя</h3>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={evakLabelClass}>Имя</label>
                            <input className={evakInputClass} value={driverForm.first_name} onChange={(e) => setDriverForm((p) => ({ ...p, first_name: e.target.value }))} />
                        </div>
                        <div>
                            <label className={evakLabelClass}>Фамилия</label>
                            <input className={evakInputClass} value={driverForm.last_name} onChange={(e) => setDriverForm((p) => ({ ...p, last_name: e.target.value }))} />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className={evakLabelClass}>Логин *</label>
                            <input className={evakInputClass} required minLength={3} value={driverForm.username} onChange={(e) => setDriverForm((p) => ({ ...p, username: e.target.value }))} />
                        </div>
                        <div>
                            <label className={evakLabelClass}>Пароль *</label>
                            <input className={evakInputClass} required minLength={6} value={driverForm.password} onChange={(e) => setDriverForm((p) => ({ ...p, password: e.target.value }))} />
                        </div>
                    </div>
                    <div>
                        <label className={evakLabelClass}>Телефон</label>
                        <input className={evakInputClass} value={driverForm.phone} onChange={(e) => setDriverForm((p) => ({ ...p, phone: e.target.value }))} />
                    </div>
                    <button type="submit" disabled={saving === 'driver'} className={evakPrimaryButtonClass}>
                        {saving === 'driver' ? 'Сохранение…' : 'Добавить водителя'}
                    </button>
                </form>
            </div>

            <div className="space-y-5">
                {/* Эвакуаторы */}
                <div className={`${evakCardClass} p-5`}>
                    <h2 className="text-[15px] font-bold text-ink">Эвакуаторы</h2>
                    <div className="mt-3 space-y-2">
                        {trucks.length === 0 && <EvakEmpty text="Эвакуаторов пока нет" />}
                        {trucks.map((truck) => (
                            <div key={truck.id} className="flex items-center gap-3 rounded-xl bg-surface-subtle px-3 py-2.5">
                                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><EvakTruckIcon className="h-5 w-5" /></div>
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold text-ink">{truck.plate_number}{truck.model ? ` · ${truck.model}` : ''}</div>
                                    <div className="text-[11px] text-ink-muted">{truck.driver_name || 'Водитель не назначен'}</div>
                                </div>
                            </div>
                        ))}
                    </div>

                    <form onSubmit={addTruck} className="mt-4 space-y-3 border-t border-line-soft pt-4">
                        <h3 className="text-[13px] font-bold text-ink">Добавить эвакуатор</h3>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className={evakLabelClass}>Госномер *</label>
                                <input className={evakInputClass} required minLength={4} placeholder="А123ВС77" value={truckForm.plate_number} onChange={(e) => setTruckForm((p) => ({ ...p, plate_number: e.target.value }))} />
                            </div>
                            <div>
                                <label className={evakLabelClass}>Модель</label>
                                <input className={evakInputClass} placeholder="ГАЗель Next" value={truckForm.model} onChange={(e) => setTruckForm((p) => ({ ...p, model: e.target.value }))} />
                            </div>
                        </div>
                        <div>
                            <label className={evakLabelClass}>Водитель</label>
                            <select className={evakInputClass} value={truckForm.driver_user_id} onChange={(e) => setTruckForm((p) => ({ ...p, driver_user_id: e.target.value }))}>
                                <option value="">Не назначен</option>
                                {drivers.filter((d) => d.role === 'driver' && d.is_active).map((d) => (
                                    <option key={d.id} value={d.id}>{driverName(d)}</option>
                                ))}
                            </select>
                        </div>
                        <button type="submit" disabled={saving === 'truck'} className={evakPrimaryButtonClass}>
                            {saving === 'truck' ? 'Сохранение…' : 'Добавить эвакуатор'}
                        </button>
                    </form>
                </div>

                {/* Тариф */}
                <div className={`${evakCardClass} p-5`}>
                    <h2 className="text-[15px] font-bold text-ink">Настройки компании</h2>
                    <form onSubmit={saveTariff} className="mt-3 flex items-end gap-3">
                        <div className="flex-1">
                            <label className={evakLabelClass}>Тариф, ₽/км</label>
                            <input className={evakInputClass} type="number" min="1" step="1" value={tariff} onChange={(e) => setTariff(e.target.value)} />
                            <p className="mt-1 text-[11px] text-ink-faint">Используется для авторасчёта стоимости рейса в приложении водителя</p>
                        </div>
                        <button type="submit" disabled={saving === 'tariff'} className={evakPrimaryButtonClass}>
                            {saving === 'tariff' ? '…' : 'Сохранить'}
                        </button>
                    </form>
                    {company && (
                        <div className="mt-3 text-xs text-ink-muted">
                            Компания: <b className="text-ink">{company.name}</b>
                        </div>
                    )}
                </div>
            </div>

            {/* Карточка водителя */}
            <Modal open={!!selected} onClose={closeDriver} title={selected ? driverName(selected) : ''} size="lg">
                {selected && (
                    <div className="space-y-5">
                        {/* Данные */}
                        <div>
                            <div className="mb-2 flex items-center justify-between">
                                <h3 className="text-[13px] font-bold text-ink">Данные</h3>
                                <button
                                    type="button"
                                    onClick={() => toggleDriver(selected)}
                                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                        selected.is_active ? 'bg-success-50 text-success-700' : 'bg-danger-50 text-danger-700'
                                    }`}
                                >
                                    {selected.is_active ? 'Активен — нажмите, чтобы отключить' : 'Отключён — нажмите, чтобы включить'}
                                </button>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={evakLabelClass}>Имя</label>
                                    <input className={evakInputClass} value={editForm.first_name} onChange={(e) => setEditForm((p) => ({ ...p, first_name: e.target.value }))} />
                                </div>
                                <div>
                                    <label className={evakLabelClass}>Фамилия</label>
                                    <input className={evakInputClass} value={editForm.last_name} onChange={(e) => setEditForm((p) => ({ ...p, last_name: e.target.value }))} />
                                </div>
                            </div>
                            <div className="mt-3 grid grid-cols-2 gap-3">
                                <div>
                                    <label className={evakLabelClass}>Телефон</label>
                                    <input className={evakInputClass} value={editForm.phone} onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))} />
                                </div>
                                <div>
                                    <label className={evakLabelClass}>Новый пароль</label>
                                    <input className={evakInputClass} minLength={6} placeholder="Оставьте пустым — не менять" value={editForm.password} onChange={(e) => setEditForm((p) => ({ ...p, password: e.target.value }))} />
                                </div>
                            </div>
                            <div className="mt-1 text-[11px] text-ink-faint">логин: <b>{selected.username}</b></div>
                            <button type="button" onClick={saveDriver} disabled={saving === 'edit'} className={`${evakPrimaryButtonClass} mt-3`}>
                                {saving === 'edit' ? 'Сохранение…' : 'Сохранить данные'}
                            </button>
                        </div>

                        {/* Эвакуаторы водителя */}
                        <div className="border-t border-line-soft pt-4">
                            <h3 className="text-[13px] font-bold text-ink">Эвакуаторы водителя</h3>
                            <p className="mt-0.5 text-[11px] text-ink-muted">Можно привязать несколько — водитель выбирает машину при рейсе</p>
                            <div className="mt-2 space-y-1.5">
                                {trucks.length === 0 && <div className="text-xs text-ink-faint">Эвакуаторов нет — добавьте их на этой же странице</div>}
                                {trucks.map((truck) => {
                                    const occupiedByOther = truck.driver_user_id && truck.driver_user_id !== selected.id;
                                    return (
                                        <label key={truck.id} className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs ${occupiedByOther ? 'opacity-50' : 'cursor-pointer hover:bg-surface-subtle'}`}>
                                            <input
                                                type="checkbox"
                                                className="h-4 w-4 accent-brand-600"
                                                checked={boundTruckIds.includes(truck.id)}
                                                disabled={!!occupiedByOther}
                                                onChange={() => toggleTruckBinding(truck.id)}
                                            />
                                            <span className="font-semibold text-ink">{truck.plate_number}</span>
                                            {truck.model && <span className="text-ink-muted">{truck.model}</span>}
                                            {occupiedByOther && <span className="ml-auto text-[10px] text-ink-faint">у {truck.driver_name}</span>}
                                        </label>
                                    );
                                })}
                            </div>
                            {bindingsDirty && (
                                <button type="button" onClick={saveTruckBindings} disabled={saving === 'bindings'} className={`${evakPrimaryButtonClass} mt-3`}>
                                    {saving === 'bindings' ? 'Сохранение…' : 'Сохранить привязку'}
                                </button>
                            )}
                        </div>

                        {/* История */}
                        <div className="border-t border-line-soft pt-4">
                            <h3 className="text-[13px] font-bold text-ink">История</h3>
                            {history === null ? (
                                <div className="py-4 text-center text-xs text-ink-faint">Загрузка…</div>
                            ) : history.length === 0 ? (
                                <div className="py-4 text-center text-xs text-ink-faint">Рейсов и расходов пока не было</div>
                            ) : (
                                <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-1">
                                    {history.map((event, idx) => event.kind === 'ride' ? (
                                        <div key={`r${event.ride.id}-${idx}`} className="flex items-center gap-2 rounded-lg bg-surface-subtle px-2.5 py-2">
                                            <EvakStatusChip status={event.ride.status} />
                                            <div className="min-w-0 flex-1">
                                                <div className="truncate text-xs font-semibold text-ink">{evakRouteSummary(event.ride.points)}</div>
                                                <div className="text-[10px] text-ink-faint">{formatEvakDateTime(event.ride.started_at)}</div>
                                            </div>
                                            <div className="text-xs font-bold text-success-700">{event.ride.price ? `+${formatEvakMoney(event.ride.price)}` : ''}</div>
                                        </div>
                                    ) : (
                                        <div key={`e${event.expense.id}-${idx}`} className="flex items-center gap-2 rounded-lg bg-surface-subtle px-2.5 py-2">
                                            <span className="inline-block whitespace-nowrap rounded-full bg-warning-50 px-2.5 py-1 text-[11px] font-semibold text-warning-700">Расход</span>
                                            <div className="min-w-0 flex-1">
                                                <div className="truncate text-xs font-semibold text-ink">{evakCategoryLabel(event.expense.category)}{event.expense.comment ? ` · ${event.expense.comment}` : ''}</div>
                                                <div className="text-[10px] text-ink-faint">{formatEvakDateTime(event.expense.expense_date)}</div>
                                            </div>
                                            <div className="text-xs font-bold text-warning-700">-{formatEvakMoney(event.expense.amount)}</div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Удаление */}
                        <div className="border-t border-line-soft pt-4">
                            <button
                                type="button"
                                onClick={() => setConfirmDelete(true)}
                                disabled={saving === 'delete'}
                                className="rounded-[10px] bg-danger-50 px-4 py-2.5 text-sm font-semibold text-danger-700 transition hover:bg-danger-100 disabled:opacity-60"
                            >
                                {saving === 'delete' ? 'Удаление…' : 'Удалить водителя'}
                            </button>
                            <p className="mt-1.5 text-[11px] text-ink-faint">Удалить можно только водителя без рейсов и расходов — иначе отключите его</p>
                        </div>
                    </div>
                )}
            </Modal>

            <ConfirmDialog
                open={confirmDelete && Boolean(selected)}
                onClose={() => {
                    if (saving !== 'delete') setConfirmDelete(false);
                }}
                onConfirm={async () => {
                    await deleteDriver();
                    setConfirmDelete(false);
                }}
                title="Удалить водителя?"
                message={
                    selected
                        ? `Водитель «${driverName(selected)}» будет удалён без возможности восстановления. Возможно, только если у него нет рейсов и расходов — иначе отключите его.`
                        : ''
                }
                confirmLabel="Удалить"
                danger
                loading={saving === 'delete'}
            />
        </div>
    );
}
