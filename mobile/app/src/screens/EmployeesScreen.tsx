import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { ChevronRight, Plus } from "lucide-react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  employeeFullName,
  fetchEmployeeCards,
  type EmployeeCard,
} from "../api/employees";
import { describeError } from "../api/errors";
import { useSession } from "../auth/session";
import {
  Badge,
  EmptyState,
  Screen,
  SearchField,
  SkeletonRows,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "Employees">;

function initials(card: EmployeeCard): string {
  return [card.last_name, card.first_name]
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

function salaryLine(card: EmployeeCard): string {
  if (card.salary_type === "fixed") {
    return `Оклад ${card.salary_amount ?? 0} ₽`;
  }
  if (card.salary_type === "percent_work") {
    return `${card.work_percent ?? 0}% от стоимости работ`;
  }
  return "";
}

export function EmployeesScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const { user } = useSession();
  // Управление карточками на backend'е — только для директора организации.
  const canManage = Boolean(user?.isDirector || user?.isAdmin);
  const orgId = user?.organizationId ?? null;
  const [rows, setRows] = useState<EmployeeCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (!orgId || !canManage) {
        setLoading(false);
        return;
      }
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const r = await fetchEmployeeCards(orgId, true);
        setRows(r);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [orgId, canManage, show],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // После редактирования на экране сотрудника список обновляется при возврате.
  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load]),
  );

  const q = query.trim().toLowerCase();
  const visible = q
    ? rows.filter((e) =>
        [employeeFullName(e), e.position, e.phone, e.email]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
    : rows;

  // Карточки сотрудников на backend'е доступны только директору — не-директору
  // показываем заглушку вместо 403-ошибки (до экрана можно дойти по deep link).
  if (!canManage) {
    return (
      <Screen underHeader scroll={false} contentContainerStyle={{ paddingTop: 8 }}>
        <View className="flex-1 justify-center">
          <EmptyState
            title="Раздел для директора"
            subtitle="Управление сотрудниками и их доступами доступно только руководителю автосервиса."
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen underHeader scroll={false} contentContainerStyle={{ paddingTop: 8 }}>
      <View className="flex-row justify-end">
        {canManage ? (
          <Pressable
            onPress={() => navigation.navigate("EmployeeDetail", undefined)}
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
            accessibilityLabel="Добавить сотрудника"
          >
            <Plus size={18} color={colors.brand} />
          </Pressable>
        ) : null}
      </View>

      <View className="mt-3">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="ФИО, должность, телефон"
        />
      </View>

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
            actionTitle={q || !canManage ? undefined : "Добавить сотрудника"}
            onAction={
              q || !canManage
                ? undefined
                : () => navigation.navigate("EmployeeDetail", undefined)
            }
          />
        ) : (
          visible.map((e) => {
            const salary = salaryLine(e);
            return (
              <Pressable
                key={e.id}
                onPress={() =>
                  navigation.navigate("EmployeeDetail", { card: e })
                }
                className="flex-row items-center px-3"
                style={{
                  minHeight: 64,
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 17,
                  opacity: e.is_active ? 1 : 0.55,
                  paddingVertical: 10,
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
                    {initials(e)}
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
                    {employeeFullName(e)}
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
                  {salary ? (
                    <Text
                      style={{
                        color: colors.inkFaint,
                        fontSize: 11,
                        lineHeight: 15,
                      }}
                      numberOfLines={1}
                    >
                      {salary}
                    </Text>
                  ) : null}
                  <View className="mt-1 flex-row flex-wrap" style={{ gap: 4 }}>
                    {e.is_director ? (
                      <Badge title="Директор" variant="brand" />
                    ) : null}
                    {e.user_id ? (
                      <Badge title="Аккаунт" variant="success" />
                    ) : (
                      <Badge title="Без аккаунта" variant="neutral" />
                    )}
                    {e.is_service_executor ? (
                      <Badge title="Исполнитель" variant="neutral" />
                    ) : null}
                    {!e.is_active ? (
                      <Badge title="Неактивен" variant="danger" />
                    ) : null}
                  </View>
                </View>
                <ChevronRight size={16} color={colors.inkFaint} />
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </Screen>
  );
}
