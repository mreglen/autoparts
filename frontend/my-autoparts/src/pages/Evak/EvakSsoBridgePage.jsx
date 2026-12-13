import { useEffect, useState } from 'react';
import { apiRequest } from '../../utils/apiClient';
import { EvakTruckIcon } from './evakIcons';

// Мост SSO: директор автосервиса нажимает «Эвакуатор» в меню кабинета —
// здесь выпускаем одноразовый токен и перебрасываем в админку эвакуатора.
export default function EvakSsoBridgePage() {
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;
        apiRequest('/evak/sso/mint', { method: 'POST', body: JSON.stringify({}) })
            .then((data) => {
                if (cancelled) return;
                if (data?.sso_url) {
                    window.location.assign(data.sso_url);
                } else {
                    setError('Не удалось получить ссылку перехода');
                }
            })
            .catch((err) => {
                if (!cancelled) setError(err?.message || 'Переход доступен только директору организации');
            });
        return () => {
            cancelled = true;
        };
    }, []);

    return (
        <div className="flex min-h-[50vh] items-center justify-center px-4">
            <div className="w-full max-w-sm rounded-2xl border border-line bg-white p-8 text-center shadow-sm">
                {error ? (
                    <>
                        <div className="mb-3 flex justify-center text-ink-faint"><EvakTruckIcon className="h-8 w-8" /></div>
                        <p className="text-sm text-ink">{error}</p>
                    </>
                ) : (
                    <>
                        <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
                        <p className="text-sm text-ink-muted">Открываем админку эвакуатора…</p>
                    </>
                )}
            </div>
        </div>
    );
}
