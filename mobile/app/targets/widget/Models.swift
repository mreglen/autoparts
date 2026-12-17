import Foundation
import SwiftUI

let appGroupId = "group.ru.svoygarage.autoservice"
let snapshotKey = "widget.snapshot.v1"
let stateKey = "widget.state.v1"

let sgBrandColor = Color(red: 0.145, green: 0.388, blue: 0.922)
let sgAccentColor = Color(red: 0.976, green: 0.451, blue: 0.086)

struct CalEvent: Codable {
    let id: Int
    let kind: String
    let date: String
    let time: String
    let endTime: String
    let client: String
    let vehicle: String
    let status: String
    let zone: String
    let number: String
    let url: String

    var uid: String { "\(kind)-\(id)-\(date)" }
    var isInspection: Bool { kind == "inspection" }
    var color: Color { isInspection ? sgAccentColor : sgBrandColor }

    var title: String {
        if !client.isEmpty { return client }
        if !number.isEmpty { return "№\(number)" }
        return "Без клиента"
    }

    var subtitle: String {
        let k = isInspection ? "Осмотр" : "Заказ-наряд"
        return vehicle.isEmpty ? k : "\(k) · \(vehicle)"
    }

    var timeRange: String {
        if time.isEmpty { return "Время не задано" }
        return endTime.isEmpty ? time : "\(time)–\(endTime)"
    }

    var link: URL { URL(string: url) ?? URL(string: "sgautoservice://planner")! }
}

struct CalSnapshot: Codable {
    let v: Int
    let updatedAt: String
    let state: String
    let events: [CalEvent]

    static let empty = CalSnapshot(v: 1, updatedAt: "", state: "signedOut", events: [])

    var message: String? {
        switch state {
        case "signedOut": return "Откройте приложение и войдите, чтобы увидеть календарь"
        case "noAccess": return "Нет доступа к планировщику"
        default: return nil
        }
    }

    func events(on date: String) -> [CalEvent] {
        events.filter { $0.date == date }
    }

    func countByDay() -> [String: Int] {
        var out: [String: Int] = [:]
        for e in events { out[e.date, default: 0] += 1 }
        return out
    }

    func upcoming(from now: Date, limit: Int) -> [CalEvent] {
        let today = DateUtil.iso(now)
        let hm = DateUtil.hhmm(now)
        return events
            .filter { $0.date > today || ($0.date == today && ($0.time.isEmpty || $0.time >= hm)) }
            .sorted { ($0.date, $0.time.isEmpty ? "99:99" : $0.time) < ($1.date, $1.time.isEmpty ? "99:99" : $1.time) }
            .prefix(limit)
            .map { $0 }
    }
}

struct ViewState: Codable {
    var month: String
    var selected: String
    var setOn: String?
}

struct GridCell {
    let date: String
    let day: Int
    let inMonth: Bool
}

enum Store {
    static var defaults: UserDefaults? { UserDefaults(suiteName: appGroupId) }

    static func loadSnapshot() -> CalSnapshot {
        guard
            let raw = defaults?.string(forKey: snapshotKey),
            let data = raw.data(using: .utf8),
            let snap = try? JSONDecoder().decode(CalSnapshot.self, from: data),
            snap.v == 1
        else { return .empty }
        return snap
    }

    static func defaultState(now: Date) -> ViewState {
        let today = DateUtil.iso(now)
        return ViewState(month: String(today.prefix(7)), selected: today, setOn: today)
    }

    static func loadState(now: Date) -> ViewState {
        let today = DateUtil.iso(now)
        guard
            let raw = defaults?.string(forKey: stateKey),
            let data = raw.data(using: .utf8),
            let state = try? JSONDecoder().decode(ViewState.self, from: data),
            state.setOn == today
        else { return defaultState(now: now) }
        return state
    }

    static func saveState(_ state: ViewState) {
        guard
            let data = try? JSONEncoder().encode(state),
            let raw = String(data: data, encoding: .utf8)
        else { return }
        defaults?.set(raw, forKey: stateKey)
    }
}

enum DateUtil {
    static let cal: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.firstWeekday = 2
        c.locale = Locale(identifier: "ru_RU")
        return c
    }()

    private static func formatter(_ format: String) -> DateFormatter {
        let f = DateFormatter()
        f.calendar = cal
        f.locale = Locale(identifier: "ru_RU")
        f.dateFormat = format
        return f
    }

    static func iso(_ d: Date) -> String { formatter("yyyy-MM-dd").string(from: d) }
    static func hhmm(_ d: Date) -> String { formatter("HH:mm").string(from: d) }
    static func date(_ iso: String) -> Date? { formatter("yyyy-MM-dd").date(from: iso) }

    static func shift(month key: String, by delta: Int) -> String {
        guard
            let first = date("\(key)-01"),
            let moved = cal.date(byAdding: .month, value: delta, to: first)
        else { return key }
        return String(iso(moved).prefix(7))
    }

    static func monthTitle(_ key: String) -> String {
        guard let first = date("\(key)-01") else { return key }
        let s = formatter("LLLL yyyy").string(from: first)
        return s.prefix(1).uppercased() + s.dropFirst()
    }

    static func dayTitle(_ isoDay: String) -> String {
        guard let d = date(isoDay) else { return isoDay }
        let s = formatter("EEE, d MMMM").string(from: d)
        return s.prefix(1).uppercased() + s.dropFirst()
    }

    static func shortDay(_ isoDay: String, now: Date) -> String {
        if isoDay == iso(now) { return "Сегодня" }
        if let t = cal.date(byAdding: .day, value: 1, to: now), isoDay == iso(t) { return "Завтра" }
        guard let d = date(isoDay) else { return isoDay }
        return formatter("d MMM").string(from: d)
    }

    static func grid(_ key: String) -> [GridCell] {
        guard let first = date("\(key)-01") else { return [] }
        let lead = (cal.component(.weekday, from: first) + 5) % 7
        let days = cal.range(of: .day, in: .month, for: first)?.count ?? 30
        let weeks = (lead + days + 6) / 7
        var cells: [GridCell] = []
        for i in 0..<(weeks * 7) {
            guard let d = cal.date(byAdding: .day, value: i - lead, to: first) else { continue }
            let inMonth = String(iso(d).prefix(7)) == key
            cells.append(GridCell(date: iso(d), day: cal.component(.day, from: d), inMonth: inMonth))
        }
        return cells
    }
}
