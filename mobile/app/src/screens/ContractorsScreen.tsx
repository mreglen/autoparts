import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  View,
} from "react-native";
import { ChevronRight, Plus, Wrench } from "lucide-react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  createContractor,
  fetchContractors,
  patchContractor,
  type Contractor,
  type ContractorPayload,
  type PageResponse,
} from "../api/directory";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  DetailHeader,
  EmptyState,
  IconBubble,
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

type Props = NativeStackScreenProps<RootStackParamList, "Contractors">;

const SALARY_TYPES = [
  { id: "fixed", label: "Фиксированная сумма" },
  { id: "percent_work", label: "% от работ" },
] as const;

function ContractorForm({
  initial,
  onClose,
  onSaved,
}: {
  initial: Contractor | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { colors } = useTheme();
  const { show } = useToast();
  const [name, setName] = useState(initial?.name ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [salaryType, setSalaryType] = useState<string>(
    initial?.salary_type === "percent_work" ? "percent_work" : "fixed",
  );
  const [salaryAmount, setSalaryAmount] = useState(
    initial?.salary_type === "percent_work"
      ? ""
      : String(initial?.salary_amount ?? ""),
  );
  const [workPercent, setWorkPercent] = useState(
    initial?.salary_type === "percent_work" ? String(initial.work_percent) : "",
  );
  const [isActive, setIsActive] = useState(initial?.is_active ?? true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const num = (s: string) => {
    const n = Number(String(s).replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };

  const save = async () => {
    setError("");
    if (!name.trim()) {
      setError("Укажите наименование подрядчика");
      return;
    }
    const body: ContractorPayload = {
      name: name.trim(),
      phone: phone.trim() || undefined,
      note: note.trim() || undefined,
      salary_type: salaryType,
      salary_amount: salaryType === "fixed" ? num(salaryAmount) : null,
      work_percent: salaryType === "percent_work" ? num(workPercent) : null,
      is_active: isActive,
    };
    setBusy(true);
    try {
      if (initial) await patchContractor(initial.id, body);
      else await createContractor(body);
      show(initial ? "Подрядчик обновлён" : "Подрядчик добавлен", "success");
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
      <TextField label="Наименование *" value={name} onChangeText={setName} />
      <TextField
        label="Телефон"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
      />
      <TextField
        label="Комментарий"
        value={note}
        onChangeText={setNote}
        multiline
      />
      <View>
        <Text
          className="mb-1.5"
          style={{ color: colors.inkMuted, fontSize: 12, fontWeight: "500" }}
        >
          Оплата
        </Text>
        <View className="flex-row flex-wrap gap-1.5">
          {SALARY_TYPES.map((t) => (
            <Chip
              key={t.id}
              title={t.label}
              active={salaryType === t.id}
              onPress={() => setSalaryType(t.id)}
            />
          ))}
        </View>
      </View>
      {salaryType === "fixed" ? (
        <MoneyField
          value={salaryAmount}
          onChangeText={setSalaryAmount}
          placeholder="Сумма за работу"
          className="rounded-xl px-4 py-3 text-base"
          style={{ backgroundColor: colors.surfaceSubtle, color: colors.ink }}
        />
      ) : (
        <MoneyField
          value={workPercent}
          onChangeText={setWorkPercent}
          placeholder="Процент от 0 до 100"
          className="rounded-xl px-4 py-3 text-base"
          style={{ backgroundColor: colors.surfaceSubtle, color: colors.ink }}
        />
      )}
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

export function ContractorsScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Contractor[]>([]);
  const [page, setPage] = useState<PageResponse<Contractor> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [stale, setStale] = useState<number | null>(null);
  const [editing, setEditing] = useState<Contractor | "new" | null>(null);
  const offsetRef = useRef(0);
  const hasMoreRef = useRef(false);
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const r = await fetchContractors({ q: query || undefined, limit: 50 });
        setRows(r.data.items);
        setPage(r.data);
        setStale(r.stale ? r.fetchedAt : null);
        offsetRef.current = r.data.items.length;
        hasMoreRef.current = r.data.has_more;
        setHasMore(r.data.has_more);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [query, show],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), 400);
    return () => clearTimeout(t);
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMore = async () => {
    if (loadingMore || !hasMoreRef.current) return;
    setLoadingMore(true);
    try {
      const r = await fetchContractors({
        q: query || undefined,
        limit: 50,
        offset: offsetRef.current,
      });
      setRows((prev) => [...prev, ...r.data.items]);
      offsetRef.current += r.data.items.length;
      hasMoreRef.current = r.data.has_more;
      setHasMore(r.data.has_more);
      setStale(r.stale ? r.fetchedAt : null);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Screen scroll={false}>
      <DetailHeader
        title="Подрядчики"
        subtitle="Поставщики и внешние исполнители"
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
            accessibilityLabel="Добавить подрядчика"
          >
            <Plus size={20} color={colors.brand} />
          </Pressable>
        }
      />

      <View className="mt-3">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Название"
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
        ) : rows.length === 0 ? (
          <EmptyState
            title="Подрядчики не добавлены"
            subtitle="Добавьте поставщиков и внешних исполнителей"
            actionTitle="Добавить подрядчика"
            onAction={() => setEditing("new")}
          />
        ) : (
          rows.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => setEditing(c)}
              className="flex-row items-center px-3"
              style={{
                minHeight: 64,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 17,
                opacity: c.is_active ? 1 : 0.55,
              }}
            >
              <IconBubble>
                <Wrench size={18} color={colors.brand} />
              </IconBubble>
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
                  {c.name}
                  {!c.is_active ? " · неактивен" : ""}
                </Text>
                <Text
                  style={{
                    color: colors.inkMuted,
                    fontSize: 11.5,
                    lineHeight: 16,
                  }}
                  numberOfLines={1}
                >
                  {[c.phone, c.note].filter(Boolean).join(" · ") || "—"}
                </Text>
                <Text
                  style={{
                    color: colors.inkFaint,
                    fontSize: 11,
                    lineHeight: 15,
                  }}
                  numberOfLines={1}
                >
                  {c.salary_type === "percent_work"
                    ? `${c.work_percent}% от работ`
                    : `фикс. ${c.salary_amount ?? 0}`}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.inkFaint} />
            </Pressable>
          ))
        )}
        {hasMore && !loading ? (
          <Pressable
            onPress={() => void loadMore()}
            disabled={loadingMore}
            className="items-center py-3"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 17,
            }}
          >
            {loadingMore ? (
              <ActivityIndicator color={colors.brand} />
            ) : (
              <Text
                style={{ color: colors.brand, fontSize: 13.5, fontWeight: "700" }}
              >
                Показать ещё{page ? ` (${rows.length}/${page.total})` : ""}
              </Text>
            )}
          </Pressable>
        ) : null}
      </ScrollView>

      <Sheet
        visible={editing !== null}
        title={editing === "new" ? "Новый подрядчик" : "Подрядчик"}
        onClose={() => setEditing(null)}
      >
        {editing !== null ? (
          <ContractorForm
            initial={editing === "new" ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={() => void load(true)}
          />
        ) : null}
      </Sheet>
    </Screen>
  );
}
