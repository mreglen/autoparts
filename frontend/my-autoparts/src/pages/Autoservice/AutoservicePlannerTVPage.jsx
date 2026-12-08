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
  completed: 'bg-neutral-700 text-neutral-300',
  cancelled: 'bg-neutral-800 text-neutral-500 line-through',
};

const TV_INSPECTION_STYLE = 'bg-emerald-600 text-white';

function tvBarStyle(item) {
  if (item?.kind === 'inspection') return TV_INSPECTION_STYLE;
  return TV_BAR_STYLES[tvNormalizeStatus(item?.status)] || TV_BAR_STYLES.pending;
}

function tvItemKey(item) {
  return `${item.kind || 'order'}-${item.id}`;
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
  if (item?.kind === 'inspection') return item.preferred_time?.slice(0, 5) || '—';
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

function TvClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="text-right leading-tight">
      <div className="text-3xl font-bold tabular-nums text-white">{formatClock(now)}</div>
      <div className="text-sm text-neutral-400 capitalize">
        {now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}
      </div>
    </div>
  );
}

function TvOrderModal({ order, loading, onClose }) {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="max-h-full w-full max-w-3xl overflow-y-auto rounded-2xl bg-neutral-900 p-8 shadow-2xl ring-1 ring-neutral-700"
        onClick={(e) => e.stopPropagation()}
      >
        {loading || !order ? (
          <p className="py-10 text-center text-xl text-neutral-400">Загрузка…</p>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-3xl font-bold text-white">
                  Заказ-наряд {order.order_number ? `№ ${order.order_number}` : ''}
                </h2>
                <p className="mt-1 text-lg text-neutral-400">
                  {TV_STATUS_LABELS[status] || status}
                  {order.work_zone?.name ? ` · ${order.work_zone.name}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="rounded-full p-2 text-3xl leading-none text-neutral-400 transition hover:bg-neutral-800 hover:text-white"
              >
                ×
              </button>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl bg-neutral-800/70 p-4">
                <p className="text-sm uppercase tracking-wide text-neutral-500">Клиент</p>
                <p className="mt-1 text-xl font-semibold text-white">{order.client?.name || '—'}</p>
                {order.client?.phone ? (
                  <p className="mt-0.5 text-lg text-neutral-300">{order.client.phone}</p>
                ) : null}
              </div>
              <div className="rounded-xl bg-neutral-800/70 p-4">
                <p className="text-sm uppercase tracking-wide text-neutral-500">Автомобиль</p>
                <p className="mt-1 text-xl font-semibold text-white">{vehicleLabel || '—'}</p>
                <p className="mt-0.5 text-lg text-neutral-300">
                  {[vehicle?.plate, vehicle?.year].filter(Boolean).join(' · ') || ''}
                </p>
              </div>
              <div className="rounded-xl bg-neutral-800/70 p-4">
                <p className="text-sm uppercase tracking-wide text-neutral-500">Запись</p>
                <p className="mt-1 text-lg font-semibold text-white">
                  {formatDateTimeFull(order.scheduled_at)}
                </p>
                {order.scheduled_end_at ? (
                  <p className="mt-0.5 text-neutral-300">до {formatDateTimeFull(order.scheduled_end_at)}</p>
                ) : null}
              </div>
              <div className="rounded-xl bg-neutral-800/70 p-4">
                <p className="text-sm uppercase tracking-wide text-neutral-500">Итого</p>
                <p className="mt-1 text-2xl font-bold text-white">{formatMoney(order.grand_total)} ₽</p>
                <p className="mt-0.5 text-neutral-300">
                  {order.is_paid
                    ? 'Оплачен'
                    : `Остаток ${formatMoney(order.remaining_amount)} ₽`}
                </p>
              </div>
            </div>

            {works.length > 0 ? (
              <section className="mt-6">
                <h3 className="text-lg font-semibold uppercase tracking-wide text-neutral-400">Работы</h3>
                <ul className="mt-2 divide-y divide-neutral-800">
                  {works.map((work) => (
                    <li key={work.id} className="flex items-baseline justify-between gap-4 py-2.5">
                      <span className="min-w-0 flex-1 text-lg text-neutral-100">
                        {work.title}
                        {work.qty > 1 ? <span className="text-neutral-400"> × {work.qty}</span> : null}
                      </span>
                      <span className="shrink-0 text-lg font-semibold tabular-nums text-white">
                        {formatMoney(work.line_sum)} ₽
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {shopParts.length > 0 || clientParts.length > 0 ? (
              <section className="mt-6">
                <h3 className="text-lg font-semibold uppercase tracking-wide text-neutral-400">Запчасти</h3>
                <ul className="mt-2 divide-y divide-neutral-800">
                  {shopParts.map((part) => (
                    <li key={`shop-${part.id}`} className="flex items-baseline justify-between gap-4 py-2.5">
                      <span className="min-w-0 flex-1 text-lg text-neutral-100">
                        {[part.brand, part.title].filter(Boolean).join(' ') || part.title}
                        <span className="text-neutral-400"> × {part.qty}</span>
                      </span>
                      <span className="shrink-0 text-lg font-semibold tabular-nums text-white">
                        {formatMoney(Number(part.price_with_markup ?? part.line_sum ?? 0) * Number(part.qty ?? 1))} ₽
                      </span>
                    </li>
                  ))}
                  {clientParts.map((part) => (
                    <li key={`client-${part.id}`} className="flex items-baseline justify-between gap-4 py-2.5">
                      <span className="min-w-0 flex-1 text-lg text-neutral-100">
                        {part.title}
                        <span className="text-neutral-400"> × {part.qty} · запчасть клиента</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {order.client_comment ? (
              <section className="mt-6">
                <h3 className="text-lg font-semibold uppercase tracking-wide text-neutral-400">Комментарий клиента</h3>
                <p className="mt-2 whitespace-pre-wrap text-lg text-neutral-200">{order.client_comment}</p>
              </section>
            ) : null}

            <p className="mt-8 text-center text-sm text-neutral-500">
              Enter / назад — закрыть
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function TvInspectionModal({ item, onClose }) {
  if (!item) return null;
  const date = parseWallClockDate(item.scheduled_at);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-neutral-900 p-8 shadow-2xl ring-1 ring-neutral-700"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold text-white">Запись на осмотр</h2>
            {item.work_zone_name ? (
              <p className="mt-1 text-lg text-neutral-400">{item.work_zone_name}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="rounded-full p-2 text-3xl leading-none text-neutral-400 transition hover:bg-neutral-800 hover:text-white"
          >
            ×
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl bg-neutral-800/70 p-4">
            <p className="text-sm uppercase tracking-wide text-neutral-500">Клиент</p>
            <p className="mt-1 text-xl font-semibold text-white">{item.client_name || '—'}</p>
            {item.client_phone ? (
              <p className="mt-0.5 text-lg text-neutral-300">{item.client_phone}</p>
            ) : null}
          </div>
          <div className="rounded-xl bg-neutral-800/70 p-4">
            <p className="text-sm uppercase tracking-wide text-neutral-500">Автомобиль</p>
            <p className="mt-1 text-xl font-semibold text-white">
              {[item.vehicle_make, item.vehicle_model].filter(Boolean).join(' ') || item.vehicle || '—'}
            </p>
          </div>
          <div className="rounded-xl bg-neutral-800/70 p-4">
            <p className="text-sm uppercase tracking-wide text-neutral-500">Дата и время</p>
            <p className="mt-1 text-xl font-semibold text-white">
              {date ? formatDateTimeFull(item.scheduled_at) : '—'}
            </p>
            {item.preferred_time ? (
              <p className="mt-0.5 text-neutral-300">в {item.preferred_time.slice(0, 5)}</p>
            ) : null}
          </div>
        </div>

        {item.notes ? (
          <section className="mt-6">
            <h3 className="text-lg font-semibold uppercase tracking-wide text-neutral-400">Комментарий</h3>
            <p className="mt-2 whitespace-pre-wrap text-lg text-neutral-200">{item.notes}</p>
          </section>
        ) : null}

        <p className="mt-8 text-center text-sm text-neutral-500">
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
  const [viewOrder, setViewOrder] = useState(null);
  const [viewOrderLoading, setViewOrderLoading] = useState(false);
  const [viewInspection, setViewInspection] = useState(null);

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
    if (item.kind === 'inspection') {
      setViewInspection(item);
      return;
    }
    setViewOrderLoading(true);
    setViewOrder(null);
    try {
      const data = await apiRequest(`/autoservice/repair-orders/${item.id}`);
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
        if (focusableItems.length === 0) return;
        setFocusIndex((prev) => (prev == null ? 0 : Math.min(prev + 1, focusableItems.length - 1)));
        return;
      }
      if (key === 'ArrowUp') {
        event.preventDefault();
        setFocusIndex((prev) => {
          if (prev == null) return null;
          if (prev <= 0) return null;
          return prev - 1;
        });
        return;
      }
      if (key === 'Enter') {
        if (focusedEntry) {
          event.preventDefault();
          openItem(focusedEntry.item);
        }
        return;
      }
      if (key === 'Escape' || key === 'Backspace' || key === 'BrowserBack') {
        if (focusIndex != null) {
          event.preventDefault();
          setFocusIndex(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalOpen, closeModal, shiftWeek, focusableItems, focusIndex, focusedEntry, openItem]);

  if (!isReady) return <AuthLoadingScreen />;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-neutral-950 text-white select-none">
      <header className="flex shrink-0 items-center justify-between gap-6 px-8 py-4">
        <div className="flex items-baseline gap-5">
          <h1 className="text-3xl font-bold tracking-tight">Планировщик</h1>
          <span className="text-xl font-medium text-neutral-400">{weekRangeLabel}</span>
          {loading ? <span className="text-sm text-neutral-500">обновление…</span> : null}
        </div>
        <TvClock />
      </header>

      {error ? (
        <div className="mx-8 mb-3 shrink-0 rounded-xl border border-red-900 bg-red-950/60 px-5 py-3 text-lg text-red-300">
          {error}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-8">
        {loading && !plannerData ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-2xl text-neutral-500">Загрузка…</p>
          </div>
        ) : zones.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-2xl text-neutral-500">Нет данных для отображения</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900">
            <div
              className="grid w-full"
              style={{ gridTemplateColumns: 'minmax(7rem, 9rem) repeat(7, minmax(0, 1fr))' }}
            >
              <div className="sticky left-0 z-30 border-b border-r border-neutral-800 bg-neutral-900 px-4 py-3 text-sm font-semibold uppercase tracking-wider text-neutral-500">
                Зона
              </div>
              {dayHeaders.map((day, index) => {
                const iso = String(day.date).slice(0, 10);
                const isToday = iso === todayIso;
                const isWeekend = index >= 5;
                return (
                  <div
                    key={iso}
                    className={`border-b border-r border-neutral-800 px-2 py-3 text-center ${
                      isToday ? 'bg-blue-950/70' : isWeekend ? 'bg-red-950/30' : ''
                    }`}
                  >
                    <span className={`text-lg font-semibold uppercase tracking-wide ${isToday ? 'text-blue-300' : 'text-neutral-400'}`}>
                      {WEEKDAYS[index]}
                    </span>{' '}
                    <span className={`text-lg font-bold tabular-nums ${isToday ? 'text-white' : 'text-neutral-200'}`}>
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
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <footer className="flex shrink-0 items-center justify-center gap-8 px-8 py-2.5 text-sm text-neutral-500">
        <span>◀ ▶ — неделя</span>
        <span>▲ ▼ — выбор записи</span>
        <span>Enter — открыть</span>
      </footer>

      {viewOrder || viewOrderLoading ? (
        <TvOrderModal order={viewOrder} loading={viewOrderLoading} onClose={closeModal} />
      ) : null}
      {viewInspection ? (
        <TvInspectionModal item={viewInspection} onClose={closeModal} />
      ) : null}
    </div>
  );
}

function TvZoneRow({ zone, entries, todayIso, focusKey, onItemOpen }) {
  return (
    <div className="contents">
      <div className="sticky left-0 z-10 flex items-center border-b border-r border-neutral-800 bg-neutral-900 px-4 py-3 text-lg font-semibold leading-snug text-neutral-100">
        {zone.name}
      </div>
      <div className="relative col-span-7 min-h-[4.5rem] border-b border-neutral-800/70">
        <div className="absolute inset-0 grid grid-cols-7">
          {(zone.days || []).map((dayCell) => {
            const iso = String(dayCell.date).slice(0, 10);
            const weekday = new Date(`${iso}T00:00:00`).getDay();
            const isWeekend = weekday === 0 || weekday === 6;
            return (
              <div
                key={iso}
                className={`border-r border-neutral-800/60 ${
                  iso === todayIso ? 'bg-blue-950/40' : isWeekend ? 'bg-red-950/20' : ''
                }`}
              />
            );
          })}
        </div>
        {entries.length > 0 ? (
          <div className="pointer-events-none relative grid grid-cols-[repeat(14,minmax(0,1fr))] py-1">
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
                  className={`pointer-events-auto relative mx-1 my-0.5 min-w-0 overflow-hidden rounded-lg px-3 py-2 text-left transition ${tvBarStyle(item)} ${
                    entry.continuesPastWeek ? 'rounded-r-none' : ''
                  } ${entry.continuesFromPrevWeek ? 'rounded-l-none' : ''} ${
                    isFocused ? 'z-10 ring-4 ring-white ring-offset-2 ring-offset-neutral-950' : ''
                  }`}
                  style={{
                    gridColumn: `${entry.subStart + 1} / ${entry.subEnd + 2}`,
                    gridRow: entry.lane + 1,
                  }}
                >
                  <span className="block truncate text-base font-bold tabular-nums">{tvItemTimeLabel(item)}</span>
                  <span className="mt-0.5 block truncate text-base font-medium">{tvItemTitle(item)}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
