import AppIntents
import SwiftUI
import WidgetKit

struct CalendarEntry: TimelineEntry {
    let date: Date
    let snapshot: CalSnapshot
    let state: ViewState
}

struct CalendarProvider: TimelineProvider {
    func placeholder(in context: Context) -> CalendarEntry {
        CalendarEntry(date: Date(), snapshot: .empty, state: Store.defaultState(now: Date()))
    }

    func getSnapshot(in context: Context, completion: @escaping (CalendarEntry) -> Void) {
        completion(makeEntry())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CalendarEntry>) -> Void) {
        let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date().addingTimeInterval(1800)
        completion(Timeline(entries: [makeEntry()], policy: .after(next)))
    }

    private func makeEntry() -> CalendarEntry {
        let now = Date()
        return CalendarEntry(date: now, snapshot: Store.loadSnapshot(), state: Store.loadState(now: now))
    }
}

// MARK: - Общие элементы

struct MessageView: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.footnote)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct EventRow: View {
    let event: CalEvent
    var prefix: String? = nil

    var body: some View {
        Link(destination: event.link) {
            HStack(spacing: 6) {
                RoundedRectangle(cornerRadius: 2)
                    .fill(event.color)
                    .frame(width: 3)
                VStack(alignment: .leading, spacing: 0) {
                    Text(headline)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Text(event.subtitle)
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .frame(height: 30)
        }
    }

    private var headline: String {
        let parts = [prefix, event.timeRange, event.title].compactMap { $0 }.filter { !$0.isEmpty }
        return parts.joined(separator: "  ")
    }
}

struct DayListView: View {
    let snapshot: CalSnapshot
    let selected: String
    let limit: Int

    var body: some View {
        let list = snapshot.events(on: selected)
        VStack(alignment: .leading, spacing: 2) {
            Text(DateUtil.dayTitle(selected))
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(sgBrandColor)
                .lineLimit(1)
            if list.isEmpty {
                Text("Записей нет")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
            } else {
                ForEach(Array(list.prefix(limit)), id: \.uid) { e in
                    EventRow(event: e)
                }
                if list.count > limit {
                    Text("+ ещё \(list.count - limit)")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 0)
        }
    }
}

struct MonthHeader: View {
    let month: String
    let compact: Bool

    var body: some View {
        HStack(spacing: 0) {
            Button(intent: ShiftMonthIntent(delta: -1)) {
                Image(systemName: "chevron.left")
                    .font(.system(size: compact ? 11 : 13, weight: .bold))
                    .foregroundStyle(sgBrandColor)
                    .frame(width: 28, height: 22)
            }
            .buttonStyle(.plain)
            Button(intent: TodayIntent()) {
                Text(DateUtil.monthTitle(month))
                    .font(.system(size: compact ? 12 : 14, weight: .bold))
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.plain)
            Button(intent: ShiftMonthIntent(delta: 1)) {
                Image(systemName: "chevron.right")
                    .font(.system(size: compact ? 11 : 13, weight: .bold))
                    .foregroundStyle(sgBrandColor)
                    .frame(width: 28, height: 22)
            }
            .buttonStyle(.plain)
        }
    }
}

struct MonthGridView: View {
    let snapshot: CalSnapshot
    let state: ViewState
    let today: String
    let cellHeight: CGFloat
    let fontSize: CGFloat
    let dots: Bool

    private let weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]

    var body: some View {
        let cells = DateUtil.grid(state.month)
        let counts = snapshot.countByDay()
        let weeks = stride(from: 0, to: cells.count, by: 7).map { Array(cells[$0..<min($0 + 7, cells.count)]) }
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(weekdays, id: \.self) { w in
                    Text(w)
                        .font(.system(size: fontSize - 1))
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                }
            }
            ForEach(weeks.indices, id: \.self) { i in
                HStack(spacing: 0) {
                    ForEach(weeks[i], id: \.date) { cell in
                        DayCellView(
                            cell: cell,
                            selected: cell.date == state.selected,
                            isToday: cell.date == today,
                            has: (counts[cell.date] ?? 0) > 0,
                            height: cellHeight,
                            fontSize: fontSize,
                            dots: dots
                        )
                    }
                }
            }
        }
    }
}

struct DayCellView: View {
    let cell: GridCell
    let selected: Bool
    let isToday: Bool
    let has: Bool
    let height: CGFloat
    let fontSize: CGFloat
    let dots: Bool

    var body: some View {
        let size = min(height - (dots ? 6 : 0), 26)
        Button(intent: SelectDayIntent(date: cell.date)) {
            VStack(spacing: 0) {
                ZStack {
                    if selected {
                        Circle().fill(sgBrandColor)
                    } else if isToday {
                        Circle().stroke(sgBrandColor, lineWidth: 1)
                    }
                    Text("\(cell.day)")
                        .font(.system(size: fontSize, weight: has || isToday ? .bold : .regular))
                        .foregroundStyle(numberColor)
                }
                .frame(width: size, height: size)
                if dots {
                    Circle()
                        .fill(has ? sgAccentColor : Color.clear)
                        .frame(width: 4, height: 4)
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var numberColor: Color {
        if selected { return .white }
        if !cell.inMonth { return Color.secondary.opacity(0.45) }
        if isToday { return sgBrandColor }
        return has ? .primary : .secondary
    }
}

// MARK: - Календарь (малый / средний / большой)

struct CalendarWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: CalendarEntry

    var body: some View {
        Group {
            if let message = entry.snapshot.message {
                MessageView(text: message)
            } else {
                content
            }
        }
        .containerBackground(.background, for: .widget)
    }

    @ViewBuilder
    private var content: some View {
        let today = DateUtil.iso(entry.date)
        switch family {
        case .systemSmall:
            SmallView(entry: entry, today: today)
        case .systemMedium:
            HStack(alignment: .top, spacing: 8) {
                VStack(spacing: 2) {
                    MonthHeader(month: entry.state.month, compact: true)
                    MonthGridView(
                        snapshot: entry.snapshot, state: entry.state, today: today,
                        cellHeight: 17, fontSize: 10, dots: false
                    )
                }
                .frame(maxWidth: .infinity)
                DayListView(snapshot: entry.snapshot, selected: entry.state.selected, limit: 3)
                    .frame(maxWidth: .infinity)
            }
        default:
            VStack(spacing: 4) {
                MonthHeader(month: entry.state.month, compact: false)
                MonthGridView(
                    snapshot: entry.snapshot, state: entry.state, today: today,
                    cellHeight: 27, fontSize: 12, dots: true
                )
                Divider()
                DayListView(snapshot: entry.snapshot, selected: entry.state.selected, limit: 3)
            }
        }
    }
}

struct SmallView: View {
    let entry: CalendarEntry
    let today: String

    var body: some View {
        let todayCount = entry.snapshot.events(on: today).count
        let next = entry.snapshot.upcoming(from: entry.date, limit: 1).first
        VStack(alignment: .leading, spacing: 2) {
            Text(DateUtil.dayTitle(today))
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(sgBrandColor)
                .lineLimit(1)
            Text("Сегодня записей: \(todayCount)")
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
                .lineLimit(1)
            Spacer(minLength: 0)
            if let n = next {
                Text(n.date == today ? (n.time.isEmpty ? "Сегодня" : n.time) : "\(DateUtil.shortDay(n.date, now: entry.date)) \(n.time)")
                    .font(.system(size: 20, weight: .bold))
                    .foregroundStyle(n.color)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Text(n.title)
                    .font(.system(size: 13, weight: .semibold))
                    .lineLimit(1)
                Text(n.subtitle)
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            } else {
                Text("Ближайших записей нет")
                    .font(.system(size: 13))
                    .foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(next?.link ?? URL(string: "sgautoservice://planner"))
    }
}

struct SgCalendarWidget: Widget {
    let kind = "SgCalendarWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: CalendarProvider()) { entry in
            CalendarWidgetView(entry: entry)
        }
        .configurationDisplayName("Календарь записей")
        .description("Месяц, записи на осмотр и заказ-наряды по дням.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

// MARK: - Повестка

struct AgendaWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: CalendarEntry

    var body: some View {
        Group {
            if let message = entry.snapshot.message {
                MessageView(text: message)
            } else {
                let limit = family == .systemLarge ? 6 : 2
                let list = entry.snapshot.upcoming(from: entry.date, limit: limit)
                VStack(alignment: .leading, spacing: 2) {
                    Link(destination: URL(string: "sgautoservice://planner")!) {
                        Text("Ближайшие записи")
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(.primary)
                    }
                    if list.isEmpty {
                        Text("Записей нет")
                            .font(.system(size: 12))
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(list, id: \.uid) { e in
                            EventRow(event: e, prefix: DateUtil.shortDay(e.date, now: entry.date))
                        }
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
        .containerBackground(.background, for: .widget)
    }
}

struct SgAgendaWidget: Widget {
    let kind = "SgAgendaWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: CalendarProvider()) { entry in
            AgendaWidgetView(entry: entry)
        }
        .configurationDisplayName("Повестка")
        .description("Список ближайших записей.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}
