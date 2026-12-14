// Клиент API продукта «Эвакуатор» — полностью отдельный от основного apiClient.
// Свой токен (localStorage evak_token), никакой связи с redux-auth основного сайта.

const resolveBase = () => {
    let fromEnv = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
    if (!fromEnv || /(?:127\.0\.0\.1|localhost)(?::\d+)?/.test(fromEnv)) {
        if (typeof window !== 'undefined' && window.location?.origin) {
            return `${window.location.origin}/server/api`;
        }
        return '/server/api';
    }
    return fromEnv;
};

const TOKEN_KEY = 'evak_token';

export const getEvakToken = () => {
    try {
        return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
        return '';
    }
};

export const setEvakToken = (token) => {
    try {
        if (token) {
            localStorage.setItem(TOKEN_KEY, token);
        } else {
            localStorage.removeItem(TOKEN_KEY);
        }
    } catch {
        // ignore
    }
};

export const evakLogout = () => setEvakToken('');

export async function evakApi(path, { method = 'GET', body, auth = true } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (auth) {
        const token = getEvakToken();
        if (token) headers.Authorization = `Bearer ${token}`;
    }
    const resp = await fetch(`${resolveBase()}/evak${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (resp.status === 401 && auth) {
        setEvakToken('');
    }
    let data = null;
    try {
        data = await resp.json();
    } catch {
        data = null;
    }
    if (!resp.ok) {
        const message = data?.detail || `Ошибка ${resp.status}`;
        const error = new Error(typeof message === 'string' ? message : 'Ошибка запроса');
        error.status = resp.status;
        throw error;
    }
    return data;
}

// Кириллические пути продукта (React Router v7 декодирует pathname перед матчингом)
export const EVAK_PATH_ROOT = '/эвакуатор';
export const EVAK_PATH_LOGIN = '/эвакуатор/вход';
export const EVAK_PATH_SSO = '/эвакуатор/sso';
export const EVAK_PATH_ADMIN = '/эвакуатор/admin';

export const EVAK_CATEGORY_LABELS = {
    fuel: 'Топливо',
    repair: 'Ремонт',
    wash: 'Мойка',
    tires: 'Шины',
    other: 'Прочее',
};

export const EVAK_RIDE_STATUS_LABELS = {
    active: 'В пути',
    completed: 'Завершён',
    cancelled: 'Отменён',
};

export const formatEvakMoney = (value) => {
    if (value === null || value === undefined || value === '') return '—';
    const num = Number(value);
    if (!Number.isFinite(num)) return '—';
    return `${num.toLocaleString('ru-RU', { maximumFractionDigits: 0 })} ₽`;
};

export const formatEvakDateTime = (value) => {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export const stripEvakPostcodes = (addr) =>
    String(addr || '')
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part && !/^\d{6}$/.test(part))
        .join(', ');

export const evakRouteSummary = (points) => {
    if (!Array.isArray(points) || points.length === 0) return '—';
    const short = (addr) => stripEvakPostcodes(addr).split(',').slice(0, 2).join(',').trim();
    const first = points[0];
    const last = points[points.length - 1];
    const middle = points.length > 2 ? ` (+${points.length - 2})` : '';
    return `${short(first.address)} →${middle} ${short(last.address)}`;
};
