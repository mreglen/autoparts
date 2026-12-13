import { createContext, useContext, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
    evakApi,
    evakLogout,
    getEvakToken,
    EVAK_PATH_ADMIN,
    EVAK_PATH_LOGIN,
} from '../../utils/evakApiClient';
import {
    EvakDashboardIcon,
    EvakDriversIcon,
    EvakHistoryIcon,
    EvakRidesIcon,
    EvakTruckIcon,
    EvakWalletIcon,
} from './evakIcons';

const EvakUserContext = createContext(null);

export const useEvakUser = () => useContext(EvakUserContext);

const NAV_ITEMS = [
    { to: EVAK_PATH_ADMIN, end: true, icon: EvakDashboardIcon, label: 'Дашборд' },
    { to: `${EVAK_PATH_ADMIN}/reysy`, icon: EvakRidesIcon, label: 'Рейсы' },
    { to: `${EVAK_PATH_ADMIN}/rashody`, icon: EvakWalletIcon, label: 'Расходы' },
    { to: `${EVAK_PATH_ADMIN}/istoriya`, icon: EvakHistoryIcon, label: 'История' },
    { to: `${EVAK_PATH_ADMIN}/voditeli`, icon: EvakDriversIcon, label: 'Водители' },
];

const TITLES = [
    ['reysy', 'Рейсы', 'Все маршруты всех водителей'],
    ['rashody', 'Расходы', 'Расходы по всем эвакуаторам'],
    ['istoriya', 'История', 'История операций'],
    ['voditeli', 'Водители и эвакуаторы', 'Управление командой и парком'],
];

export default function EvakLayout() {
    const navigate = useNavigate();
    const location = useLocation();
    const [user, setUser] = useState(null);
    const [state, setState] = useState('loading'); // loading | ready | guest

    useEffect(() => {
        if (!getEvakToken()) {
            setState('guest');
            return;
        }
        let cancelled = false;
        evakApi('/auth/me')
            .then((me) => {
                if (cancelled) return;
                if (me.role !== 'admin') {
                    evakLogout();
                    setState('guest');
                    return;
                }
                setUser(me);
                setState('ready');
            })
            .catch(() => {
                if (!cancelled) setState('guest');
            });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (state === 'guest') {
            navigate(EVAK_PATH_LOGIN, { replace: true });
        }
    }, [state, navigate]);

    if (state !== 'ready') {
        return (
            <div className="flex min-h-screen items-center justify-center bg-surface-muted">
                <div className="h-10 w-10 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
            </div>
        );
    }

    const currentSection = location.pathname.split('/').filter(Boolean).pop();
    const [, title, subtitle] = TITLES.find(([key]) => key === currentSection) || [null, 'Дашборд', 'Общая картина по эвакуаторам'];

    const initials = [user.first_name?.[0], user.last_name?.[0]].filter(Boolean).join('').toUpperCase() || 'А';

    return (
        <EvakUserContext.Provider value={user}>
            <div className="flex min-h-screen bg-surface-muted">
                {/* Сайдбар */}
                <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col bg-[#0F172A] md:flex">
                    <div className="flex items-center gap-3 px-6 pt-6">
                        <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-brand-600 text-white">
                            <EvakTruckIcon className="h-5 w-5" />
                        </div>
                        <span className="text-[17px] font-bold text-white">Эвакуатор</span>
                    </div>
                    <nav className="mt-8 flex-1 space-y-1 px-3">
                        {NAV_ITEMS.map((item) => (
                            <NavLink
                                key={item.to}
                                to={item.to}
                                end={item.end}
                                className={({ isActive }) =>
                                    `flex items-center gap-3 rounded-[10px] px-4 py-2.5 text-sm font-medium transition ${
                                        isActive ? 'bg-brand-600 font-semibold text-white' : 'text-[#94A3B8] hover:bg-white/5 hover:text-white'
                                    }`
                                }
                            >
                                <item.icon className="h-4 w-4 shrink-0" />
                                {item.label}
                            </NavLink>
                        ))}
                    </nav>
                    <div className="flex items-center gap-3 px-6 pb-8">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1E293B] text-[13px] font-bold text-white">
                            {initials}
                        </div>
                        <div className="min-w-0">
                            <div className="truncate text-[13px] font-semibold text-white">
                                {[user.first_name, user.last_name].filter(Boolean).join(' ') || user.username}
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    evakLogout();
                                    navigate(EVAK_PATH_LOGIN, { replace: true });
                                }}
                                className="text-[11px] text-[#64748B] transition hover:text-white"
                            >
                                Выйти
                            </button>
                        </div>
                    </div>
                </aside>

                {/* Мобильная верхняя навигация */}
                <div className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-white md:hidden">
                    {NAV_ITEMS.map((item) => (
                        <NavLink
                            key={item.to}
                            to={item.to}
                            end={item.end}
                            className={({ isActive }) =>
                                `flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${
                                    isActive ? 'text-brand-600' : 'text-ink-faint'
                                }`
                            }
                        >
                            <item.icon className="h-5 w-5" />
                            {item.label}
                        </NavLink>
                    ))}
                </div>

                {/* Контент */}
                <div className="min-w-0 flex-1 pb-20 md:ml-[232px] md:pb-0">
                    <header className="flex items-center justify-between border-b border-line bg-white px-4 py-4 md:px-8">
                        <div>
                            <h1 className="text-xl font-bold text-ink">{title}</h1>
                            <p className="mt-0.5 text-xs text-ink-muted">{subtitle}</p>
                        </div>
                        <Link
                            to="/autoservice"
                            title="Вернуться в кабинет автосервиса"
                            className="hidden rounded-[10px] border border-line bg-white px-4 py-2 text-[13px] font-medium text-ink-soft transition hover:border-brand-300 hover:text-brand-600 sm:block"
                        >
                            {user.company_name || 'Моя компания'}
                        </Link>
                    </header>
                    <main className="px-4 py-5 md:px-8">
                        <Outlet />
                    </main>
                </div>
            </div>
        </EvakUserContext.Provider>
    );
}
