import React from 'react';
import {
    CircleDot,
    Droplets,
    Fuel,
    History,
    House,
    Map,
    Plus,
    Receipt,
    Truck,
    Users,
    Wallet,
    Wrench,
    type LucideIcon,
} from 'lucide-react-native';

export const TAB_ICONS: Record<string, LucideIcon> = {
    Home: House,
    Rides: Map,
    Expenses: Wallet,
    History,
};

const CATEGORY_ICONS: Record<string, LucideIcon> = {
    fuel: Fuel,
    repair: Wrench,
    wash: Droplets,
    tires: CircleDot,
    other: Receipt,
};

export function CategoryIcon({ category, size = 20, color }: { category: string; size?: number; color?: string }) {
    const Icon = CATEGORY_ICONS[category] || Receipt;
    return <Icon size={size} color={color} />;
}

export { Plus, Truck, Users };
