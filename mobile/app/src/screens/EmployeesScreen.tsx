import { useCallback, useEffect, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  View,
} from "react-native";
import { ChevronRight, Plus } from "lucide-react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  createEmployee,
  fetchEmployees,
  patchEmployee,
  SALARY_TYPE_LABELS,
  type EmployeePayload,
  type SalaryType,
  type ServiceEmployee,
} from "../api/directory";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  DetailHeader,
  EmptyState,
  MoneyField,
  Screen,
  SearchField,
  Sheet,
  SkeletonRows,
  StaleDataBadge,
  TextField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "Employees">;

const SALARY_TYPES = Object.keys(SALARY_TYPE_LABELS) as SalaryType[];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

function EmployeeForm({
  initial,
  onClose,
  onSaved,
}: {
  initial: ServiceEmployee | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { colors } = useTheme();
  const { show } = useToast();
  const [name, setName] = useState(initial?.name ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [position, setPosition] = useState(initial?.position ?? "");
  const [salaryType, setSalaryType] = useState<SalaryType>(
    initial?.salary_type ?? "percent_work",
  );
  const [salaryAmount, setSalaryAmount] = useState(
    initial ? String(initial.salary_amount) : "",
  );
  const [workPercent, setWorkPercent] = useState(
    initial ? String(initial.work_percent) : "",
  );
  const [isActive, setIsActive] = useState(initial?.is_active ?? true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const num = (s: string) => Number(String(s).replace(",", ".")) || 0;

  const save = async () => {
    setError("");
    if (!name.trim()) {
      setError("Укажите имя сотрудника");
      return;
    }
    const body: EmployeePayload = {
      name: name.trim(),
      phone: phone.trim() || undefined,
      position: position.trim() || undefined,
      salary_type: salaryType,
      salary_amount: num(salaryAmount),
      work_percent: num(workPercent),
      is_active: isActive,
    };
    setBusy(true);
    try {
      if (initial) await patchEmployee(initial.id, body);
      else await createEmployee(body);
      show(initial ? "Сотрудник обновлён" : "Сотрудник добавлен", "success");
      onSaved();
      onClose();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="gap-3">
      {error ? (
        <Text style={{ color: colors.danger, fontSize: 12.5, fontWeight: "500" }}>
          {error}
        </Text>
      ) : null}
      <TextField label="Имя *" value={name} onChangeText={setName} />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <TextField
            label="Телефон"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
        </View>
        <View className="flex-1">
          <TextField
            label="Должность"
            value={position}
            onChangeText={setPosition}
          />
        </View>
      </View>
      <View>
        <Text
          className="mb-1.5"
          style={{ color: colors.inkMuted, fontSize: 12, fontWeight: "500" }}
        >
          Тип оплаты
        </Text>
        <View className="flex-row flex-wrap gap-1.5">
          {SALARY_TYPES.map((t) => (
            <Chip
              key={t}
              title={SALARY_TYPE_LABELS[t]}
              active={salaryType === t}
              onPress={() => setSalaryType(t)}
            />
          ))}
        </View>
      </View>
      <View className="flex-row gap-2">
        <MoneyField
          value={salaryAmount}
          onChangeText={setSalaryAmount}
          placeholder={
            salaryType === "percent_work"
              ? "Ставка %"
              : salaryType === "daily_rate"
                ? "Ставка за смену"
                : "Оклад"
          }
          className="flex-1 rounded-xl px-4 py-3 text-base"
          style={{ backgroundColor: colors.surfaceSubtle, color: colors.ink }}
        />
        {salaryType !== "fixed" ? (
          <MoneyField
            value={workPercent}
            onChangeText={setWorkPercent}
            placeholder="% от работ"
            className="flex-1 rounded-xl px-4 py-3 text-base"
            style={{ backgroundColor: colors.surfaceSubtle, color: colors.ink }}
          />
        ) : null}
      </View>
      <View className="flex-row items-center justify-between">
        <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "500" }}>
          Активен
        </Text>
        <Switch
          value={isActive}
          onValueChange={setIsActive}
          trackColor={{ false: colors.line, true: colors.brand }}
        />
      </View>
      <Button
        title={initial ? "Сохранить" : "Добавить"}
        onPress={() => void save()}
        loading={busy}
      />
    </View>
  );
}

export function EmployeesScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const [rows, setRows] = useState<ServiceEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState<number | null>(null);
  const [editing, setEditing] = useState<ServiceEmployee | "new" | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const r = await fetchEmployees(true);
        setRows(r.data);
        setStale(r.stale ? r.fetchedAt : null);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [show],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const q = query.trim().toLowerCase();
  const visible = q
    ? rows.filter((e) =>
        [e.name, e.position, e.phone]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
    : rows;

  return (
    <Screen scroll={false}>
      <DetailHeader
        title="Сотрудники"
        subtitle="Доступы, механики, администраторы"
        onBack={() => navigation.goBack()}
        right={
          <Pressable
            onPress={() => setEditing("new")}
            hitSlop={8}
            className="items-center justify-center"
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
            }}
            accessibilityLabel="Добавить сотрудника"
          >
            <Plus size={20} color={colors.brand} />
          </Pressable>
        }
      />

      <View className="mt-3">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Имя, должность, телефон"
        />
      </View>
      {stale ? <StaleDataBadge fetchedAt={stale} /> : null}

      <ScrollView
        className="mt-2.5 flex-1"
        contentContainerStyle={{ paddingBottom: 12, gap: 8 }}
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
          <SkeletonRows count={6} />
        ) : visible.length === 0 ? (
          <EmptyState
            title={q ? "Ничего не найдено" : "Сотрудники не добавлены"}
            subtitle={q ? undefined : "Добавьте сотрудников сервиса"}
            actionTitle={q ? undefined : "Добавить сотрудника"}
            onAction={q ? undefined : () => setEditing("new")}
          />
        ) : (
          visible.map((e) => (
            <Pressable
              key={e.id}
              onPress={() => setEditing(e)}
              className="flex-row items-center px-3"
              style={{
                minHeight: 64,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
                opacity: e.is_active ? 1 : 0.55,
              }}
            >
              <View
                className="items-center justify-center"
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: colors.brandSoft,
                }}
              >
                <Text
                  style={{
                    color: colors.brand,
                    fontSize: 12,
                    fontWeight: "800",
                  }}
                >
                  {initials(e.name)}
                </Text>
              </View>
              <View className="ml-3 min-w-0 flex-1">
                <Text
                  style={{
                    color: colors.ink,
                    fontSize: 14,
                    lineHeight: 19,
                    fontWeight: "700",
                  }}
                  numberOfLines={1}
                >
                  {e.name}
                  {!e.is_active ? " · неактивен" : ""}
                </Text>
                <Text
                  style={{
                    color: colors.inkMuted,
                    fontSize: 11.5,
                    lineHeight: 16,
                  }}
                  numberOfLines={1}
                >
                  {[e.position, e.phone].filter(Boolean).join(" · ") || "—"}
                </Text>
                <Text
                  style={{
                    color: colors.inkFaint,
                    fontSize: 11,
                    lineHeight: 15,
                  }}
                  numberOfLines={1}
                >
                  {SALARY_TYPE_LABELS[e.salary_type] ?? e.salary_type}
                  {" · "}
                  {e.salary_type === "percent_work"
                    ? `${e.work_percent}% от работ`
                    : `ставка ${e.salary_amount}`}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.inkFaint} />
            </Pressable>
          ))
        )}
      </ScrollView>

      <Sheet
        visible={editing !== null}
        title={editing === "new" ? "Новый сотрудник" : "Сотрудник"}
        onClose={() => setEditing(null)}
      >
        {editing !== null ? (
          <EmployeeForm
            initial={editing === "new" ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={() => void load(true)}
          />
        ) : null}
      </Sheet>
    </Screen>
  );
}
