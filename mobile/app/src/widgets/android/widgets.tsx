"use no memo";
import { FlexWidget, TextWidget } from "react-native-android-widget";
import type { WidgetRepresentation } from "react-native-android-widget";

import {
  dateToIso,
  dayTitle,
  eventCountByDay,
  eventSubtitle,
  eventsOn,
  eventTimeRange,
  eventTitle,
  monthGrid,
  monthTitle,
  upcomingEvents,
  WEEKDAYS_SHORT,
  type WidgetEvent,
  type WidgetSnapshot,
  type WidgetViewState,
} from "../model";

export const ANDROID_WIDGET_NAMES = [
  "SgCalendarSmall",
  "SgCalendarMedium",
  "SgCalendarLarge",
  "SgAgenda",
] as const;

type Hex = `#${string}`;

interface Theme {
  bg: Hex;
  ink: Hex;
  muted: Hex;
  line: Hex;
  brand: Hex;
  brandSoft: Hex;
  onBrand: Hex;
  accent: Hex;
  faded: Hex;
}

const LIGHT: Theme = {
  bg: "#FFFFFF",
  ink: "#111827",
  muted: "#6B7280",
  line: "#E5E7EB",
  brand: "#2563EB",
  brandSoft: "#DBEAFE",
  onBrand: "#FFFFFF",
  accent: "#F97316",
  faded: "#C4C9D2",
};

const DARK: Theme = {
  bg: "#111827",
  ink: "#F9FAFB",
  muted: "#9CA3AF",
  line: "#374151",
  brand: "#60A5FA",
  brandSoft: "#1E3A8A",
  onBrand: "#0B1220",
  accent: "#FB923C",
  faded: "#4B5563",
};

interface Ctx {
  snap: WidgetSnapshot;
  view: WidgetViewState;
  now: Date;
}

function eventColor(t: Theme, e: WidgetEvent): Hex {
  return e.kind === "inspection" ? t.accent : t.brand;
}

function Message({ t, text }: { t: Theme; text: string }) {
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: "match_parent",
        width: "match_parent",
        backgroundColor: t.bg,
        borderRadius: 20,
        padding: 16,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <TextWidget
        text={text}
        maxLines={3}
        style={{ fontSize: 13, color: t.muted, textAlign: "center" }}
      />
    </FlexWidget>
  );
}

function stateMessage(snap: WidgetSnapshot): string | null {
  if (snap.state === "signedOut") return "Откройте приложение и войдите, чтобы увидеть календарь";
  if (snap.state === "noAccess") return "Нет доступа к планировщику";
  return null;
}

function NavHeader({ t, title }: { t: Theme; title: string }) {
  const btn = {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  } as const;
  return (
    <FlexWidget
      style={{
        width: "match_parent",
        flexDirection: "row",
        alignItems: "center",
        paddingBottom: 4,
      }}
    >
      <FlexWidget clickAction="PREV_MONTH" style={btn}>
        <TextWidget text="‹" style={{ fontSize: 20, color: t.brand, fontWeight: "bold" }} />
      </FlexWidget>
      <FlexWidget
        clickAction="TODAY"
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
      >
        <TextWidget
          text={title}
          maxLines={1}
          style={{ fontSize: 14, color: t.ink, fontWeight: "bold", textAlign: "center" }}
        />
      </FlexWidget>
      <FlexWidget clickAction="NEXT_MONTH" style={btn}>
        <TextWidget text="›" style={{ fontSize: 20, color: t.brand, fontWeight: "bold" }} />
      </FlexWidget>
    </FlexWidget>
  );
}

function MonthGrid({
  t,
  ctx,
  cellHeight,
  fontSize,
  dots,
}: {
  t: Theme;
  ctx: Ctx;
  cellHeight: number;
  fontSize: number;
  dots: boolean;
}) {
  const cells = monthGrid(ctx.view.month);
  const counts = eventCountByDay(ctx.snap.events);
  const today = dateToIso(ctx.now);
  const circle = Math.min(cellHeight - (dots ? 6 : 0), 26);
  const weeks: (typeof cells)[] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return (
    <FlexWidget style={{ width: "match_parent", flexDirection: "column" }}>
      <FlexWidget style={{ width: "match_parent", flexDirection: "row" }}>
        {WEEKDAYS_SHORT.map((w) => (
          <FlexWidget key={w} style={{ flex: 1, alignItems: "center" }}>
            <TextWidget text={w} style={{ fontSize: fontSize - 1, color: t.muted }} />
          </FlexWidget>
        ))}
      </FlexWidget>
      {weeks.map((week) => (
        <FlexWidget
          key={week[0].date}
          style={{ width: "match_parent", flexDirection: "row", height: cellHeight }}
        >
          {week.map((c) => {
            const selected = c.date === ctx.view.selected;
            const isToday = c.date === today;
            const has = (counts[c.date] ?? 0) > 0;
            const color: Hex = selected
              ? t.onBrand
              : !c.inMonth
                ? t.faded
                : isToday
                  ? t.brand
                  : has
                    ? t.ink
                    : t.muted;
            return (
              <FlexWidget
                key={c.date}
                clickAction="SELECT_DAY"
                clickActionData={{ date: c.date }}
                style={{
                  flex: 1,
                  height: cellHeight,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <FlexWidget
                  style={{
                    width: circle,
                    height: circle,
                    borderRadius: circle / 2,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: selected ? t.brand : "#00000000",
                    borderWidth: isToday && !selected ? 1 : 0,
                    borderColor: t.brand,
                  }}
                >
                  <TextWidget
                    text={String(c.day)}
                    style={{
                      fontSize,
                      color,
                      fontWeight: has || isToday ? "bold" : "normal",
                    }}
                  />
                </FlexWidget>
                {dots ? (
                  <TextWidget
                    text={has ? "●" : " "}
                    style={{ fontSize: 5, color: has ? t.accent : t.bg }}
                  />
                ) : null}
              </FlexWidget>
            );
          })}
        </FlexWidget>
      ))}
    </FlexWidget>
  );
}

function EventRow({
  t,
  e,
  prefix,
}: {
  t: Theme;
  e: WidgetEvent;
  prefix?: string;
}) {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: e.url }}
      style={{
        width: "match_parent",
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 3,
      }}
    >
      <FlexWidget
        style={{
          width: 3,
          height: 30,
          borderRadius: 2,
          backgroundColor: eventColor(t, e),
        }}
      />
      <FlexWidget style={{ flex: 1, flexDirection: "column", paddingLeft: 6 }}>
        <TextWidget
          text={[prefix, eventTimeRange(e), eventTitle(e)].filter(Boolean).join("  ")}
          maxLines={1}
          truncate="END"
          style={{ fontSize: 12, color: t.ink, fontWeight: "bold" }}
        />
        <TextWidget
          text={eventSubtitle(e)}
          maxLines={1}
          truncate="END"
          style={{ fontSize: 11, color: t.muted }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}

function DayList({
  t,
  ctx,
  limit,
}: {
  t: Theme;
  ctx: Ctx;
  limit: number;
}) {
  const list = eventsOn(ctx.snap.events, ctx.view.selected);
  const shown = list.slice(0, limit);
  const rest = list.length - shown.length;
  return (
    <FlexWidget style={{ width: "match_parent", flexDirection: "column" }}>
      <TextWidget
        text={dayTitle(ctx.view.selected)}
        maxLines={1}
        style={{ fontSize: 12, color: t.brand, fontWeight: "bold" }}
      />
      {shown.length === 0 ? (
        <TextWidget
          text="Записей нет"
          style={{ fontSize: 12, color: t.muted }}
        />
      ) : (
        shown.map((e) => <EventRow key={`${e.kind}-${e.id}`} t={t} e={e} />)
      )}
      {rest > 0 ? (
        <TextWidget text={`+ ещё ${rest}`} style={{ fontSize: 11, color: t.muted }} />
      ) : null}
    </FlexWidget>
  );
}

function Shell({
  t,
  children,
  padding = 10,
}: {
  t: Theme;
  children: unknown;
  padding?: number;
}) {
  return (
    <FlexWidget
      style={{
        height: "match_parent",
        width: "match_parent",
        backgroundColor: t.bg,
        borderRadius: 20,
        padding,
        flexDirection: "column",
      }}
    >
      {children}
    </FlexWidget>
  );
}

function Small({ t, ctx }: { t: Theme; ctx: Ctx }) {
  const msg = stateMessage(ctx.snap);
  if (msg) return <Message t={t} text={msg} />;
  const today = dateToIso(ctx.now);
  const todayCount = eventsOn(ctx.snap.events, today).length;
  const next = upcomingEvents(ctx.snap.events, ctx.now, 1)[0];
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: "match_parent",
        width: "match_parent",
        backgroundColor: t.bg,
        borderRadius: 20,
        padding: 12,
        flexDirection: "column",
      }}
    >
      <TextWidget
        text={dayTitle(today)}
        maxLines={1}
        style={{ fontSize: 12, color: t.brand, fontWeight: "bold" }}
      />
      <TextWidget
        text={`Сегодня записей: ${todayCount}`}
        maxLines={1}
        style={{ fontSize: 11, color: t.muted }}
      />
      <FlexWidget style={{ flex: 1 }} />
      {next ? (
        <FlexWidget
          clickAction="OPEN_URI"
          clickActionData={{ uri: next.url }}
          style={{ width: "match_parent", flexDirection: "column" }}
        >
          <TextWidget
            text={next.date === today ? next.time || "Сегодня" : `${dayTitle(next.date)} ${next.time}`}
            maxLines={1}
            style={{ fontSize: 20, color: eventColor(t, next), fontWeight: "bold" }}
          />
          <TextWidget
            text={eventTitle(next)}
            maxLines={1}
            truncate="END"
            style={{ fontSize: 13, color: t.ink, fontWeight: "bold" }}
          />
          <TextWidget
            text={eventSubtitle(next)}
            maxLines={1}
            truncate="END"
            style={{ fontSize: 11, color: t.muted }}
          />
        </FlexWidget>
      ) : (
        <TextWidget text="Ближайших записей нет" maxLines={2} style={{ fontSize: 13, color: t.muted }} />
      )}
    </FlexWidget>
  );
}

function Medium({ t, ctx }: { t: Theme; ctx: Ctx }) {
  const msg = stateMessage(ctx.snap);
  if (msg) return <Message t={t} text={msg} />;
  return (
    <Shell t={t} padding={8}>
      <FlexWidget style={{ width: "match_parent", flex: 1, flexDirection: "row" }}>
        <FlexWidget style={{ flex: 1, flexDirection: "column", paddingRight: 8 }}>
          <NavHeader t={t} title={monthTitle(ctx.view.month)} />
          <MonthGrid t={t} ctx={ctx} cellHeight={18} fontSize={10} dots={false} />
        </FlexWidget>
        <FlexWidget style={{ width: 1, height: "match_parent", backgroundColor: t.line }} />
        <FlexWidget style={{ flex: 1, flexDirection: "column", paddingLeft: 8 }}>
          <DayList t={t} ctx={ctx} limit={3} />
        </FlexWidget>
      </FlexWidget>
    </Shell>
  );
}

function Large({ t, ctx }: { t: Theme; ctx: Ctx }) {
  const msg = stateMessage(ctx.snap);
  if (msg) return <Message t={t} text={msg} />;
  return (
    <Shell t={t}>
      <NavHeader t={t} title={monthTitle(ctx.view.month)} />
      <MonthGrid t={t} ctx={ctx} cellHeight={28} fontSize={11} dots />
      <FlexWidget
        style={{
          width: "match_parent",
          height: 1,
          backgroundColor: t.line,
          marginVertical: 4,
        }}
      />
      <DayList t={t} ctx={ctx} limit={3} />
    </Shell>
  );
}

function dateLabel(date: string, now: Date): string {
  const today = dateToIso(now);
  if (date === today) return "Сегодня";
  const tomorrow = dateToIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  if (date === tomorrow) return "Завтра";
  const [, m, d] = date.split("-");
  return `${d}.${m}`;
}

function Agenda({ t, ctx }: { t: Theme; ctx: Ctx }) {
  const msg = stateMessage(ctx.snap);
  if (msg) return <Message t={t} text={msg} />;
  const list = upcomingEvents(ctx.snap.events, ctx.now, 5);
  return (
    <Shell t={t}>
      <FlexWidget
        clickAction="OPEN_APP"
        style={{ width: "match_parent", paddingBottom: 4 }}
      >
        <TextWidget
          text="Ближайшие записи"
          style={{ fontSize: 14, color: t.ink, fontWeight: "bold" }}
        />
      </FlexWidget>
      {list.length === 0 ? (
        <TextWidget text="Записей нет" style={{ fontSize: 12, color: t.muted }} />
      ) : (
        list.map((e) => (
          <EventRow
            key={`${e.kind}-${e.id}-${e.date}`}
            t={t}
            e={e}
            prefix={dateLabel(e.date, ctx.now)}
          />
        ))
      )}
    </Shell>
  );
}

export function renderAndroidWidget(
  name: string,
  snap: WidgetSnapshot,
  view: WidgetViewState,
  now: Date,
): WidgetRepresentation {
  const ctx: Ctx = { snap, view, now };
  const pick = (t: Theme) => {
    switch (name) {
      case "SgCalendarSmall":
        return <Small t={t} ctx={ctx} />;
      case "SgCalendarMedium":
        return <Medium t={t} ctx={ctx} />;
      case "SgCalendarLarge":
        return <Large t={t} ctx={ctx} />;
      default:
        return <Agenda t={t} ctx={ctx} />;
    }
  };
  return { light: pick(LIGHT), dark: pick(DARK) };
}
