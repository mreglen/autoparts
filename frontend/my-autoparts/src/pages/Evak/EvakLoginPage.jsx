import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { evakApi, setEvakToken, EVAK_PATH_ADMIN } from '../../utils/evakApiClient';

const inputClass =
    'w-full rounded-xl border border-line bg-white px-4 py-3 text-[15px] text-ink outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20';
const labelClass = 'mb-1.5 block text-[13px] font-medium text-ink-soft';

export default function EvakLoginPage() {
    const navigate = useNavigate();
    const [mode, setMode] = useState('login'); // login | register
    const [form, setForm] = useState({ username: '', password: '', company_name: '', first_name: '', last_name: '', phone: '' });
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

    const handleAuthResponse = (data) => {
        if (data?.user?.role === 'driver') {
            setError('Вы зарегистрированы как водитель. Водители работают в мобильном приложении — вход в админ-панель недоступен.');
            return;
        }
        setEvakToken(data.access_token);
        navigate(EVAK_PATH_ADMIN, { replace: true });
    };

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            const data = mode === 'login'
                ? await evakApi('/auth/login', { method: 'POST', auth: false, body: { username: form.username, password: form.password } })
                : await evakApi('/auth/register-company', {
                    method: 'POST',
                    auth: false,
                    body: {
                        company_name: form.company_name,
                        username: form.username,
                        password: form.password,
                        first_name: form.first_name || undefined,
                        last_name: form.last_name || undefined,
                        phone: form.phone || undefined,
                    },
                });
            handleAuthResponse(data);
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
                    <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-brand-600 text-4xl">🚛</div>
                    <h1 className="text-[28px] font-extrabold text-ink">Эвакуатор</h1>
                    <p className="mt-1 text-sm text-ink-muted">Учёт рейсов, расходов и прибыли</p>
                </div>

                <div className="rounded-2xl border border-line bg-white p-6 shadow-sm">
                    <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-surface-subtle p-1">
                        {[['login', 'Вход'], ['register', 'Регистрация']].map(([key, label]) => (
                            <button
                                key={key}
                                type="button"
                                onClick={() => { setMode(key); setError(''); }}
                                className={`rounded-lg py-2 text-sm font-semibold transition ${
                                    mode === key ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                                }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>

                    <form onSubmit={submit} className="space-y-4">
                        {mode === 'register' && (
                            <>
                                <div>
                                    <label className={labelClass}>Название компании</label>
                                    <input className={inputClass} value={form.company_name} onChange={set('company_name')} required placeholder="ЭвакТранс" />
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className={labelClass}>Имя</label>
                                        <input className={inputClass} value={form.first_name} onChange={set('first_name')} />
                                    </div>
                                    <div>
                                        <label className={labelClass}>Фамилия</label>
                                        <input className={inputClass} value={form.last_name} onChange={set('last_name')} />
                                    </div>
                                </div>
                                <div>
                                    <label className={labelClass}>Телефон</label>
                                    <input className={inputClass} value={form.phone} onChange={set('phone')} placeholder="+7 …" />
                                </div>
                            </>
                        )}
                        <div>
                            <label className={labelClass}>Логин</label>
                            <input className={inputClass} value={form.username} onChange={set('username')} required autoComplete="username" />
                        </div>
                        <div>
                            <label className={labelClass}>Пароль</label>
                            <input type="password" className={inputClass} value={form.password} onChange={set('password')} required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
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
                            {loading ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Создать компанию'}
                        </button>
                    </form>
                </div>
                <p className="mt-6 text-center text-xs text-ink-faint">Админ-панель для владельцев эвакуаторов</p>
            </div>
        </div>
    );
}
