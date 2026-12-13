import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { evakApi, setEvakToken, EVAK_PATH_ADMIN } from '../../utils/evakApiClient';
import { EvakTruckIcon } from './evakIcons';

const inputClass =
    'w-full rounded-xl border border-line bg-white px-4 py-3 text-[15px] text-ink outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20';
const labelClass = 'mb-1.5 block text-[13px] font-medium text-ink-soft';

export default function EvakLoginPage() {
    const navigate = useNavigate();
    const [form, setForm] = useState({ username: '', password: '' });
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            const data = await evakApi('/auth/login', {
                method: 'POST',
                auth: false,
                body: { username: form.username, password: form.password },
            });
            if (data?.user?.role === 'driver') {
                setError('Это учётная запись водителя. Водители работают в мобильном приложении — вход в админ-панель недоступен.');
                return;
            }
            setEvakToken(data.access_token);
            navigate(EVAK_PATH_ADMIN, { replace: true });
        } catch (err) {
            setError(err.message || 'Ошибка входа');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex min-h-screen items-center justify-center bg-surface-muted px-4 py-10">
            <div className="w-full max-w-[400px]">
                <div className="mb-8 text-center">
                    <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-brand-600 text-white"><EvakTruckIcon className="h-10 w-10" /></div>
                    <h1 className="text-[28px] font-extrabold text-ink">Эвакуатор</h1>
                    <p className="mt-1 text-sm text-ink-muted">Учёт рейсов, расходов и прибыли</p>
                </div>

                <div className="rounded-2xl border border-line bg-white p-6 shadow-sm">
                    <form onSubmit={submit} className="space-y-4">
                        <div>
                            <label className={labelClass}>Email администратора</label>
                            <input
                                type="email"
                                className={inputClass}
                                value={form.username}
                                onChange={set('username')}
                                required
                                autoComplete="username"
                                placeholder="name@example.ru"
                            />
                        </div>
                        <div>
                            <label className={labelClass}>Пароль</label>
                            <input
                                type="password"
                                className={inputClass}
                                value={form.password}
                                onChange={set('password')}
                                required
                                autoComplete="current-password"
                                placeholder="Пароль от кабинета «Свой Гараж»"
                            />
                        </div>

                        {error && (
                            <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">
                                {error}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full rounded-xl bg-brand-600 py-3.5 text-[16px] font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
                        >
                            {loading ? 'Подождите…' : 'Войти'}
                        </button>
                    </form>
                </div>
                <p className="mt-6 text-center text-xs text-ink-faint">
                    Вход администратора — по email и паролю от кабинета «Свой Гараж». Водители работают в мобильном приложении.
                </p>
            </div>
        </div>
    );
}
