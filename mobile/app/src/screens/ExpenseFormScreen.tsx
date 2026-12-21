import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  createFinanceExpense,
  fetchEmployeePayrollInfo,
  fetchExpenseArticles,
  patchFinanceExpense,
  type FinanceExpenseArticle,
  type EmployeePayrollInfo,
} from "../api/finance";
import { fetchEmployees, type ServiceEmployee } from "../api/directory";
import { describeError } from "../api/errors";
import { useTheme } from "../theme/useTheme";
import { formatMoney, toIsoDate } from "../utils/format";
import {
  DatePickerField,
  MoneyField,
  Screen,
  Sheet,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import {
  canonicalExpenseArticleName,
  mergeExpenseArticles,
  SALARY_ARTICLE_NAMES,
} from "../components/finance/expenseArticles";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "ExpenseForm">;

function FieldLabel({ children }: { children: string }) {
  const { colors } = useTheme();
  return (
    <Text
      className="mb-1.5 text-xs font-medium"
      style={{ color: colors.inkMuted }}
    >
      {children}
    </Text>
  );
}

function parseAmount(value: string): number {
  const n = Number(value.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

// «зарплата» (легаси) и «заработная плата» — обе ведут в salary-расход.
const SALARY_KEYS = new Set(SALARY_ARTICLE_NAMES);

export function ExpenseFormScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const initial = route.params?.expense ?? null;
  const isEdit = initial != null;

  const [articleId, setArticleId] = useState<number | null>(
    initial?.article_id ?? null,
  );
  const [articleName, setArticleName] = useState(initial?.article_name ?? "");
  const [articleSearch, setArticleSearch] = useState("");
  const [articleSheetOpen, setArticleSheetOpen] = useState(false);
  const [amount, setAmount] = useState(() =>
    initial?.amount != null ? String(initial.amount) : "",
  );
  const [expenseDate, setExpenseDate] = useState(
    () => initial?.expense_date ?? toIsoDate(new Date()),
  );
  const [description, setDescription] = useState(initial?.description ?? "");
  const [employeeId, setEmployeeId] = useState<number | null>(
    initial?.employee_id ?? null,
  );
  const [employeeSheetOpen, setEmployeeSheetOpen] = useState(false);

  const [employees, setEmployees] = useState<ServiceEmployee[]>([]);
  const [employeesLoading, setEmployeesLoading] = useState(true);
  const [articles, setArticles] = useState<FinanceExpenseArticle[]>([]);

  const payrollKey = `${employeeId ?? "-"}|${expenseDate}`;
  const [payroll, setPayroll] = useState<{
    key: string;
    data: EmployeePayrollInfo | null;
  } | null>(null);
  const [payrollLoadingKey, setPayrollLoadingKey] = useState<string | null>(
    null,
  );
  const [saving, setSaving] = useState(false);

  const resolvedArticleName = (
    articleId != null
      ? (articles.find((a) => a.id === articleId)?.name ?? articleName)
      : articleName
  ).trim();
  const isSalaryArticle = SALARY_KEYS.has(resolvedArticleName.toLowerCase());
  const isSalary = isEdit ? initial.type === "salary" : isSalaryArticle;
  const showEmployee = isSalary;
  const payrollLoading = payrollLoadingKey === payrollKey;
  const payrollInfo = payroll?.key === payrollKey ? payroll.data : null;

  useEffect(() => {
    let alive = true;
    fetchEmployees(false)
      .then((r) => {
        if (alive) setEmployees(r.data);
      })
      .catch(() => {
        if (alive) setEmployees([]);
      })
      .finally(() => {
        if (alive) setEmployeesLoading(false);
      });
    fetchExpenseArticles()
      .then((r) => {
        if (alive) setArticles(r.data);
      })
      .catch(() => {
        if (alive) setArticles([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!showEmployee || employeeId == null || !expenseDate) return;
    const key = payrollKey;
    let alive = true;
    const timer = setTimeout(() => {
      if (!alive) return;
      setPayrollLoadingKey(key);
      const [year, month] = expenseDate.split("-").map(Number);
      fetchEmployeePayrollInfo(employeeId, year, month)
        .then((r) => {
          if (alive) setPayroll({ key, data: r.data });
        })
        .catch(() => {
          if (alive) setPayroll({ key, data: null });
        })
        .finally(() => {
          if (alive) setPayrollLoadingKey(null);
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [showEmployee, employeeId, expenseDate, payrollKey]);

  const amountNumber = useMemo(() => parseAmount(amount), [amount]);
  const amountValid = amountNumber > 0;
  const mergedArticles = useMemo(() => mergeExpenseArticles(articles), [articles]);
  // «зарплата» в поиске → «заработная плата»: pinned-статья находится,
  // дубль-статья через «Использовать» не создаётся.
  const normalizedSearch = canonicalExpenseArticleName(
    articleSearch,
  ).toLowerCase();
  const filteredArticles = useMemo(
    () =>
      mergedArticles.filter((a) =>
        a.name.toLowerCase().includes(normalizedSearch),
      ),
    [mergedArticles, normalizedSearch],
  );
  const exactArticleMatch = mergedArticles.some(
    (a) => a.name.toLowerCase() === normalizedSearch,
  );
  const selectedEmployee = employees.find((e) => e.id === employeeId) ?? null;

  const canSubmit =
    amountValid &&
    Boolean(expenseDate) &&
    (isEdit || resolvedArticleName.length > 0) &&
    (!isSalary || employeeId != null);

  const handleSubmit = async () => {
    if (!canSubmit || saving) return;
    setSaving(true);
    try {
      const base = {
        article_id: articleId,
        article_name: articleId ? null : resolvedArticleName || null,
        amount: amountNumber,
        expense_date: expenseDate,
        description: description.trim() || null,
      };
      if (isEdit && initial) {
        await patchFinanceExpense(initial.id, {
          ...base,
          type: initial.type,
          employee_id: isSalary ? employeeId : null,
        });
      } else {
        await createFinanceExpense({
          ...base,
          type: isSalaryArticle ? "salary" : "other",
          employee_id: isSalaryArticle ? employeeId : null,
        });
      }
      show(isEdit ? "Расход обновлён" : "Расход добавлен", "success");
      navigation.goBack();
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setSaving(false);
    }
  };

  const today = useMemo(() => new Date(), []);

  return (
    <Screen underHeader>
      <View className="gap-3">
        <View>
          <FieldLabel>Статья расхода</FieldLabel>
          <Pressable
            onPress={() => {
              setArticleSearch("");
              setArticleSheetOpen(true);
            }}
            disabled={saving}
            className="flex-row items-center justify-between rounded-xl px-4"
            style={{
              backgroundColor: colors.surfaceSubtle,
              minHeight: 48,
              borderWidth: 1,
              borderColor: colors.line,
            }}
          >
            <Text
              className="flex-1 text-base"
              style={{ color: resolvedArticleName ? colors.ink : colors.inkFaint }}
              numberOfLines={1}
            >
              {canonicalExpenseArticleName(resolvedArticleName) ||
                "Выберите статью"}
            </Text>
            <ChevronDown size={18} color={colors.inkMuted} />
          </Pressable>
        </View>

        <View className="flex-row gap-2">
          <View className="flex-1">
            <FieldLabel>Сумма, ₽</FieldLabel>
            <MoneyField
              value={amount}
              onChangeText={setAmount}
              editable={!saving}
            />
          </View>
          <View className="flex-1">
            <DatePickerField
              label="Дата"
              value={expenseDate}
              onChange={setExpenseDate}
              maximumDate={today}
              calendarInline
            />
          </View>
        </View>

        {showEmployee ? (
          <View>
            <FieldLabel>Сотрудник</FieldLabel>
            <Pressable
              onPress={() => setEmployeeSheetOpen(true)}
              disabled={saving || employeesLoading}
              className="flex-row items-center justify-between rounded-xl px-4"
              style={{
                backgroundColor: colors.surfaceSubtle,
                minHeight: 48,
                borderWidth: 1,
                borderColor: colors.line,
              }}
            >
              <Text
                className="text-base"
                style={{
                  color: selectedEmployee ? colors.ink : colors.inkFaint,
                }}
              >
                {employeesLoading
                  ? "Загрузка сотрудников…"
                  : (selectedEmployee?.name ?? "Выберите сотрудника")}
              </Text>
              <ChevronDown size={18} color={colors.inkMuted} />
            </Pressable>
          </View>
        ) : null}

        {showEmployee && employeeId != null ? (
          <View
            className="rounded-xl p-3"
            style={{ backgroundColor: colors.surfaceSubtle }}
          >
            {payrollLoading ? (
              <Text className="text-sm" style={{ color: colors.inkMuted }}>
                Загрузка зарплаты…
              </Text>
            ) : payrollInfo ? (
              <View className="gap-1">
                <PayrollRow
                  label="Начислено"
                  value={payrollInfo.total_accrued}
                />
                <PayrollRow label="Выдано" value={payrollInfo.total_paid} />
                <PayrollRow
                  label="Осталось"
                  value={payrollInfo.remaining}
                  tone={
                    Number(payrollInfo.remaining) >= 0
                      ? colors.success
                      : colors.danger
                  }
                />
              </View>
            ) : null}
          </View>
        ) : null}

        <View>
          <FieldLabel>Описание (необязательно)</FieldLabel>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="Необязательно"
            placeholderTextColor={colors.inkFaint}
            editable={!saving}
            multiline
            className="rounded-xl px-4 py-3 text-base"
            style={{
              backgroundColor: colors.surfaceSubtle,
              color: colors.ink,
              minHeight: 72,
              textAlignVertical: "top",
            }}
          />
        </View>

        <View className="mt-1 flex-row gap-2">
          <Pressable
            onPress={() => navigation.goBack()}
            disabled={saving}
            className="flex-1 items-center rounded-xl py-3"
            style={{ backgroundColor: colors.surfaceSubtle }}
          >
            <Text
              className="text-sm font-medium"
              style={{ color: colors.inkSoft }}
            >
              Отмена
            </Text>
          </Pressable>
          <Pressable
            onPress={() => void handleSubmit()}
            disabled={!canSubmit || saving}
            className="flex-1 items-center rounded-xl py-3"
            style={{
              backgroundColor: colors.brand,
              opacity: canSubmit && !saving ? 1 : 0.6,
            }}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text className="text-sm font-semibold text-white">
                {isEdit ? "Сохранить" : "Создать"}
              </Text>
            )}
          </Pressable>
        </View>
      </View>

      {/* Шторка выбора статьи */}
      <Sheet
        visible={articleSheetOpen}
        title="Статья расхода"
        onClose={() => setArticleSheetOpen(false)}
      >
        <TextInput
          value={articleSearch}
          onChangeText={setArticleSearch}
          placeholder="Поиск или новая статья"
          placeholderTextColor={colors.inkFaint}
          className="mb-2 rounded-xl px-4 py-3 text-base"
          style={{
            backgroundColor: colors.surfaceSubtle,
            color: colors.ink,
          }}
        />
        <ScrollView className="max-h-96" keyboardShouldPersistTaps="handled">
          <Pressable
            onPress={() => {
              setArticleId(null);
              setArticleName("");
              setArticleSheetOpen(false);
            }}
            className="mb-2 rounded-xl p-3"
            style={{ backgroundColor: colors.surfaceSubtle }}
          >
            <Text className="text-sm" style={{ color: colors.inkMuted }}>
              Не указана
            </Text>
          </Pressable>
          {articleSearch.trim() && !exactArticleMatch ? (
            <Pressable
              onPress={() => {
                setArticleId(null);
                setArticleName(
                  canonicalExpenseArticleName(articleSearch.trim()),
                );
                setArticleSheetOpen(false);
              }}
              className="mb-2 rounded-xl p-3"
              style={{ backgroundColor: colors.brandSoft }}
            >
              <Text
                className="text-sm font-medium"
                style={{ color: colors.brand }}
              >
                Использовать «{canonicalExpenseArticleName(articleSearch)}»
              </Text>
            </Pressable>
          ) : null}
          {filteredArticles.map((a) => (
            <Pressable
              key={a.id ?? a.name}
              onPress={() => {
                setArticleId(a.id);
                setArticleName(a.name);
                setArticleSheetOpen(false);
              }}
              className="mb-2 rounded-xl p-3"
              style={{ backgroundColor: colors.surfaceSubtle }}
            >
              <Text className="text-sm" style={{ color: colors.ink }}>
                {a.name}
              </Text>
            </Pressable>
          ))}
          {filteredArticles.length === 0 && !articleSearch.trim() ? (
            <Text className="py-3 text-sm" style={{ color: colors.inkMuted }}>
              Статей пока нет — введите название
            </Text>
          ) : null}
        </ScrollView>
      </Sheet>

      {/* Шторка выбора сотрудника */}
      <Sheet
        visible={employeeSheetOpen}
        title="Сотрудник"
        onClose={() => setEmployeeSheetOpen(false)}
      >
        <ScrollView className="max-h-96">
          {!isSalary ? (
            <Pressable
              onPress={() => {
                setEmployeeId(null);
                setEmployeeSheetOpen(false);
              }}
              className="mb-2 rounded-xl p-3"
              style={{ backgroundColor: colors.surfaceSubtle }}
            >
              <Text className="text-sm" style={{ color: colors.inkMuted }}>
                Не указан
              </Text>
            </Pressable>
          ) : null}
          {employees.map((e) => (
            <Pressable
              key={e.id}
              onPress={() => {
                setEmployeeId(e.id);
                setEmployeeSheetOpen(false);
              }}
              className="mb-2 rounded-xl p-3"
              style={{ backgroundColor: colors.surfaceSubtle }}
            >
              <Text className="text-sm" style={{ color: colors.ink }}>
                {e.name}
              </Text>
            </Pressable>
          ))}
          {employees.length === 0 && !employeesLoading ? (
            <Text className="py-3 text-sm" style={{ color: colors.inkMuted }}>
              Сотрудники не найдены
            </Text>
          ) : null}
        </ScrollView>
      </Sheet>
    </Screen>
  );
}

function PayrollRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string;
  tone?: string;
}) {
  const { colors } = useTheme();
  return (
    <View className="flex-row justify-between">
      <Text className="text-sm" style={{ color: colors.inkMuted }}>
        {label}:
      </Text>
      <Text
        className="text-sm font-medium"
        style={{ color: tone ?? colors.ink }}
      >
        {formatMoney(value)}
      </Text>
    </View>
  );
}
