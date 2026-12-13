// Иконки админки «Эвакуатор» — lucide-react (та же библиотека, что lucide-react-native в мобильных приложениях).
import {
    ChartColumn,
    CircleDot,
    Droplets,
    Fuel,
    History,
    LayoutDashboard,
    Plus,
    Receipt,
    Route,
    TrendingUp,
    TriangleAlert,
    Truck,
    Users,
    Wallet,
    Wrench,
    X,
} from 'lucide-react';

const wrap = (Icon) => function EvakIcon({ className = 'h-5 w-5' }) {
    return <Icon className={className} strokeWidth={2} />;
};

export const EvakDashboardIcon = wrap(LayoutDashboard);
export const EvakRidesIcon = wrap(Route);
export const EvakWalletIcon = wrap(Wallet);
export const EvakHistoryIcon = wrap(History);
export const EvakDriversIcon = wrap(Users);
export const EvakTruckIcon = wrap(Truck);
export const EvakTrendUpIcon = wrap(TrendingUp);
export const EvakChartIcon = wrap(ChartColumn);
export const EvakFuelIcon = wrap(Fuel);
export const EvakWrenchIcon = wrap(Wrench);
export const EvakDropletIcon = wrap(Droplets);
export const EvakTireIcon = wrap(CircleDot);
export const EvakReceiptIcon = wrap(Receipt);
export const EvakWarningIcon = wrap(TriangleAlert);
export const EvakPlusIcon = wrap(Plus);
export const EvakXIcon = wrap(X);

export const EVAK_CATEGORY_ICONS = {
    fuel: Fuel,
    repair: Wrench,
    wash: Droplets,
    tires: CircleDot,
    other: Receipt,
};

export function EvakCategoryIcon({ category, className = 'h-4 w-4' }) {
    const Icon = EVAK_CATEGORY_ICONS[category] || Receipt;
    return <Icon className={className} strokeWidth={2} />;
}
