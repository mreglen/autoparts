import type { PlannerItem } from "../api/planner";

export const WIDGET_SNAPSHOT_KEY = "widget.snapshot.v1";
export const WIDGET_STATE_KEY = "widget.state.v1";
export const IOS_APP_GROUP = "group.ru.svoygarage.autoservice";
export const IOS_WIDGET_KIND = "SgCalendarWidget";
export const SNAPSHOT_VERSION = 1;

export type WidgetKind = "order" | "inspection";
export type SnapshotState = "ok" | "signedOut" | "noAccess";

export interface WidgetEvent {
  id: number;
  kind: WidgetKind;
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm или "" */
  time: string;
  endTime: string;
  client: string;
  vehicle: string;
  status: string;
  zone: string;
  number: string;
  /** deep link, который открывает запись в приложении */
  url: string;
}

export interface WidgetSnapshot {
  v: number;
  updatedAt: string;
  state: SnapshotState;
  events: WidgetEvent[];
}

/** Состояние интерактива Android-виджета: показанный месяц и выбранный день. */
export interface WidgetViewState {
  /** YYYY-MM */
  month: string;
  /** YYYY-MM-DD */
  selected: string;
  /** День, когда состояние было задано; на следующий день сбрасывается на «сегодня». */
  setOn?: string;
}

export interface GridCell {
  date: string;
  day: number;
  inMonth: boolean;
}

export const MONTH_NAMES = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];
export const MONTH_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];
export const WEEKDAYS_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

const pad = (n: number) => String(n).padStart(2, "0");

export function isoDate(y: number, m0: number, d: number): string {
  const dt = new Date(y, m0, d);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

export function dateToIso(d: Date): string {
  return isoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

export function monthKeyOf(isoDay: string): string {
  return isoDay.slice(0, 7);
}

export function parseMonthKey(key: string): { year: number; month0: number } {
  const [y, m] = key.split("-").map(Number);
  return { year: y, month0: (m || 1) - 1 };
}

export function shiftMonth(key: string, delta: number): string {
  const { year, month0 } = parseMonthKey(key);
  const d = new Date(year, month0 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function monthTitle(key: string): string {
  const { year, month0 } = parseMonthKey(key);
  return `${MONTH_NAMES[month0]} ${year}`;
}

export function dayTitle(isoDay: string): string {
  const [y, m, d] = isoDay.split("-").map(Number);
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7;
  return `${WEEKDAYS_SHORT[dow]}, ${d} ${MONTH_GENITIVE[m - 1]}`;
}

/** Сетка месяца с понедельника; число недель 5 или 6. */
export function monthGrid(key: string): GridCell[] {
  const { year, month0 } = parseMonthKey(key);
  const first = new Date(year, month0, 1);
  const lead = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const weeks = Math.ceil((lead + daysInMonth) / 7);
  const cells: GridCell[] = [];
  for (let i = 0; i < weeks * 7; i += 1) {
    const dt = new Date(year, month0, 1 - lead + i);
    cells.push({
      date: dateToIso(dt),
      day: dt.getDate(),
      inMonth: dt.getMonth() === month0,
    });
  }
  return cells;
}

function wallTime(value: string | null | undefined): string {
  const m = /^\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2})/.exec(value ?? "");
  return m ? m[1] : "";
}

export function toWidgetEvent(
  item: PlannerItem,
  fallbackDate: string,
): WidgetEvent {
  const isInspection = item.kind === "inspection";
  const date = /^\d{4}-\d{2}-\d{2}/.test(item.scheduled_at ?? "")
    ? item.scheduled_at.slice(0, 10)
    : fallbackDate;
  const time = isInspection
    ? (item.preferred_time ?? "").slice(0, 5) || wallTime(item.scheduled_at)
    : wallTime(item.scheduled_at);
  return {
    id: item.id,
    kind: isInspection ? "inspection" : "order",
    date,
    time,
    endTime: isInspection ? "" : wallTime(item.scheduled_end_at),
    client: item.client_name ?? "",
    vehicle: item.vehicle ?? "",
    status: item.status ?? "",
    zone: item.work_zone_name ?? "",
    number: item.order_number ?? "",
    url: `sgautoservice://${isInspection ? "booking" : "order"}/${item.id}`,
  };
}

export function sortEvents(events: WidgetEvent[]): WidgetEvent[] {
  return [...events].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.time || "99:99").localeCompare(b.time || "99:99") ||
      a.id - b.id,
  );
}

export interface MonthLike {
  days: { date: string; orders: PlannerItem[] }[];
}

export function buildSnapshot(
  months: MonthLike[],
  nowIso: string,
): WidgetSnapshot {
  const seen = new Set<string>();
  const events: WidgetEvent[] = [];
  for (const month of months) {
    for (const day of month.days) {
      for (const item of day.orders) {
        const ev = toWidgetEvent(item, day.date);
        const key = `${ev.kind}-${ev.id}-${ev.date}`;
        if (seen.has(key)) continue;
        seen.add(key);
        events.push(ev);
      }
    }
  }
  return {
    v: SNAPSHOT_VERSION,
    updatedAt: nowIso,
    state: "ok",
    events: sortEvents(events),
  };
}

export function emptySnapshot(
  state: SnapshotState,
  nowIso: string,
): WidgetSnapshot {
  return { v: SNAPSHOT_VERSION, updatedAt: nowIso, state, events: [] };
}

export function eventsOn(events: WidgetEvent[], date: string): WidgetEvent[] {
  return events.filter((e) => e.date === date);
}

export function eventCountByDay(events: WidgetEvent[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of events) out[e.date] = (out[e.date] ?? 0) + 1;
  return out;
}

/** Ближайшие события начиная с now (сегодняшние уже начавшиеся не считаются). */
export function upcomingEvents(
  events: WidgetEvent[],
  now: Date,
  limit: number,
): WidgetEvent[] {
  const today = dateToIso(now);
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return sortEvents(events)
    .filter((e) => e.date > today || (e.date === today && (e.time || "00:00") >= time))
    .slice(0, limit);
}

export function defaultViewState(now: Date): WidgetViewState {
  const today = dateToIso(now);
  return { month: monthKeyOf(today), selected: today };
}

export type ViewAction = "PREV_MONTH" | "NEXT_MONTH" | "TODAY" | "SELECT_DAY";

function stateForMonth(month: string, now: Date): WidgetViewState {
  const today = dateToIso(now);
  return {
    month,
    selected: month === monthKeyOf(today) ? today : `${month}-01`,
    setOn: today,
  };
}

/** Актуализировать сохранённое состояние: на новый день возвращаемся на «сегодня». */
export function resolveViewState(
  saved: WidgetViewState | null,
  now: Date,
): WidgetViewState {
  const today = dateToIso(now);
  if (saved && saved.setOn === today && saved.month && saved.selected) {
    return saved;
  }
  return { ...defaultViewState(now), setOn: today };
}

export function reduceViewState(
  state: WidgetViewState,
  action: string | undefined,
  data: Record<string, unknown> | undefined,
  now: Date,
): WidgetViewState {
  switch (action) {
    case "PREV_MONTH":
      return stateForMonth(shiftMonth(state.month, -1), now);
    case "NEXT_MONTH":
      return stateForMonth(shiftMonth(state.month, 1), now);
    case "TODAY":
      return stateForMonth(monthKeyOf(dateToIso(now)), now);
    case "SELECT_DAY": {
      const date = typeof data?.date === "string" ? data.date : "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return state;
      return { month: monthKeyOf(date), selected: date, setOn: dateToIso(now) };
    }
    default:
      return state;
  }
}

export function eventTimeRange(e: WidgetEvent): string {
  if (!e.time) return "Время не задано";
  return e.endTime ? `${e.time}–${e.endTime}` : e.time;
}

export function eventTitle(e: WidgetEvent): string {
  const who = e.client || (e.number ? `№${e.number}` : "Без клиента");
  return who;
}

export function eventSubtitle(e: WidgetEvent): string {
  const kind = e.kind === "inspection" ? "Осмотр" : "Заказ-наряд";
  return [kind, e.vehicle].filter(Boolean).join(" · ");
}
