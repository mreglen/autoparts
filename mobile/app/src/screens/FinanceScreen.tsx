import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import {
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Download,
  Phone,
} from "lucide-react-native";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import {
  deleteFinanceExpense,
  deleteFinanceReceipt,
  fetchClientsWithDebt,
  fetchExpenseArticles,
  fetchFinanceExpenses,
  fetchFinanceReceipts,
  patchFinanceReceipt,
  PAYMENT_METHOD_LABELS,
  shareFinanceExpensesXlsx,
  shareFinanceReceiptsXlsx,
  type ClientDebtRow,
  type FinanceExpense,
  type FinanceExpenseArticle,
  type FinanceReceipt,
  type FinanceReceiptsResponse,
  type PaymentMethod,
} from "../api/finance";
import { canAccessSection } from "../auth/access";
import {
  canonicalExpenseArticleName,
  PINNED_EXPENSE_ARTICLES,
} from "../components/finance/expenseArticles";
import { usePermissionCodes } from "../auth/permissions";
import { useSession } from "../auth/session";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  ConfirmDialog,
  DatePickerField,
  EmptyState,
  Screen,
  SearchField,
  Sheet,
  SkeletonRows,
  StaleDataBadge,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { runAfterModalClose } from "../navigation/afterModalClose";
import { pageFiltersKey } from "../storage/keys";
import { usePersistedState } from "../storage/usePersistedState";
import { useTheme } from "../theme/useTheme";
import { radius } from "../theme/tokens";
import { AppText as Text } from "@sg/shared/components/ui";
import {
  formatMoney,
  formatServerDate,
  formatServerDateTime,
  plural,
  toDateInputValue,
  toIsoDate,
} from "../utils/format";

type Tab = "receipts" | "expenses" | "debts";
type ReceiptMethodFilter = "all" | PaymentMethod;
type ExpenseTypeFilter = string;

const METHOD_OPTIONS: { id: ReceiptMethodFilter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "card", label: "Карта" },
  { id: "cash", label: "Наличные" },
  { id: "bank", label: "Расчётный счёт" },
];

const EXPENSE_SALARY_ARTICLE = PINNED_EXPENSE_ARTICLES[0];

/** Отображаемый ярлык расхода: «Зарплата» и salary без статьи → «Заработная плата». */
function expenseLabel(e: {
  type?: string | null;
  type_label?: string | null;
  article_name?: string | null;
}): string {
  return canonicalExpenseArticleName(
    e.article_name ||
      (e.type === "salary" ? EXPENSE_SALARY_ARTICLE : e.type_label) ||
      e.type ||
      "",
  );
}

const TABS: { id: Tab; label: string }[] = [
  { id: "receipts", label: "Поступления" },
  { id: "expenses", label: "Расходы" },
  { id: "debts", label: "Долги" },
];

interface FinanceFilters {
  dateFrom: string;
  dateTo: string;
  method: ReceiptMethodFilter;
  expenseType: ExpenseTypeFilter;
  tab: Tab;
}

function monthStart(): string {
  const d = new Date();
  return toIsoDate(new Date(d.getFullYear(), d.getMonth(), 1));
}

function defaultFinanceFilters(): FinanceFilters {
  return {
    dateFrom: monthStart(),
    dateTo: toIsoDate(new Date()),
    method: "all",
    expenseType: "all",
    tab: "receipts",
  };
}

function isIsoDate(value: string | null | undefined): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? "");
}

function sanitizeFinanceFilters(
  value: Partial<FinanceFilters> | null | undefined,
): FinanceFilters {
  const defaults = defaultFinanceFilters();
  const today = toIsoDate(new Date());
  let dateFrom = isIsoDate(value?.dateFrom)
    ? value!.dateFrom!
    : defaults.dateFrom;
  let dateTo = isIsoDate(value?.dateTo) ? value!.dateTo! : defaults.dateTo;
  if (dateFrom > today) dateFrom = today;
  if (dateTo > today) dateTo = today;
  if (dateFrom > dateTo) dateTo = dateFrom;
  const method = METHOD_OPTIONS.some((o) => o.id === value?.method)
    ? (value!.method as ReceiptMethodFilter)
    : "all";
  const expenseTypeRaw = value?.expenseType;
  const expenseType =
    typeof expenseTypeRaw === "string" && expenseTypeRaw
      ? expenseTypeRaw === "salary" || expenseTypeRaw === "Зарплата"
        ? EXPENSE_SALARY_ARTICLE
        : expenseTypeRaw === "other"
          ? "Прочее"
          : expenseTypeRaw
      : "all";
  const tab = TABS.some((o) => o.id === value?.tab)
    ? (value!.tab as Tab)
    : "receipts";
  return { dateFrom, dateTo, method, expenseType, tab };
}

function isoToLocalDate(value: string | null | undefined): Date | null {
  if (!isIsoDate(value)) return null;
  const [year, month, day] = value!.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function ddmm(value: string): string {
  const d = isoToLocalDate(value);
  if (!d) return value;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}`;
}

function FinanceField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View className="flex-row justify-between gap-3">
      <Text style={{ color: colors.inkMuted, fontSize: 12 }}>{label}</Text>
      <Text
        className="flex-1 text-right"
        style={{ color: colors.ink, fontSize: 12, fontWeight: "500" }}
      >
        {children}
      </Text>
    </View>
  );
}

function methodColor(
  method: PaymentMethod | "all",
  colors: ReturnType<typeof useTheme>["colors"],
): string {
  if (method === "card") return colors.brand;
  if (method === "cash") return colors.success;
  if (method === "bank") return colors.warning;
  return colors.ink;
}

export function FinanceScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const { user } = useSession();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const codes = usePermissionCodes();
  const canCancelReceipt =
    canAccessSection(user, codes, "finance") ||
    canAccessSection(user, codes, "orders");
  const canManageExpenses =
    canAccessSection(user, codes, "finance") ||
    canAccessSection(user, codes, "reports");

  const filterDefaults = useMemo(() => defaultFinanceFilters(), []);
  const [filtersStored, setFiltersStored] = usePersistedState<FinanceFilters>(
    pageFiltersKey("finance"),
    filterDefaults,
  );
  const filters = useMemo(
    () => sanitizeFinanceFilters(filtersStored),
    [filtersStored],
  );
  const { dateFrom, dateTo, method, expenseType, tab } = filters;
  const updateFilters = useCallback(
    (patch: Partial<FinanceFilters>) => {
      setFiltersStored((prev) => ({
        ...sanitizeFinanceFilters(prev),
        ...patch,
      }));
    },
    [setFiltersStored],
  );

  const [receipts, setReceipts] = useState<FinanceReceiptsResponse | null>(
    null,
  );
  const [expenses, setExpenses] = useState<{
    total: number;
    count: number;
    items: FinanceExpense[];
  } | null>(null);
  const [expenseArticles, setExpenseArticles] = useState<
    FinanceExpenseArticle[]
  >([]);
  const [debts, setDebts] = useState<ClientDebtRow[]>([]);
  const [debtQuery, setDebtQuery] = useState("");
  const [debtTotal, setDebtTotal] = useState(0);
  const [listQuery, setListQuery] = useState("");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState<{ fetchedAt: number } | null>(null);
  const [xlsxBusy, setXlsxBusy] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [receiptDetail, setReceiptDetail] = useState<FinanceReceipt | null>(
    null,
  );
  const [savingReceiptDate, setSavingReceiptDate] = useState(false);
  const [confirmCancelReceipt, setConfirmCancelReceipt] = useState(false);
  const [cancelingReceipt, setCancelingReceipt] = useState(false);

  const [expenseDetail, setExpenseDetail] = useState<FinanceExpense | null>(
    null,
  );
  const [confirmDeleteExpense, setConfirmDeleteExpense] = useState(false);
  const [deletingExpense, setDeletingExpense] = useState(false);

  const debtOffsetRef = useRef(0);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        if (tab === "receipts") {
          const r = await fetchFinanceReceipts({ dateFrom, dateTo });
          setReceipts(r);
          setStale(null);
        } else if (tab === "expenses") {
          const [r, articlesRes] = await Promise.all([
            fetchFinanceExpenses(dateFrom, dateTo),
            fetchExpenseArticles().catch(() => null),
          ]);
          setExpenses({
            total: Number(r.data.total_amount ?? 0),
            count: Number(r.data.count ?? 0),
            items: r.data.items ?? [],
          });
          if (articlesRes) setExpenseArticles(articlesRes.data ?? []);
          setStale(r.stale ? { fetchedAt: r.fetchedAt } : null);
        } else {
          debtOffsetRef.current = 0;
          const r = await fetchClientsWithDebt({
            q: debtQuery.trim() || undefined,
            limit: 200,
          });
          const withDebt = (r.data.items ?? []).filter(
            (c) => Number(c.debt_amount) > 0,
          );
          setDebts(withDebt);
          setDebtTotal(withDebt.reduce((s, c) => s + Number(c.debt_amount), 0));
          setStale(r.stale ? { fetchedAt: r.fetchedAt } : null);
        }
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [tab, dateFrom, dateTo, debtQuery, show],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // Перезагрузка при возврате на экран — после сохранения расхода в
  // ExpenseForm. Отслеживаем переход focus false→true, чтобы не делать
  // двойной fetch при смене фильтров (load меняет идентичность от deps).
  const isFocused = useIsFocused();
  const wasFocusedRef = useRef(true);
  useEffect(() => {
    if (isFocused && !wasFocusedRef.current) void load(true);
    wasFocusedRef.current = isFocused;
  }, [isFocused, load]);

  const openOrder = useCallback(
    (orderId: number) => {
      navigation.navigate("OrderDetail", { id: orderId });
    },
    [navigation],
  );

  const saveReceiptDate = async (paidAt: string) => {
    if (!receiptDetail || !paidAt || !canCancelReceipt) return;
    const current = toDateInputValue(
      receiptDetail.paid_at ?? receiptDetail.created_at,
    );
    if (paidAt === current) return;
    setSavingReceiptDate(true);
    try {
      const updated = await patchFinanceReceipt(receiptDetail.id, {
        paid_at: paidAt,
      });
      setReceiptDetail(updated);
      setReceipts((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            }
          : prev,
      );
      void load(true);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setSavingReceiptDate(false);
    }
  };

  const cancelReceipt = async () => {
    if (!receiptDetail || cancelingReceipt) return;
    setCancelingReceipt(true);
    try {
      await deleteFinanceReceipt(receiptDetail.id);
      show("Поступление отменено", "success");
      setConfirmCancelReceipt(false);
      setReceiptDetail(null);
      void load(true);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setCancelingReceipt(false);
    }
  };

  const deleteExpense = async () => {
    if (!expenseDetail || deletingExpense) return;
    setDeletingExpense(true);
    try {
      await deleteFinanceExpense(expenseDetail.id);
      show("Расход удалён", "success");
      setConfirmDeleteExpense(false);
      setExpenseDetail(null);
      void load(true);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setDeletingExpense(false);
    }
  };

  const exportReport = async () => {
    if (xlsxBusy || tab === "debts") return;
    setXlsxBusy(true);
    try {
      if (tab === "receipts") {
        await shareFinanceReceiptsXlsx(dateFrom, dateTo);
      } else {
        await shareFinanceExpensesXlsx(dateFrom, dateTo);
      }
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setXlsxBusy(false);
    }
  };

  const listQ = listQuery.trim().toLowerCase();
  const receiptItems = useMemo(() => receipts?.items ?? [], [receipts]);
  const filteredReceipts = useMemo(() => {
    const byMethod =
      method === "all"
        ? receiptItems
        : receiptItems.filter((r) => r.method === method);
    if (!listQ) return byMethod;
    const digitsQ = listQ.replace(/\s+/g, "");
    return byMethod.filter((r) => {
      const text = [r.client_name, r.client_phone, r.repair_order_number]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (text.includes(listQ)) return true;
      // Поиск по сумме: «8000» или «8 000» — сравниваем без пробелов.
      if (/^\d+$/.test(digitsQ)) {
        const amount = String(Math.round(Number(r.amount || 0)));
        if (amount.includes(digitsQ)) return true;
      }
      return false;
    });
  }, [receiptItems, method, listQ]);
  const receiptsTotal =
    method === "all"
      ? Number(receipts?.total_amount ?? 0)
      : filteredReceipts.reduce((s, r) => s + Number(r.amount || 0), 0);

  const expenseItems = useMemo(() => expenses?.items ?? [], [expenses]);

  const expenseArticleOptions = useMemo(() => {
    const labels = new Map<string, string>();
    const add = (raw?: string | null) => {
      const label = canonicalExpenseArticleName(raw);
      if (label) labels.set(label.toLowerCase(), label);
    };
    PINNED_EXPENSE_ARTICLES.forEach(add);
    expenseArticles.forEach((a) => add(a.name));
    expenseItems.forEach((row) => add(expenseLabel(row)));
    const pinned = PINNED_EXPENSE_ARTICLES.map((name) => ({
      id: name,
      label: name,
    }));
    const rest = [...labels.entries()]
      .filter(
        ([key]) =>
          !PINNED_EXPENSE_ARTICLES.some((p) => p.toLowerCase() === key),
      )
      .map(([, label]) => label)
      .sort((a, b) => a.localeCompare(b, "ru"))
      .map((label) => ({ id: label, label }));
    return [{ id: "all", label: "Все" }, ...pinned, ...rest];
  }, [expenseArticles, expenseItems]);

  const expenseArticleFilter = expenseArticleOptions.some(
    (o) => o.id === expenseType,
  )
    ? expenseType
    : "all";

  const filteredExpenses = useMemo(() => {
    const byArticle =
      expenseArticleFilter === "all"
        ? expenseItems
        : expenseItems.filter(
            (e) =>
              expenseLabel(e).toLowerCase() ===
              expenseArticleFilter.toLowerCase(),
          );
    if (!listQ) return byArticle;
    return byArticle.filter((e) =>
      [
        e.article_name,
        e.type_label,
        e.description,
        e.employee_name,
        e.created_by_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(listQ),
    );
  }, [expenseItems, expenseArticleFilter, listQ]);
  const expensesTotal =
    expenseArticleFilter === "all"
      ? (expenses?.total ?? 0)
      : filteredExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);

  const todayDate = useMemo(() => new Date(), []);
  const todayIso = useMemo(() => toIsoDate(todayDate), [todayDate]);
  const dateFromMaxDate =
    dateTo < todayIso ? (isoToLocalDate(dateTo) ?? todayDate) : todayDate;
  const dateToMinDate = isoToLocalDate(dateFrom) ?? todayDate;

  const receiptDateValue = receiptDetail
    ? toDateInputValue(receiptDetail.paid_at ?? receiptDetail.created_at)
    : "";

  const methodTotals: { id: ReceiptMethodFilter; label: string; sum: number }[] =
    [
      { id: "all", label: "Все", sum: Number(receipts?.total_amount ?? 0) },
      { id: "card", label: "Карта", sum: Number(receipts?.totals?.card ?? 0) },
      {
        id: "cash",
        label: "Наличные",
        sum: Number(receipts?.totals?.cash ?? 0),
      },
      {
        id: "bank",
        label: "Расчётный счёт",
        sum: Number(receipts?.totals?.bank ?? 0),
      },
    ];

  return (
    <Screen underHeader scroll={false} contentContainerStyle={{ paddingTop: 8 }}>
      <View className="flex-row items-center gap-2">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0, flexShrink: 1 }}
          contentContainerStyle={{ gap: 6 }}
        >
          {TABS.map((item) => (
            <Chip
              key={item.id}
              title={item.label}
              active={tab === item.id}
              onPress={() => updateFilters({ tab: item.id })}
            />
          ))}
        </ScrollView>
        {tab !== "debts" ? (
          <Pressable
            onPress={() => void exportReport()}
            disabled={xlsxBusy || loading}
            hitSlop={8}
            className="ml-auto items-center justify-center"
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
            }}
            accessibilityLabel="Экспорт в Excel"
          >
            <Download
              size={16}
              color={xlsxBusy ? colors.inkFaint : colors.brand}
            />
          </Pressable>
        ) : null}
      </View>

      {tab !== "debts" ? (
        <>
          <Pressable
            onPress={() => setFiltersOpen((prev) => !prev)}
            className="mt-2.5 flex-row items-center gap-2 px-4"
            style={{
              height: 40,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 13,
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: filtersOpen }}
          >
            <CalendarDays size={15} color={colors.brand} />
            <Text
              className="flex-1"
              style={{ color: colors.ink, fontSize: 12, fontWeight: "700" }}
            >
              Период: {ddmm(dateFrom)} — {ddmm(dateTo)}
            </Text>
            {filtersOpen ? (
              <ChevronUp size={15} color={colors.inkMuted} />
            ) : (
              <ChevronDown size={15} color={colors.inkMuted} />
            )}
          </Pressable>
          {filtersOpen ? (
            <View
              className="mt-2 gap-3 px-3 py-3"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.row,
              }}
            >
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <DatePickerField
                    label="С"
                    value={dateFrom}
                    onChange={(value) =>
                      updateFilters({
                        dateFrom: value,
                        dateTo: value > dateTo ? value : dateTo,
                      })
                    }
                    maximumDate={dateFromMaxDate}
                  />
                </View>
                <View className="flex-1">
                  <DatePickerField
                    label="По"
                    value={dateTo}
                    onChange={(value) =>
                      updateFilters({
                        dateTo: value,
                        dateFrom: value < dateFrom ? value : dateFrom,
                      })
                    }
                    minimumDate={dateToMinDate}
                    maximumDate={todayDate}
                  />
                </View>
              </View>
            </View>
          ) : null}
          <View className="mt-2.5">
            <SearchField
              value={listQuery}
              onChangeText={setListQuery}
              placeholder={
                tab === "receipts"
                  ? "Клиент, телефон, № заказа"
                  : "Статья, описание, сотрудник"
              }
            />
          </View>
        </>
      ) : (
        <View className="mt-2.5">
          <SearchField
            value={debtQuery}
            onChangeText={setDebtQuery}
            placeholder="Клиент"
          />
        </View>
      )}

      {tab === "receipts" ? (
        <View className="mt-2.5 flex-row flex-wrap" style={{ gap: 6 }}>
          {methodTotals.map((m) => {
            const active = method === m.id;
            const valueColor = methodColor(m.id, colors);
            return (
              <Pressable
                key={m.id}
                onPress={() => updateFilters({ method: m.id })}
                className="px-3 py-2"
                style={{
                  width: "49%",
                  minHeight: 58,
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: active ? colors.brand : colors.line,
                  borderRadius: 14,
                }}
              >
                <Text
                  style={{
                    color: colors.inkMuted,
                    fontSize: 10,
                    lineHeight: 13,
                  }}
                >
                  {m.label}
                </Text>
                <Text
                  className="mt-0.5"
                  style={{
                    color: valueColor,
                    fontSize: 15,
                    lineHeight: 19,
                    fontWeight: "800",
                  }}
                >
                  {formatMoney(m.sum)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : tab === "expenses" ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="mt-2.5"
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ gap: 6 }}
        >
          {expenseArticleOptions.map((option) => (
            <Chip
              key={option.id}
              title={option.label}
              active={expenseArticleFilter === option.id}
              onPress={() => updateFilters({ expenseType: option.id })}
            />
          ))}
        </ScrollView>
      ) : null}

      {stale ? <StaleDataBadge fetchedAt={stale.fetchedAt} /> : null}

      <ScrollView
        className="mt-2.5 flex-1"
        contentContainerStyle={{ paddingBottom: 12 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load(true)}
            tintColor={colors.brand}
          />
        }
      >
        {loading ? (
          <SkeletonRows count={8} />
        ) : tab === "receipts" ? (
          <>
            <View className="mb-2 flex-row items-baseline justify-between">
              <Text
                style={{
                  color: colors.inkMuted,
                  fontSize: 13,
                  fontWeight: "800",
                }}
              >
                Поступления
              </Text>
              <Text
                style={{ color: colors.inkMuted, fontSize: 11 }}
              >
                {filteredReceipts.length}{" "}
                {plural(
                  filteredReceipts.length,
                  "поступление",
                  "поступления",
                  "поступлений",
                )}
                {" · "}
                {formatMoney(receiptsTotal)}
              </Text>
            </View>
            {filteredReceipts.length === 0 ? (
              <EmptyState
                title={
                  listQ ? "Ничего не найдено" : "Нет поступлений за период"
                }
              />
            ) : (
              filteredReceipts.map((r) => (
                <Pressable
                  key={r.id}
                  onPress={() => setReceiptDetail(r)}
                  className="mb-2 flex-row items-center px-4"
                  style={{
                    minHeight: 54,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 14,
                  }}
                >
                  <View className="min-w-0 flex-1">
                    <Text
                      style={{
                        color: colors.ink,
                        fontSize: 13,
                        lineHeight: 18,
                        fontWeight: "700",
                      }}
                      numberOfLines={1}
                    >
                      {r.client_name || "—"} · заказ №
                      {r.repair_order_number || "—"}
                    </Text>
                    <Text
                      className="mt-0.5"
                      style={{
                        color: colors.inkMuted,
                        fontSize: 11,
                        lineHeight: 15,
                      }}
                      numberOfLines={1}
                    >
                      {formatServerDateTime(r.paid_at ?? r.created_at)} ·{" "}
                      {(PAYMENT_METHOD_LABELS[r.method] ?? r.method).toLowerCase()}
                    </Text>
                  </View>
                  <Text
                    className="ml-3"
                    style={{
                      color: methodColor(r.method, colors),
                      fontSize: 11,
                      lineHeight: 16,
                      fontWeight: "700",
                    }}
                  >
                    {formatMoney(r.amount)}
                  </Text>
                </Pressable>
              ))
            )}
          </>
        ) : tab === "expenses" ? (
          <>
            <View className="mb-2 flex-row items-baseline justify-between">
              <Text
                style={{
                  color: colors.inkMuted,
                  fontSize: 13,
                  fontWeight: "800",
                }}
              >
                Расходы
              </Text>
              <Text style={{ color: colors.danger, fontSize: 12, fontWeight: "800" }}>
                −{formatMoney(expensesTotal)}
              </Text>
            </View>
            {filteredExpenses.length === 0 ? (
              <EmptyState
                title={
                  listQ
                    ? "Ничего не найдено"
                    : expenseArticleFilter === "all"
                      ? "Нет расходов за период"
                      : "Нет расходов по этой статье"
                }
              />
            ) : (
              filteredExpenses.map((e) => (
                <Pressable
                  key={e.id}
                  onPress={() => setExpenseDetail(e)}
                  className="mb-2 flex-row items-center px-4"
                  style={{
                    minHeight: 54,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 14,
                  }}
                >
                  <View className="min-w-0 flex-1">
                    <Text
                      style={{
                        color: colors.ink,
                        fontSize: 13,
                        lineHeight: 18,
                        fontWeight: "700",
                      }}
                      numberOfLines={1}
                    >
                      {expenseLabel(e)}
                    </Text>
                    <Text
                      className="mt-0.5"
                      style={{
                        color: colors.inkMuted,
                        fontSize: 11,
                        lineHeight: 15,
                      }}
                      numberOfLines={2}
                    >
                      {formatServerDate(e.expense_date)}
                      {e.employee_name ? ` · ${e.employee_name}` : ""}
                      {e.description ? ` · ${e.description}` : ""}
                    </Text>
                  </View>
                  <Text
                    className="ml-3"
                    style={{
                      color: colors.danger,
                      fontSize: 11,
                      lineHeight: 16,
                      fontWeight: "700",
                    }}
                  >
                    −{formatMoney(e.amount)}
                  </Text>
                </Pressable>
              ))
            )}
          </>
        ) : (
          <>
            <View className="mb-2 flex-row items-baseline justify-between">
              <Text
                style={{
                  color: colors.inkMuted,
                  fontSize: 13,
                  fontWeight: "800",
                }}
              >
                Долги клиентов
              </Text>
              <Text
                style={{ color: colors.danger, fontSize: 12, fontWeight: "800" }}
              >
                {formatMoney(debtTotal)}
              </Text>
            </View>
            {debts.length === 0 ? (
              <EmptyState title="Должников нет" />
            ) : (
              debts.map((c) => (
                <View
                  key={c.id}
                  className="mb-2 flex-row items-center px-4"
                  style={{
                    minHeight: 54,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 14,
                  }}
                >
                  <View className="min-w-0 flex-1">
                    <Text
                      style={{
                        color: colors.ink,
                        fontSize: 13,
                        lineHeight: 18,
                        fontWeight: "700",
                      }}
                      numberOfLines={1}
                    >
                      {c.name}
                    </Text>
                    <Text
                      className="mt-0.5"
                      style={{
                        color: colors.inkMuted,
                        fontSize: 11,
                        lineHeight: 15,
                      }}
                      numberOfLines={1}
                    >
                      {c.phone || "—"} · заказов: {c.orders_count} · оплачено{" "}
                      {formatMoney(c.paid_total)}
                    </Text>
                  </View>
                  <Text
                    className="ml-3"
                    style={{
                      color: colors.danger,
                      fontSize: 11,
                      lineHeight: 16,
                      fontWeight: "700",
                    }}
                  >
                    {formatMoney(c.debt_amount)}
                  </Text>
                  {c.phone ? (
                    <Pressable
                      onPress={() => void Linking.openURL(`tel:${c.phone}`)}
                      hitSlop={8}
                      className="ml-2"
                    >
                      <Phone size={16} color={colors.brand} />
                    </Pressable>
                  ) : null}
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>

      {tab === "expenses" && canManageExpenses ? (
        <View className="pt-1">
          <Button
            title="Новый расход"
            onPress={() => navigation.navigate("ExpenseForm")}
            style={{ minHeight: 46 }}
          />
        </View>
      ) : null}

      {/* Шторка поступления */}
      <Sheet
        visible={receiptDetail != null}
        title={
          receiptDetail
            ? `Поступление № ${receiptDetail.sequential_number}`
            : "Поступление"
        }
        onClose={() => setReceiptDetail(null)}
      >
        {receiptDetail ? (
          <View className="gap-2">
            <FinanceField label="Клиент">
              {receiptDetail.client_name || "—"}
            </FinanceField>
            <FinanceField label="Телефон">
              {receiptDetail.client_phone || "—"}
            </FinanceField>
            <View className="flex-row justify-between gap-3">
              <Text style={{ color: colors.inkMuted, fontSize: 12 }}>
                Заказ-наряд
              </Text>
              <Pressable
                onPress={() => {
                  const id = receiptDetail.repair_order_id;
                  setReceiptDetail(null);
                  openOrder(id);
                }}
                className="flex-1"
              >
                <Text
                  className="text-right"
                  style={{ color: colors.brand, fontSize: 12, fontWeight: "600" }}
                >
                  № {receiptDetail.repair_order_number || "—"}
                </Text>
              </Pressable>
            </View>
            <FinanceField label="Способ">
              {PAYMENT_METHOD_LABELS[receiptDetail.method] ??
                receiptDetail.method}
            </FinanceField>
            <FinanceField label="Сумма">
              {formatMoney(receiptDetail.amount)}
            </FinanceField>
            <View className="flex-row items-center justify-between gap-3 pt-1">
              <Text style={{ color: colors.inkMuted, fontSize: 12 }}>
                Дата
              </Text>
              {canCancelReceipt ? (
                <View className="flex-1">
                  <DatePickerField
                    value={receiptDateValue}
                    onChange={(value) => void saveReceiptDate(value)}
                    maximumDate={todayDate}
                  />
                </View>
              ) : (
                <Text
                  className="flex-1 text-right"
                  style={{ color: colors.ink, fontSize: 12, fontWeight: "500" }}
                >
                  {formatServerDateTime(
                    receiptDetail.paid_at ?? receiptDetail.created_at,
                  )}
                </Text>
              )}
            </View>
            {savingReceiptDate ? (
              <View className="flex-row items-center justify-end gap-2 pt-1">
                <ActivityIndicator size="small" color={colors.brand} />
                <Text style={{ color: colors.inkMuted, fontSize: 12 }}>
                  Сохранение…
                </Text>
              </View>
            ) : null}
            <View className="mt-2 gap-2">
              <Button
                title="Открыть заказ-наряд"
                onPress={() => {
                  const id = receiptDetail.repair_order_id;
                  setReceiptDetail(null);
                  openOrder(id);
                }}
              />
              {canCancelReceipt ? (
                <Button
                  title={cancelingReceipt ? "Отмена…" : "Отменить поступление"}
                  variant="danger"
                  onPress={() => setConfirmCancelReceipt(true)}
                  loading={cancelingReceipt}
                />
              ) : null}
            </View>
          </View>
        ) : null}
      </Sheet>

      {/* Шторка расхода */}
      <Sheet
        visible={expenseDetail != null}
        title="Детали расхода"
        onClose={() => setExpenseDetail(null)}
      >
        {expenseDetail ? (
          <View className="gap-2">
            <FinanceField label="Статья расхода">
              {expenseLabel(expenseDetail)}
            </FinanceField>
            <FinanceField label="Сумма">
              {formatMoney(expenseDetail.amount)}
            </FinanceField>
            <FinanceField label="Дата">
              {formatServerDate(expenseDetail.expense_date)}
            </FinanceField>
            <FinanceField label="Сотрудник">
              {expenseDetail.employee_name || "—"}
            </FinanceField>
            <FinanceField label="Ответственный">
              {expenseDetail.created_by_name || "—"}
            </FinanceField>
            {expenseDetail.description ? (
              <FinanceField label="Описание">
                {expenseDetail.description}
              </FinanceField>
            ) : null}
            {canManageExpenses ? (
              <View className="mt-2 gap-2">
                <Button
                  title="Редактировать"
                  onPress={() => {
                    setExpenseDetail(null);
                    runAfterModalClose(() =>
                      navigation.navigate("ExpenseForm", {
                        expense: expenseDetail,
                      }),
                    );
                  }}
                />
                <Button
                  title={deletingExpense ? "Удаление…" : "Удалить расход"}
                  variant="danger"
                  onPress={() => setConfirmDeleteExpense(true)}
                  loading={deletingExpense}
                />
              </View>
            ) : null}
          </View>
        ) : null}
      </Sheet>

      <ConfirmDialog
        visible={confirmCancelReceipt}
        title="Отменить поступление?"
        message={
          receiptDetail
            ? `Поступление № ${receiptDetail.sequential_number} на сумму ${formatMoney(receiptDetail.amount)} по заказ-наряду № ${receiptDetail.repair_order_number} будет удалено.`
            : ""
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={() => void cancelReceipt()}
        onCancel={() => setConfirmCancelReceipt(false)}
      />

      <ConfirmDialog
        visible={confirmDeleteExpense}
        title="Удалить расход?"
        message={
          expenseDetail
            ? `Расход «${expenseLabel(expenseDetail)}» на сумму ${formatMoney(expenseDetail.amount)} будет удалён.`
            : ""
        }
        confirmLabel="Удалить"
        destructive
        onConfirm={() => void deleteExpense()}
        onCancel={() => setConfirmDeleteExpense(false)}
      />
    </Screen>
  );
}
