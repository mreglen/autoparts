import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuthReady } from '../../hooks/useAuthReady';
import AuthLoadingScreen from '../../components/AuthLoadingScreen/AuthLoadingScreen';
import { apiRequest } from '../../utils/apiClient';
import { formatOrderClockRange } from '../../utils/autoserviceOrderDisplay';
import { parseWallClockDate } from '../../utils/serverDate';
import {
  addDays,
  assignPlannerLanes,
  getWeekStart,
  plannerItemCoversDay,
  plannerItemEndDate,
  toIsoDate,
} from '../../utils/autoservicePlannerLayout';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function formatDayHeader(isoDate) {
  const parts = String(isoDate).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}`;
}

function formatWeekRange(startDate, endDate) {
  const start = formatDayHeader(startDate);
  const end = formatDayHeader(endDate);
  const year = String(startDate).slice(0, 4);
  return `${start} – ${end} · ${year}`;
}

function plannerItemStyle(item) {
  const status = item?.status || 'pending';
  const styles = {
    pending: 'bg-warning-100 text-warning-700',
    in_progress: 'bg-brand-500 text-white',
    done: 'bg-sky-500 text-white',
    completed: 'bg-surface-subtle text-ink-soft',
    cancelled: 'bg-line text-ink-soft line-through',
  };
  return styles[status] || styles.pending;
}

function PlannerZoneWeekRow({
  zone,
  dayIsos,
  todayIso,
}) {
  const entries = useMemo(
    () => assignPlannerLanes((zone.days || []).flatMap((day) => day.orders || []), dayIsos),
    [zone.days, dayIsos],
  );

  return (
    <div className="contents">
      <div className="sticky left-0 z-10 border-b border-r border-line bg-surface px-4 py-3 text-base font-medium leading-snug text-ink">
        {zone.name}
      </div>
      <div className="relative col-span-7 min-h-[4rem] border-b border-line-soft">
        <div className="absolute inset-0 grid grid-cols-7">
          {(zone.days || []).map((dayCell) => {
            const iso = String(dayCell.date).slice(0, 10);
            const weekday = new Date(`${iso}T00:00:00`).getDay();
            const isWeekend = weekday === 0 || weekday === 6;
            return (
              <div
                key={iso}
                className={`border-r border-line-soft transition-colors ${
                  iso === todayIso ? 'bg-brand-50/30' : isWeekend ? 'bg-danger-50/40' : 'bg-surface'
                }`}
              />
            );
          })}
        </div>
        {entries.length > 0 ? (
          <div className="pointer-events-none relative grid grid-cols-[repeat(14,minmax(0,1fr))] py-1">
            {entries.map((entry) => {
              const { item } = entry;
              const styleClass = plannerItemStyle(item);
              const clientName = item.client_name || '—';
              const vehicleLabel = item.vehicle_make || '';
              const nameWithVehicle = [clientName.split(' ')[0], vehicleLabel].filter(Boolean).join(' ');

              const timeLabel = item.kind === 'inspection'
                ? item.preferred_time?.slice(0, 5) || '—'
                : formatOrderClockRange(item);

              return (
                <div
                  key={`${item.kind || 'order'}-${item.id}`}
                  className={`pointer-events-auto relative mx-1 my-0.5 min-w-0 overflow-hidden rounded-lg px-3 py-2 text-left text-sm font-semibold leading-tight transition ${styleClass}`}
                  style={{
                    gridColumn: `${entry.subStart + 1} / ${entry.subEnd + 2}`,
                    gridRow: entry.lane + 1,
                  }}
                >
                  <span className="relative block truncate tabular-nums">{timeLabel}</span>
                  <span className="relative mt-1 block truncate font-normal">{nameWithVehicle}</span>
                </div>
              );
            })}
          </div>
        ) : null}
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
      setPlannerData(null);
    } finally {
      setLoading(false);
    }
  }, [weekStartIso]);

  useEffect(() => {
    if (isReady && isAuthenticated) load();
  }, [isReady, isAuthenticated, load]);

  // Автообновление каждые 5 минут
  useEffect(() => {
    if (!isReady || !isAuthenticated) return undefined;
    const interval = setInterval(load, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [isReady, isAuthenticated, load]);

  if (!isReady) return <AuthLoadingScreen />;

  const zones = plannerData?.zones || [];
  const dayHeaders = plannerData?.days?.length
    ? plannerData.days
    : weekDays.map((day) => ({ date: toIsoDate(day) }));
  const weekRangeLabel = formatWeekRange(dayHeaders[0]?.date, dayHeaders[6]?.date);
  const dayIsos = dayHeaders.map((day) => String(day.date).slice(0, 10));

  return (
    <div className="min-h-screen bg-surface-subtle p-4 md:p-6 lg:p-8">
      <div className="mb-4 flex items-center justify-between md:mb-6">
        <h1 className="text-xl font-bold text-ink md:text-2xl lg:text-3xl">Планировщик</h1>
        <div className="text-sm font-medium text-ink-muted md:text-base lg:text-lg">
          {weekRangeLabel}
        </div>
      </div>

      {error ? (
        <div className="mb-4 rounded-lg border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">
          {error}
        </div>
      ) : null}

      {loading && !plannerData ? (
        <div className="flex h-64 items-center justify-center">
          <p className="text-lg text-ink-muted">Загрузка…</p>
        </div>
      ) : zones.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center text-base text-ink-muted md:text-lg">
          Нет данных для отображения
        </div>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[60rem] overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
            <div
              className="grid w-full"
              style={{ gridTemplateColumns: 'minmax(8rem, 10rem) repeat(7, minmax(8rem, 1fr))' }}
            >
              <div className="sticky left-0 z-30 border-b border-r border-line bg-surface-muted px-4 py-3 text-sm font-semibold uppercase tracking-wide text-ink-muted">
                Зона
              </div>
              {dayHeaders.map((day, index) => {
                const iso = String(day.date).slice(0, 10);
                const isToday = iso === todayIso;
                const isWeekend = index >= 5;
                return (
                  <div
                    key={iso}
                    className={`z-20 border-b border-r border-line px-3 py-3 text-center ${
                      isToday
                        ? 'bg-brand-50 text-brand-800'
                        : isWeekend
                          ? 'bg-danger-50 text-ink-muted'
                          : 'bg-surface-muted text-ink-muted'
                    }`}
                  >
                    <div className="text-sm font-semibold uppercase tracking-wide md:text-base">
                      <span>{WEEKDAYS[index]}</span>{' '}
                      <span className={`normal-case tracking-normal ${isToday ? 'text-brand-900' : 'text-ink'}`}>
                        {formatDayHeader(iso)}
                      </span>
                    </div>
                  </div>
                );
              })}

              {zones.map((zone) => (
                <PlannerZoneWeekRow
                  key={zone.id ?? 'unassigned'}
                  zone={zone}
                  dayIsos={dayIsos}
                  todayIso={todayIso}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {loading && plannerData ? (
        <div className="mt-4 text-center text-sm text-ink-muted" aria-live="polite">
          Обновление…
        </div>
      ) : null}
    </div>
  );
}
