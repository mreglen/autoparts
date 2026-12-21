import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuthReady } from '../../hooks/useAuthReady';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
import { apiRequest } from '../../utils/apiClient';
import { parseWallClockDate } from '../../utils/serverDate';
import {
  addDays,
  assignPlannerLanes,
  getWeekStart,
  plannerItemEndDate,
  toIsoDate,
} from '../../utils/autoservicePlannerLayout';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const RELOAD_INTERVAL_MS = 2 * 60 * 1000;
const THEME_STORAGE_KEY = 'sg-planner-tv-theme';

function readTvTheme() {
  if (typeof localStorage === 'undefined') return 'dark';
  return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
}

const TV_THEMES = {
  dark: {
    page: 'bg-neutral-950 text-white',
    headerRange: 'text-neutral-400',
    loadingHint: 'text-neutral-500',
    clockMain: 'text-white',
    clockSub: 'text-neutral-400',
    errorBox: 'border-red-900 bg-red-950/60 text-red-300',
    grid: 'border-neutral-800 bg-neutral-900',
    zoneHead: 'border-neutral-800 bg-neutral-900 text-neutral-500',
    dayHeadWeekend: 'bg-red-950/30',
    dayHeadToday: 'bg-blue-950/70',
    dayHeadTodayText: 'text-blue-300',
    dayHeadText: 'text-neutral-400',
    dayHeadDate: 'text-neutral-200',
    dayHeadDateToday: 'text-white',
    zoneLabel: 'border-neutral-800 bg-neutral-900 text-neutral-100',
    rowBorder: 'border-neutral-800/70',
    cellBorder: 'border-neutral-800/60',
    cellToday: 'bg-blue-950/40',
    cellWeekend: 'bg-red-950/20',
    focusRing: 'ring-white ring-offset-neutral-950',
    emptyText: 'text-neutral-500',
    footer: 'text-neutral-500',
    modalOverlay: 'bg-black/80',
    modalBox: 'bg-neutral-900 ring-neutral-700',
    modalTitle: 'text-white',
    modalSub: 'text-neutral-400',
    modalClose: 'text-neutral-400 hover:bg-neutral-800 hover:text-white',
    card: 'bg-neutral-800/70',
    cardLabel: 'text-neutral-500',
    cardMain: 'text-white',
    cardSub: 'text-neutral-300',
    sectionTitle: 'text-neutral-400',
    rowDivider: 'divide-neutral-800',
    rowText: 'text-neutral-100',
    rowTextDim: 'text-neutral-400',
    rowSum: 'text-white',
    commentText: 'text-neutral-200',
    modalHint: 'text-neutral-500',
    themeButton: 'bg-neutral-800 text-neutral-200 hover:bg-neutral-700',
    themeButtonFocus: 'ring-white ring-offset-neutral-950',
  },
  light: {
    page: 'bg-neutral-100 text-neutral-900',
    headerRange: 'text-neutral-500',
    loadingHint: 'text-neutral-400',
    clockMain: 'text-neutral-900',
    clockSub: 'text-neutral-500',
    errorBox: 'border-red-300 bg-red-50 text-red-700',
    grid: 'border-neutral-300 bg-white',
    zoneHead: 'border-neutral-300 bg-neutral-50 text-neutral-500',
    dayHeadWeekend: 'bg-red-50',
    dayHeadToday: 'bg-blue-100',
    dayHeadTodayText: 'text-blue-700',
    dayHeadText: 'text-neutral-500',
    dayHeadDate: 'text-neutral-800',
    dayHeadDateToday: 'text-blue-900',
    zoneLabel: 'border-neutral-300 bg-white text-neutral-900',
    rowBorder: 'border-neutral-200',
    cellBorder: 'border-neutral-200',
    cellToday: 'bg-blue-50',
    cellWeekend: 'bg-red-50/60',
    focusRing: 'ring-blue-600 ring-offset-neutral-100',
    emptyText: 'text-neutral-400',
    footer: 'text-neutral-400',
    modalOverlay: 'bg-black/60',
    modalBox: 'bg-white ring-neutral-300',
    modalTitle: 'text-neutral-900',
    modalSub: 'text-neutral-500',
    modalClose: 'text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900',
    card: 'bg-neutral-100',
    cardLabel: 'text-neutral-500',
    cardMain: 'text-neutral-900',
    cardSub: 'text-neutral-600',
    sectionTitle: 'text-neutral-500',
    rowDivider: 'divide-neutral-200',
    rowText: 'text-neutral-900',
    rowTextDim: 'text-neutral-500',
    rowSum: 'text-neutral-900',
    commentText: 'text-neutral-800',
    modalHint: 'text-neutral-400',
    themeButton: 'bg-white text-neutral-700 hover:bg-neutral-200 ring-1 ring-neutral-300',
    themeButtonFocus: 'ring-blue-600 ring-offset-neutral-100',
  },
};

const TV_STATUS_LABELS = {
  pending: 'Ожидание',
  in_progress: 'В работе',
  done: 'Выполнен',
  completed: 'Закрыт',
  cancelled: 'Отменён',
};

function tvNormalizeStatus(status) {
  if (status === 'accepted' || status === 'open') return 'pending';
  if (status === 'ready' || status === 'issued') return 'completed';
  return status;
}

const TV_BAR_STYLES = {
  pending: 'bg-amber-500/90 text-neutral-950',
  in_progress: 'bg-blue-600 text-white',
  done: 'bg-sky-500 text-white',
  completed: 'bg-neutral-600 text-neutral-100',
  cancelled: 'bg-neutral-500 text-neutral-200 line-through',
};

const TV_INSPECTION_STYLE = 'bg-emerald-600 text-white';

function tvBarStyle(item) {
  if (item?.kind === 'inspection') return TV_INSPECTION_STYLE;
  return TV_BAR_STYLES[tvNormalizeStatus(item?.status)] || TV_BAR_STYLES.pending;
}

function tvItemKey(item) {
  return `${item.kind || 'order'}${item.kind === 'inspection' && item.order_id != null ? '-order' : ''}-${item.id}`;
}

function formatDayHeader(isoDate) {
  const parts = String(isoDate).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}`;
}

function formatWeekRange(startIso, endIso) {
  const year = String(startIso).slice(0, 4);
  return `${formatDayHeader(startIso)} – ${formatDayHeader(endIso)} · ${year}`;
}

function formatClock(date) {
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function formatDateTimeFull(value) {
  const date = parseWallClockDate(value);
  if (!date) return '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMoney(value) {
  const n = Number(value);
  if (Number.isNaN(n)) return '0';
  return n.toLocaleString('ru-RU', { maximumFractionDigits: 0 });
}

function tvItemTimeLabel(item) {
  if (item?.kind === 'inspection') {
    const time = item.preferred_time?.slice(0, 5);
    return time ? `Осмотр · ${time}` : 'Осмотр';
  }
  const start = parseWallClockDate(item?.scheduled_at);
  if (!start) return '—';
  const end = plannerItemEndDate(item);
  if (!end) return formatClock(start);
  return `${formatClock(start)}–${formatClock(end)}`;
}

function tvItemTitle(item) {
  const clientFirst = String(item.client_name || '').trim().split(/\s+/)[0] || '—';
  return [clientFirst, item.vehicle_make].filter(Boolean).join(' ');
}

function ThemeIcon({ theme, className = 'h-6 w-6' }) {
  if (theme === 'dark') {
    return (
      <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
      </svg>
    );
  }
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
    </svg>
  );
}

function TvClock({ t }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="text-right leading-tight">
      <div className={`text-3xl font-bold tabular-nums ${t.clockMain}`}>{formatClock(now)}</div>
      <div className={`text-sm capitalize ${t.clockSub}`}>
        {now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}
      </div>
    </div>
  );
}

function TvOrderModal({ order, loading, onClose, t }) {
  if (!order && !loading) return null;
  const status = tvNormalizeStatus(order?.status);
  const vehicle = order?.vehicle;
  const vehicleLabel = vehicle
    ? [vehicle.make, vehicle.model].filter(Boolean).join(' ')
    : '';
  const works = order?.works || [];
  const shopParts = order?.shop_parts || [];
  const clientParts = order?.client_parts || [];

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center ${t.modalOverlay} p-6`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`max-h-full w-full max-w-3xl overflow-y-auto rounded-2xl ${t.modalBox} p-8 shadow-2xl ring-1`}
        onClick={(e) => e.stopPropagation()}
      >
        {loading || !order ? (
          <p className={`py-10 text-center text-xl ${t.modalSub}`}>Загрузка…</p>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className={`text-3xl font-bold ${t.modalTitle}`}>
                  Заказ-наряд {order.order_number ? `№ ${order.order_number}` : ''}
                </h2>
                <p className={`mt-1 text-lg ${t.modalSub}`}>
                  {TV_STATUS_LABELS[status] || status}
                  {order.work_zone?.name ? ` · ${order.work_zone.name}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className={`rounded-full p-2 text-3xl leading-none transition ${t.modalClose}`}
              >
                ×
              </button>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className={`rounded-xl ${t.card} p-4`}>
                <p className={`text-sm uppercase tracking-wide ${t.cardLabel}`}>Клиент</p>
                <p className={`mt-1 text-xl font-semibold ${t.cardMain}`}>{order.client?.name || '—'}</p>
                {order.client?.phone ? (
                  <p className={`mt-0.5 text-lg ${t.cardSub}`}>{order.client.phone}</p>
                ) : null}
              </div>
              <div className={`rounded-xl ${t.card} p-4`}>
                <p className={`text-sm uppercase tracking-wide ${t.cardLabel}`}>Автомобиль</p>
                <p className={`mt-1 text-xl font-semibold ${t.cardMain}`}>{vehicleLabel || '—'}</p>
                <p className={`mt-0.5 text-lg ${t.cardSub}`}>
                  {[vehicle?.plate, vehicle?.year].filter(Boolean).join(' · ') || ''}
                </p>
              </div>
              <div className={`rounded-xl ${t.card} p-4`}>
                <p className={`text-sm uppercase tracking-wide ${t.cardLabel}`}>Запись</p>
                <p className={`mt-1 text-lg font-semibold ${t.cardMain}`}>
                  {formatDateTimeFull(order.scheduled_at)}
                </p>
                {order.scheduled_end_at ? (
                  <p className={`mt-0.5 ${t.cardSub}`}>до {formatDateTimeFull(order.scheduled_end_at)}</p>
                ) : null}
              </div>
              <div className={`rounded-xl ${t.card} p-4`}>
                <p className={`text-sm uppercase tracking-wide ${t.cardLabel}`}>Итого</p>
                <p className={`mt-1 text-2xl font-bold ${t.cardMain}`}>{formatMoney(order.grand_total)} ₽</p>
                <p className={`mt-0.5 ${t.cardSub}`}>
                  {order.is_paid
                    ? 'Оплачен'
                    : `Остаток ${formatMoney(order.remaining_amount)} ₽`}
                </p>
              </div>
            </div>

            {works.length > 0 ? (
              <section className="mt-6">
                <h3 className={`text-lg font-semibold uppercase tracking-wide ${t.sectionTitle}`}>Работы</h3>
                <ul className={`mt-2 divide-y ${t.rowDivider}`}>
                  {works.map((work) => (
                    <li key={work.id} className="flex items-baseline justify-between gap-4 py-2.5">
                      <span className={`min-w-0 flex-1 text-lg ${t.rowText}`}>
                        {work.title}
                        {work.qty > 1 ? <span className={t.rowTextDim}> × {work.qty}</span> : null}
                      </span>
                      <span className={`shrink-0 text-lg font-semibold tabular-nums ${t.rowSum}`}>
                        {formatMoney(work.line_sum)} ₽
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {shopParts.length > 0 || clientParts.length > 0 ? (
              <section className="mt-6">
                <h3 className={`text-lg font-semibold uppercase tracking-wide ${t.sectionTitle}`}>Запчасти</h3>
                <ul className={`mt-2 divide-y ${t.rowDivider}`}>
                  {shopParts.map((part) => (
                    <li key={`shop-${part.id}`} className="flex items-baseline justify-between gap-4 py-2.5">
                      <span className={`min-w-0 flex-1 text-lg ${t.rowText}`}>
                        {[part.brand, part.title].filter(Boolean).join(' ') || part.title}
                        <span className={t.rowTextDim}> × {part.qty}</span>
                      </span>
                      <span className={`shrink-0 text-lg font-semibold tabular-nums ${t.rowSum}`}>
                        {formatMoney(Number(part.price_with_markup ?? part.line_sum ?? 0) * Number(part.qty ?? 1))} ₽
                      </span>
                    </li>
                  ))}
                  {clientParts.map((part) => (
                    <li key={`client-${part.id}`} className="flex items-baseline justify-between gap-4 py-2.5">
                      <span className={`min-w-0 flex-1 text-lg ${t.rowText}`}>
                        {part.title}
                        <span className={t.rowTextDim}> × {part.qty} · запчасть клиента</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {order.client_comment ? (
              <section className="mt-6">
                <h3 className={`text-lg font-semibold uppercase tracking-wide ${t.sectionTitle}`}>Комментарий клиента</h3>
                <p className={`mt-2 whitespace-pre-wrap text-lg ${t.commentText}`}>{order.client_comment}</p>
              </section>
            ) : null}

            <p className={`mt-8 text-center text-sm ${t.modalHint}`}>
              Enter / назад — закрыть
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function TvInspectionModal({ item, onClose, t }) {
  if (!item) return null;
  const date = parseWallClockDate(item.scheduled_at);
  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center ${t.modalOverlay} p-6`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full max-w-2xl rounded-2xl ${t.modalBox} p-8 shadow-2xl ring-1`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className={`text-3xl font-bold ${t.modalTitle}`}>Запись на осмотр</h2>
            {item.work_zone_name ? (
              <p className={`mt-1 text-lg ${t.modalSub}`}>{item.work_zone_name}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className={`rounded-full p-2 text-3xl leading-none transition ${t.modalClose}`}
          >
            ×
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className={`rounded-xl ${t.card} p-4`}>
            <p className={`text-sm uppercase tracking-wide ${t.cardLabel}`}>Клиент</p>
            <p className={`mt-1 text-xl font-semibold ${t.cardMain}`}>{item.client_name || '—'}</p>
            {item.client_phone ? (
              <p className={`mt-0.5 text-lg ${t.cardSub}`}>{item.client_phone}</p>
            ) : null}
          </div>
          <div className={`rounded-xl ${t.card} p-4`}>
            <p className={`text-sm uppercase tracking-wide ${t.cardLabel}`}>Автомобиль</p>
            <p className={`mt-1 text-xl font-semibold ${t.cardMain}`}>
              {[item.vehicle_make, item.vehicle_model].filter(Boolean).join(' ') || item.vehicle || '—'}
            </p>
          </div>
          <div className={`rounded-xl ${t.card} p-4`}>
            <p className={`text-sm uppercase tracking-wide ${t.cardLabel}`}>Дата и время</p>
            <p className={`mt-1 text-xl font-semibold ${t.cardMain}`}>
              {date ? formatDateTimeFull(item.scheduled_at) : '—'}
            </p>
            {item.preferred_time ? (
              <p className={`mt-0.5 ${t.cardSub}`}>в {item.preferred_time.slice(0, 5)}</p>
            ) : null}
          </div>
        </div>

        {item.notes ? (
          <section className="mt-6">
            <h3 className={`text-lg font-semibold uppercase tracking-wide ${t.sectionTitle}`}>Комментарий</h3>
            <p className={`mt-2 whitespace-pre-wrap text-lg ${t.commentText}`}>{item.notes}</p>
          </section>
        ) : null}

        <p className={`mt-8 text-center text-sm ${t.modalHint}`}>
          Enter / назад — закрыть
        </p>
      </div>
    </div>
  );
}

export default function AutoservicePlannerTVPage() {
  const { isReady, isAuthenticated } = useAuthReady();
  const [plannerData, setPlannerData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const today = useMemo(() => new Date(), []);
  const todayIso = toIsoDate(today);
  const [weekStart, setWeekStart] = useState(() => getWeekStart(today));
  const [focusIndex, setFocusIndex] = useState(null);
  const [themeFocused, setThemeFocused] = useState(false);
  const [viewOrder, setViewOrder] = useState(null);
  const [viewOrderLoading, setViewOrderLoading] = useState(false);
  const [viewInspection, setViewInspection] = useState(null);
  const [theme, setTheme] = useState(readTvTheme);

  const t = TV_THEMES[theme] || TV_THEMES.dark;

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      }
      return next;
    });
  }, []);

  const weekStartIso = toIsoDate(weekStart);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)),
    [weekStart],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(`/autoservice/planner/week?week_start=${weekStartIso}`);
      setPlannerData(data);
    } catch (e) {
      setError(e?.message || 'Не удалось загрузить планировщик');
    } finally {
      setLoading(false);
    }
  }, [weekStartIso]);

  useEffect(() => {
    if (isReady && isAuthenticated) load();
  }, [isReady, isAuthenticated, load]);

  useEffect(() => {
    if (!isReady || !isAuthenticated) return undefined;
    const interval = setInterval(load, RELOAD_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [isReady, isAuthenticated, load]);

  const zones = useMemo(() => plannerData?.zones || [], [plannerData]);
  const dayHeaders = plannerData?.days?.length
    ? plannerData.days
    : weekDays.map((day) => ({ date: toIsoDate(day) }));
  const dayIsos = dayHeaders.map((day) => String(day.date).slice(0, 10));
  const weekRangeLabel = formatWeekRange(dayIsos[0] || '', dayIsos[6] || '');

  const zoneEntries = useMemo(
    () => zones.map((zone) => ({
      zone,
      entries: assignPlannerLanes((zone.days || []).flatMap((day) => day.orders || []), dayIsos),
    })),
    [zones, dayIsos],
  );

  // Плоский список позиций для навигации пультом: по зонам сверху вниз, внутри — по рядам и дате начала.
  const focusableItems = useMemo(() => {
    const list = [];
    zoneEntries.forEach(({ entries }) => {
      const sorted = [...entries].sort((a, b) => (a.lane - b.lane) || (a.startIdx - b.startIdx));
      sorted.forEach((entry) => {
        if (!list.some((x) => tvItemKey(x.item) === tvItemKey(entry.item))) {
          list.push(entry);
        }
      });
    });
    return list;
  }, [zoneEntries]);

  const focusedEntry = focusIndex != null ? focusableItems[focusIndex] || null : null;

  useEffect(() => {
    if (focusIndex == null) return;
    if (!focusedEntry) {
      setFocusIndex(null);
      return;
    }
    const el = document.querySelector(`[data-tv-key="${tvItemKey(focusedEntry.item)}"]`);
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [focusIndex, focusedEntry]);

  const openItem = useCallback(async (item) => {
    if (!item) return;
    if (item.kind === 'inspection' && item.order_id == null) {
      setViewInspection(item);
      return;
    }
    setViewOrderLoading(true);
    setViewOrder(null);
    try {
      const data = await apiRequest(`/autoservice/repair-orders/${item.order_id ?? item.id}`);
      setViewOrder(data);
    } catch {
      setError('Не удалось загрузить заказ-наряд');
    } finally {
      setViewOrderLoading(false);
    }
  }, []);

  const modalOpen = Boolean(viewOrder || viewOrderLoading || viewInspection);

  const closeModal = useCallback(() => {
    setViewOrder(null);
    setViewOrderLoading(false);
    setViewInspection(null);
  }, []);

  const shiftWeek = useCallback((delta) => {
    setFocusIndex(null);
    setThemeFocused(false);
    closeModal();
    setWeekStart((prev) => addDays(prev, delta * 7));
  }, [closeModal]);

  // Навигация пультом / клавиатурой.
  useEffect(() => {
    const handleKeyDown = (event) => {
      const key = event.key;
      if (modalOpen) {
        if (key === 'Escape' || key === 'Enter' || key === 'Backspace' || key === 'BrowserBack') {
          event.preventDefault();
          closeModal();
        }
        return;
      }
      if (key === 'ArrowLeft') {
        event.preventDefault();
        shiftWeek(-1);
        return;
      }
      if (key === 'ArrowRight') {
        event.preventDefault();
        shiftWeek(1);
        return;
      }
      if (key === 'ArrowDown') {
        event.preventDefault();
        if (themeFocused) {
          setThemeFocused(false);
          if (focusableItems.length > 0) setFocusIndex(0);
          return;
        }
        if (focusableItems.length === 0) return;
        setFocusIndex((prev) => (prev == null ? 0 : Math.min(prev + 1, focusableItems.length - 1)));
        return;
      }
      if (key === 'ArrowUp') {
        event.preventDefault();
        if (themeFocused) return;
        if (focusIndex == null || focusIndex <= 0) {
          setFocusIndex(null);
          setThemeFocused(true);
          return;
        }
        setFocusIndex(focusIndex - 1);
        return;
      }
      if (key === 'Enter') {
        if (themeFocused) {
          event.preventDefault();
          toggleTheme();
          return;
        }
        if (focusedEntry) {
          event.preventDefault();
          openItem(focusedEntry.item);
        }
        return;
      }
      if (key === 'Escape' || key === 'Backspace' || key === 'BrowserBack') {
        if (themeFocused) {
          event.preventDefault();
          setThemeFocused(false);
          return;
        }
        if (focusIndex != null) {
          event.preventDefault();
          setFocusIndex(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalOpen, closeModal, shiftWeek, focusableItems, focusIndex, focusedEntry, openItem, themeFocused, toggleTheme]);

  if (!isReady) return <AuthLoadingScreen />;

  return (
    <div className={`flex h-screen flex-col overflow-hidden ${t.page} select-none`}>
      <header className="flex shrink-0 items-center justify-between gap-6 px-8 py-4">
        <div className="flex items-baseline gap-5">
          <h1 className="text-3xl font-bold tracking-tight">Планировщик</h1>
          <span className={`text-xl font-medium ${t.headerRange}`}>{weekRangeLabel}</span>
          {loading ? <span className={`text-sm ${t.loadingHint}`}>обновление…</span> : null}
        </div>
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-base font-medium transition ${t.themeButton} ${
              themeFocused ? `ring-4 ring-offset-2 ${t.themeButtonFocus}` : ''
            }`}
          >
            <ThemeIcon theme={theme} />
            {theme === 'dark' ? 'Светлая' : 'Тёмная'}
          </button>
          <TvClock t={t} />
        </div>
      </header>

      {error ? (
        <div className={`mx-8 mb-3 shrink-0 rounded-xl border px-5 py-3 text-lg ${t.errorBox}`}>
          {error}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-8">
        {loading && !plannerData ? (
          <div className="flex h-full items-center justify-center">
            <p className={`text-2xl ${t.emptyText}`}>Загрузка…</p>
          </div>
        ) : zones.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <p className={`text-2xl ${t.emptyText}`}>Нет данных для отображения</p>
          </div>
        ) : (
          <div className={`overflow-hidden rounded-2xl border ${t.grid}`}>
            <div
              className="grid w-full"
              style={{ gridTemplateColumns: 'minmax(7rem, 9rem) repeat(7, minmax(0, 1fr))' }}
            >
              <div className={`sticky left-0 z-30 border-b border-r px-3 py-1.5 text-xs font-semibold uppercase tracking-wider ${t.zoneHead}`}>
                Зона
              </div>
              {dayHeaders.map((day, index) => {
                const iso = String(day.date).slice(0, 10);
                const isToday = iso === todayIso;
                const isWeekend = index >= 5;
                return (
                  <div
                    key={iso}
                    className={`border-b border-r ${t.cellBorder} px-2 py-1.5 text-center ${
                      isToday ? t.dayHeadToday : isWeekend ? t.dayHeadWeekend : ''
                    }`}
                  >
                    <span className={`text-sm font-semibold uppercase tracking-wide ${isToday ? t.dayHeadTodayText : t.dayHeadText}`}>
                      {WEEKDAYS[index]}
                    </span>{' '}
                    <span className={`text-sm font-bold tabular-nums ${isToday ? t.dayHeadDateToday : t.dayHeadDate}`}>
                      {formatDayHeader(iso)}
                    </span>
                  </div>
                );
              })}

              {zoneEntries.map(({ zone, entries }) => (
                <TvZoneRow
                  key={zone.id ?? 'unassigned'}
                  zone={zone}
                  entries={entries}
                  todayIso={todayIso}
                  focusKey={focusedEntry ? tvItemKey(focusedEntry.item) : null}
                  onItemOpen={openItem}
                  t={t}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <footer className={`flex shrink-0 items-center justify-center gap-8 px-8 py-2.5 text-sm ${t.footer}`}>
        <span>◀ ▶ — неделя</span>
        <span>▲ ▼ — выбор записи</span>
        <span>Enter — открыть</span>
        <span>▲ вверху — тема</span>
      </footer>

      {viewOrder || viewOrderLoading ? (
        <TvOrderModal order={viewOrder} loading={viewOrderLoading} onClose={closeModal} t={t} />
      ) : null}
      {viewInspection ? (
        <TvInspectionModal item={viewInspection} onClose={closeModal} t={t} />
      ) : null}
    </div>
  );
}

function TvZoneRow({ zone, entries, todayIso, focusKey, onItemOpen, t }) {
  return (
    <div className="contents">
      <div className={`sticky left-0 z-10 flex items-center border-b border-r px-3 py-1.5 text-base font-semibold leading-snug ${t.zoneLabel}`}>
        {zone.name}
      </div>
      <div className={`relative col-span-7 min-h-[3rem] border-b ${t.rowBorder}`}>
        <div className="absolute inset-0 grid grid-cols-7">
          {(zone.days || []).map((dayCell) => {
            const iso = String(dayCell.date).slice(0, 10);
            const weekday = new Date(`${iso}T00:00:00`).getDay();
            const isWeekend = weekday === 0 || weekday === 6;
            return (
              <div
                key={iso}
                className={`border-r ${t.cellBorder} ${
                  iso === todayIso ? t.cellToday : isWeekend ? t.cellWeekend : ''
                }`}
              />
            );
          })}
        </div>
        {entries.length > 0 ? (
          <div className="pointer-events-none relative grid grid-cols-[repeat(14,minmax(0,1fr))] py-0.5">
            {entries.map((entry) => {
              const { item } = entry;
              const key = tvItemKey(item);
              const isFocused = focusKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  data-tv-key={key}
                  onClick={() => onItemOpen(item)}
                  className={`pointer-events-auto relative mx-0.5 my-px min-w-0 overflow-hidden rounded-md px-2 py-0.5 text-left transition ${tvBarStyle(item)} ${
                    entry.continuesPastWeek ? 'rounded-r-none' : ''
                  } ${entry.continuesFromPrevWeek ? 'rounded-l-none' : ''} ${
                    isFocused ? `z-10 ring-4 ring-offset-2 ${t.focusRing}` : ''
                  }`}
                  style={{
                    gridColumn: `${entry.subStart + 1} / ${entry.subEnd + 2}`,
                    gridRow: entry.lane + 1,
                  }}
                >
                  <span className="block truncate text-sm font-bold leading-tight tabular-nums">{tvItemTimeLabel(item)}</span>
                  <span className="mt-px block truncate text-sm font-medium leading-tight">{tvItemTitle(item)}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
