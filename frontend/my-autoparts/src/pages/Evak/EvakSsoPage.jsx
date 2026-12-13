import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { evakApi, setEvakToken, EVAK_PATH_ADMIN, EVAK_PATH_LOGIN } from '../../utils/evakApiClient';
import { EvakWarningIcon } from './evakIcons';

export default function EvakSsoPage() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const [error, setError] = useState('');

    useEffect(() => {
        const token = searchParams.get('token') || '';
        if (!token) {
            setError('Некорректная ссылка перехода');
            return;
        }
        let cancelled = false;
        evakApi('/sso/exchange', { method: 'POST', auth: false, body: { token } })
            .then((data) => {
                if (cancelled) return;
                setEvakToken(data.access_token);
                navigate(EVAK_PATH_ADMIN, { replace: true });
            })
            .catch((err) => {
                if (!cancelled) setError(err.message || 'Не удалось войти');
            });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <div className="flex min-h-screen items-center justify-center bg-surface-muted px-4">
            <div className="w-full max-w-sm rounded-2xl border border-line bg-white p-8 text-center shadow-sm">
                {error ? (
                    <>
                        <div className="mb-3 flex justify-center text-warning-600"><EvakWarningIcon className="h-8 w-8" /></div>
                        <p className="text-sm text-ink">{error}</p>
                        <button
                            type="button"
                            onClick={() => navigate(EVAK_PATH_LOGIN, { replace: true })}
                            className="mt-5 w-full rounded-xl bg-brand-600 py-3 text-sm font-semibold text-white hover:bg-brand-700"
                        >
                            Войти вручную
                        </button>
                    </>
                ) : (
                    <>
                        <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
                        <p className="text-sm text-ink-muted">Входим в админку эвакуатора…</p>
                    </>
                )}
            </div>
        </div>
    );
}
