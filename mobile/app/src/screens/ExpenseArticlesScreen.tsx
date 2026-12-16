import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { ChevronRight, Plus } from "lucide-react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  createExpenseArticle,
  deleteExpenseArticle,
  fetchExpenseArticles,
  patchExpenseArticle,
  type FinanceExpenseArticle,
} from "../api/finance";
import { describeError } from "../api/errors";
import { canAccessSection } from "../auth/access";
import { usePermissionCodes } from "../auth/permissions";
import { useSession } from "../auth/session";
import {
  Button,
  ConfirmDialog,
  EmptyState,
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

type Props = NativeStackScreenProps<RootStackParamList, "ExpenseArticles">;

function ArticleForm({
  initial,
  onClose,
  onSaved,
  onDelete,
}: {
  initial: FinanceExpenseArticle | null;
  onClose: () => void;
  onSaved: () => void;
  onDelete: () => void;
}) {
  const { colors } = useTheme();
  const { show } = useToast();
  const [name, setName] = useState(initial?.name ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setError("");
    const cleaned = name.trim();
    if (!cleaned) {
      setError("Укажите название статьи");
      return;
    }
    setBusy(true);
    try {
      if (initial) await patchExpenseArticle(initial.id, cleaned);
      else await createExpenseArticle(cleaned);
      show(initial ? "Статья обновлена" : "Статья добавлена", "success");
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
        <Text
          style={{ color: colors.danger, fontSize: 12.5, fontWeight: "500" }}
        >
          {error}
        </Text>
      ) : null}
      <TextField
        label="Название статьи *"
        value={name}
        onChangeText={setName}
        autoFocus={!initial}
        maxLength={120}
      />
      <Button
        title={initial ? "Сохранить" : "Добавить"}
        onPress={() => void save()}
        loading={busy}
      />
      {initial ? (
        <Button title="Удалить статью" variant="danger" onPress={onDelete} />
      ) : null}
    </View>
  );
}

export function ExpenseArticlesScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const { user } = useSession();
  const permissionCodes = usePermissionCodes();
  const canManage = canAccessSection(user, permissionCodes, "settings");
  const [rows, setRows] = useState<FinanceExpenseArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState<number | null>(null);
  const [editing, setEditing] = useState<FinanceExpenseArticle | "new" | null>(
    null,
  );
  const [deleting, setDeleting] = useState<FinanceExpenseArticle | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const r = await fetchExpenseArticles();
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

  const doDelete = async () => {
    if (!deleting) return;
    try {
      await deleteExpenseArticle(deleting.id);
      show("Статья удалена", "success");
      setDeleting(null);
      setEditing(null);
      await load(true);
    } catch (e) {
      show(describeError(e), "error");
    }
  };

  const q = query.trim().toLowerCase();
  const visible = q
    ? rows.filter((a) => a.name.toLowerCase().includes(q))
    : rows;

  return (
    <Screen underHeader scroll={false} contentContainerStyle={{ paddingTop: 8 }}>
      <View className="flex-row justify-end">
        {canManage ? (
          <Pressable
            onPress={() => setEditing("new")}
            hitSlop={8}
            className="items-center justify-center"
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
            }}
            accessibilityLabel="Добавить статью"
          >
            <Plus size={18} color={colors.brand} />
          </Pressable>
        ) : null}
      </View>

      <View className="mt-3">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Название статьи"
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
            title={q ? "Ничего не найдено" : "Статьи расходов не добавлены"}
            subtitle={
              q ? undefined : "Создайте первую статью для учёта расходов"
            }
            actionTitle={q ? undefined : "Добавить статью"}
            onAction={q ? undefined : () => setEditing("new")}
          />
        ) : (
          visible.map((a) => (
            <Pressable
              key={a.id}
              onPress={canManage ? () => setEditing(a) : undefined}
              className="flex-row items-center px-3"
              style={{
                minHeight: 56,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 16,
              }}
            >
              <Text
                className="flex-1"
                style={{
                  color: colors.ink,
                  fontSize: 14,
                  fontWeight: "700",
                }}
                numberOfLines={1}
              >
                {a.name}
              </Text>
              <ChevronRight size={16} color={colors.inkFaint} />
            </Pressable>
          ))
        )}
      </ScrollView>

      <Sheet
        visible={editing !== null}
        title={editing === "new" ? "Новая статья" : "Статья расхода"}
        onClose={() => setEditing(null)}
      >
        {editing !== null ? (
          <ArticleForm
            key={editing === "new" ? "new" : editing.id}
            initial={editing === "new" ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={() => void load(true)}
            onDelete={() =>
              editing !== "new" ? setDeleting(editing) : undefined
            }
          />
        ) : null}
      </Sheet>

      <ConfirmDialog
        visible={deleting !== null}
        title="Удалить статью?"
        message={`«${deleting?.name ?? ""}» будет удалена. Расходы по ней сохранятся без привязки к статье.`}
        confirmLabel="Удалить"
        destructive
        onConfirm={() => void doDelete()}
        onCancel={() => setDeleting(null)}
      />
    </Screen>
  );
}
