export const colors = {
  brand: '#4F46E5',
  brandDark: '#4338CA',
  brandLight: '#E0E7FF',
  brandLighter: '#EEF2FF',
  accent: '#EA580C',
  bg: '#F1F5F9',
  white: '#FFFFFF',
  ink: '#0F172A',
  soft: '#334155',
  muted: '#64748B',
  faint: '#94A3B8',
  line: '#E2E8F0',
  lineSoft: '#F1F5F9',
  success: '#059669',
  successBg: '#ECFDF5',
  warning: '#D97706',
  warningBg: '#FFFBEB',
  danger: '#DC2626',
  dangerBg: '#FEF2F2',
  dark: '#0F172A',
};

export const categoryMeta: Record<string, { label: string; icon: string }> = {
  fuel: { label: 'Топливо', icon: '⛽' },
  repair: { label: 'Ремонт', icon: '🔧' },
  wash: { label: 'Мойка', icon: '🧼' },
  tires: { label: 'Шины', icon: '🛞' },
  other: { label: 'Прочее', icon: '📄' },
};

export const rideStatusMeta: Record<string, { label: string; color: string; bg: string }> = {
  active: { label: 'В пути', color: '#4F46E5', bg: '#EEF2FF' },
  completed: { label: 'Завершён', color: '#059669', bg: '#ECFDF5' },
  cancelled: { label: 'Отменён', color: '#DC2626', bg: '#FEF2F2' },
};

export const formatMoney = (value: unknown): string => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return `${Math.round(num).toLocaleString('ru-RU')} ₽`;
};

export const formatDateTime = (value?: string | null): string => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export const formatTime = (value?: string | null): string => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
};

export type RidePoint = {
  address: string;
  lat?: number | null;
  lon?: number | null;
  kind: 'start' | 'waypoint' | 'end';
};

export type Ride = {
  id: number;
  status: 'active' | 'completed' | 'cancelled';
  driver_id: number;
  driver_name?: string | null;
  client_name?: string | null;
  client_phone?: string | null;
  client_car?: string | null;
  points: RidePoint[];
  distance_km?: string | number | null;
  duration_min?: number | null;
  price?: string | number | null;
  comment?: string | null;
  started_at: string;
  finished_at?: string | null;
};

export type Expense = {
  id: number;
  category: string;
  amount: string | number;
  comment?: string | null;
  expense_date: string;
  driver_id: number;
  driver_name?: string | null;
};

export const shortAddress = (address?: string | null): string =>
  String(address || '')
    .split(',')
    .slice(0, 2)
    .join(',')
    .trim();

export const routeSummary = (points?: RidePoint[]): string => {
  if (!Array.isArray(points) || points.length === 0) return '—';
  const first = points[0];
  const last = points[points.length - 1];
  const middle = points.length > 2 ? ` (+${points.length - 2})` : '';
  return `${shortAddress(first.address)} →${middle} ${shortAddress(last.address)}`;
};
