import { useEffect, useState } from 'react';
import { evakApi } from '../../utils/evakApiClient';
import Toast from '../../components/UI/Toast';
import {
    evakCardClass,
    EvakEmpty,
    evakInputClass,
    evakLabelClass,
    evakPrimaryButtonClass,
} from './evakUi';
import { EvakTruckIcon } from './evakIcons';

const emptyDriverForm = { username: '', password: '', first_name: '', last_name: '', phone: '' };
const emptyTruckForm = { plate_number: '', model: '', driver_user_id: '' };

export default function EvakDriversPage() {
    const [drivers, setDrivers] = useState([]);
    const [trucks, setTrucks] = useState([]);
    const [company, setCompany] = useState(null);
    const [driverForm, setDriverForm] = useState(emptyDriverForm);
    const [truckForm, setTruckForm] = useState(emptyTruckForm);
    const [tariff, setTariff] = useState('');
    const [error, setError] = useState('');
    const [toast, setToast] = useState(null);
    const [saving, setSaving] = useState('');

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

    const toggleDriver = async (driver) => {
        try {
            await evakApi(`/drivers/${driver.id}`, { method: 'PATCH', body: { is_active: !driver.is_active } });
            load();
        } catch (err) {
            showError(err);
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

    const driverName = (d) => [d.first_name, d.last_name].filter(Boolean).join(' ') || d.username;

    return (
        <div className="grid gap-5 xl:grid-cols-2">
            {toast && <Toast message={toast.message} variant={toast.variant} onClose={() => setToast(null)} />}
            {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700 xl:col-span-2">{error}</div>}

            {/* Водители */}
            <div className={`${evakCardClass} p-5`}>
                <h2 className="text-[15px] font-bold text-ink">Водители</h2>
                <p className="mt-0.5 text-[11px] text-ink-muted">Водитель входит только в мобильное приложение по логину и паролю</p>

                <div className="mt-3 space-y-2">
                    {drivers.filter((d) => d.role === 'driver').length === 0 && <EvakEmpty text="Водителей пока нет" />}
                    {drivers.filter((d) => d.role === 'driver').map((driver) => (
                        <div key={driver.id} className="flex items-center gap-3 rounded-xl bg-surface-subtle px-3 py-2.5">
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                                {driverName(driver).slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold text-ink">{driverName(driver)}</div>
                                <div className="text-[11px] text-ink-muted">
                                    логин <b>{driver.username}</b>{driver.phone ? ` · ${driver.phone}` : ''}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => toggleDriver(driver)}
                                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                    driver.is_active ? 'bg-success-50 text-success-700' : 'bg-danger-50 text-danger-700'
                                }`}
                            >
                                {driver.is_active ? 'Активен' : 'Отключён'}
                            </button>
                        </div>
                    ))}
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
        </div>
    );
}
