import { describe, expect, it } from "@jest/globals";

import type { PlannerItem } from "../../api/planner";
import {
  buildSnapshot,
  eventsOn,
  monthGrid,
  reduceViewState,
  resolveViewState,
  shiftMonth,
  upcomingEvents,
} from "../model";

const order = (over: Partial<PlannerItem>): PlannerItem => ({
  id: 1,
  kind: "order",
  order_number: "A-1",
  client_name: "Иван Петров",
  vehicle: "Kia Rio",
  status: "in_progress",
  scheduled_at: "2026-12-18T10:30:00",
  scheduled_end_at: "2026-12-18T12:00:00",
  ...over,
});

describe("widget model", () => {
  it("строит снимок, убирает дубли соседних месяцев и сортирует", () => {
    const a = order({ id: 1 });
    const b = order({
      id: 2,
      kind: "inspection",
      scheduled_at: "2026-12-18T00:00:00",
      preferred_time: "09:15:00",
    });
    const snap = buildSnapshot(
      [
        { days: [{ date: "2026-12-18", orders: [a, b] }] },
        { days: [{ date: "2026-12-18", orders: [a] }] },
      ],
      "2026-12-18T08:00:00Z",
    );
    expect(snap.events.map((e) => `${e.kind}-${e.id}`)).toEqual([
      "inspection-2",
      "order-1",
    ]);
    expect(snap.events[0].time).toBe("09:15");
    expect(snap.events[1].time).toBe("10:30");
    expect(snap.events[1].endTime).toBe("12:00");
    expect(snap.events[0].url).toBe("sgautoservice://booking/2");
    expect(snap.events[1].url).toBe("sgautoservice://order/1");
    expect(eventsOn(snap.events, "2026-12-18")).toHaveLength(2);
  });

  it("сетка месяца начинается с понедельника", () => {
    const cells = monthGrid("2026-12");
    expect(cells.length % 7).toBe(0);
    expect(cells[0].date).toBe("2026-11-30");
    expect(cells[0].inMonth).toBe(false);
    expect(cells.find((c) => c.date === "2026-12-01")?.inMonth).toBe(true);
  });

  it("листает месяцы через границу года", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("ближайшие записи не включают прошедшие сегодня", () => {
    const snap = buildSnapshot(
      [
        {
          days: [
            {
              date: "2026-12-18",
              orders: [
                order({ id: 1, scheduled_at: "2026-12-18T08:00:00" }),
                order({ id: 2, scheduled_at: "2026-12-18T15:00:00" }),
                order({ id: 3, scheduled_at: "2026-12-19T09:00:00" }),
              ],
            },
          ],
        },
      ],
      "x",
    );
    const now = new Date(2026, 11, 18, 12, 0);
    expect(upcomingEvents(snap.events, now, 5).map((e) => e.id)).toEqual([2, 3]);
  });

  it("состояние виджета: листание, выбор дня, сброс на новый день", () => {
    const now = new Date(2026, 11, 18, 12, 0);
    const base = resolveViewState(null, now);
    expect(base).toMatchObject({ month: "2026-12", selected: "2026-12-18" });
    const next = reduceViewState(base, "NEXT_MONTH", undefined, now);
    expect(next).toMatchObject({ month: "2027-01", selected: "2027-01-01" });
    const picked = reduceViewState(next, "SELECT_DAY", { date: "2027-01-15" }, now);
    expect(picked.selected).toBe("2027-01-15");
    expect(reduceViewState(picked, "TODAY", undefined, now).selected).toBe("2026-12-18");
    const tomorrow = new Date(2026, 11, 19, 8, 0);
    expect(resolveViewState(picked, tomorrow).selected).toBe("2026-12-19");
  });
});
