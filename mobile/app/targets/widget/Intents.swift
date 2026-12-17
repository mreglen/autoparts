import AppIntents
import WidgetKit

private func stateFor(month: String, now: Date) -> ViewState {
    let today = DateUtil.iso(now)
    let selected = month == String(today.prefix(7)) ? today : "\(month)-01"
    return ViewState(month: month, selected: selected, setOn: today)
}

struct ShiftMonthIntent: AppIntent {
    static let title: LocalizedStringResource = "Сменить месяц"

    @Parameter(title: "Сдвиг")
    var delta: Int

    init() { delta = 0 }
    init(delta: Int) { self.delta = delta }

    func perform() async throws -> some IntentResult {
        let now = Date()
        let current = Store.loadState(now: now)
        Store.saveState(stateFor(month: DateUtil.shift(month: current.month, by: delta), now: now))
        return .result()
    }
}

struct SelectDayIntent: AppIntent {
    static let title: LocalizedStringResource = "Выбрать день"

    @Parameter(title: "Дата")
    var date: String

    init() { date = "" }
    init(date: String) { self.date = date }

    func perform() async throws -> some IntentResult {
        guard DateUtil.date(date) != nil else { return .result() }
        let now = Date()
        Store.saveState(
            ViewState(month: String(date.prefix(7)), selected: date, setOn: DateUtil.iso(now))
        )
        return .result()
    }
}

struct TodayIntent: AppIntent {
    static let title: LocalizedStringResource = "Сегодня"

    init() {}

    func perform() async throws -> some IntentResult {
        Store.saveState(Store.defaultState(now: Date()))
        return .result()
    }
}
