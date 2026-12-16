import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Switch, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  archiveEmployeeCard,
  assignCardWorkZone,
  createEmployeeAccount,
  createEmployeeCard,
  employeeFullName,
  fetchAllPermissions,
  fetchCardPermissions,
  fetchCardWorkZones,
  fetchWorkZones,
  removeCardWorkZone,
  setCardPermissions,
  updateCardWorkZone,
  updateEmployeeCard,
  type EmployeeCard,
  type EmployeeCardPayload,
  type PermissionItem,
  type SalaryType,
  type WorkZone,
} from "../api/employees";
import { describeError } from "../api/errors";
import { useSession } from "../auth/session";
import {
  Badge,
  Button,
  Chip,
  ConfirmDialog,
  DetailHeader,
  MoneyField,
  Screen,
  TextField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { groupPermissions } from "../utils/permissionGroups";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "EmployeeDetail">;

const UNASSIGNED_KEY = "none";
const NO_RIGHTS = { can_view: false, can_edit: false, can_caldav: false };
type ZoneRights = typeof NO_RIGHTS;

function toNum(v: unknown): number {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

// --- Форма карточки (создание/редактирование) ---

interface CardFormState {
  lastName: string;
  firstName: string;
  patronymic: string;
  phone: string;
  email: string;
  position: string;
  comment: string;
  isServiceExecutor: boolean;
  salaryType: SalaryType;
  salaryValue: string;
}

function formFromCard(card: EmployeeCard | null): CardFormState {
  return {
    lastName: card?.last_name ?? "",
    firstName: card?.first_name ?? "",
    patronymic: card?.patronymic ?? "",
    phone: card?.phone ?? "",
    email: card?.email ?? "",
    position: card?.position ?? "",
    comment: card?.comment ?? "",
    isServiceExecutor: card?.is_service_executor ?? true,
    salaryType: card?.salary_type === "fixed" ? "fixed" : "percent_work",
    salaryValue: card
      ? String(
          card.salary_type === "fixed"
            ? toNum(card.salary_amount)
            : toNum(card.work_percent),
        )
      : "",
  };
}

// Настройки сотрудника полным экраном — как на сайте, вместо всплывающей шторки.
export function EmployeeDetailScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const { user } = useSession();
  const canManage = Boolean(user?.isDirector || user?.isAdmin);
  const orgId = user?.organizationId ?? null;

  const [card, setCard] = useState<EmployeeCard | null>(
    route.params?.card ?? null,
  );
  const [editing, setEditing] = useState(!route.params?.card);
  const [form, setForm] = useState<CardFormState>(() =>
    formFromCard(route.params?.card ?? null),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // --- Права доступа ---
  const [catalog, setCatalog] = useState<PermissionItem[]>([]);
  const [grantedIds, setGrantedIds] = useState<Set<number>>(new Set());
  const [permBusy, setPermBusy] = useState(false);
  const [permLoaded, setPermLoaded] = useState(false);

  // --- Рабочие зоны ---
  const [zones, setZones] = useState<WorkZone[]>([]);
  const [zoneStates, setZoneStates] = useState<Record<string, ZoneRights>>({});
  const [zoneAssignments, setZoneAssignments] = useState<
    Record<string, { id: number } & ZoneRights>
  >({});
  const [zonesBusy, setZonesBusy] = useState(false);
  const [zonesLoaded, setZonesLoaded] = useState(false);

  // --- Диалоги ---
  const [confirm, setConfirm] = useState<null | {
    title: string;
    message?: string;
    destructive?: boolean;
    confirmLabel?: string;
    action: () => Promise<void>;
  }>(null);
  const [accountBusy, setAccountBusy] = useState(false);

  const setField = <K extends keyof CardFormState>(
    key: K,
    value: CardFormState[K],
  ) => setForm((prev) => ({ ...prev, [key]: value }));

  // --- Загрузка прав и зон для существующей карточки ---
  const loadAccess = useCallback(
    async (c: EmployeeCard) => {
      if (!orgId || !canManage) return;
      try {
        const [perms, granted, zoneList, assigned] = await Promise.all([
          fetchAllPermissions(),
          fetchCardPermissions(orgId, c.id),
          fetchWorkZones().catch(() => [] as WorkZone[]),
          fetchCardWorkZones(orgId, c.id).catch(() => []),
        ]);
        setCatalog(perms);
        setGrantedIds(new Set(granted));
        setPermLoaded(true);

        setZones(zoneList);
        const assignedMap: Record<string, { id: number } & ZoneRights> = {};
        (assigned || []).forEach((a) => {
          assignedMap[a.work_zone_id == null ? UNASSIGNED_KEY : String(a.work_zone_id)] =
            {
              id: a.id,
              can_view: Boolean(a.can_view),
              can_edit: Boolean(a.can_edit),
              can_caldav: Boolean(a.can_caldav),
            };
        });
        setZoneAssignments(assignedMap);
        const nextStates: Record<string, ZoneRights> = {};
        [{ id: UNASSIGNED_KEY }, ...zoneList.map((z) => ({ id: String(z.id) }))].forEach(
          (row) => {
            const a = assignedMap[row.id];
            nextStates[row.id] = a
              ? {
                  can_view: a.can_view,
                  can_edit: a.can_edit,
                  can_caldav: a.can_caldav,
                }
              : { ...NO_RIGHTS };
          },
        );
        setZoneStates(nextStates);
        setZonesLoaded(true);
      } catch (e) {
        show(describeError(e), "error");
      }
    },
    [orgId, canManage, show],
  );

  useEffect(() => {
    if (!card) return;
    const t = setTimeout(() => void loadAccess(card), 0);
    return () => clearTimeout(t);
  }, [card?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const permGroups = useMemo(() => groupPermissions(catalog), [catalog]);

  // --- Сохранение формы ---
  const saveForm = async () => {
    setError("");
    if (!orgId) return;
    if (!form.lastName.trim() || !form.firstName.trim()) {
      setError("Укажите фамилию и имя сотрудника");
      return;
    }
    const value = toNum(form.salaryValue);
    const body: EmployeeCardPayload = {
      last_name: form.lastName.trim(),
      first_name: form.firstName.trim(),
      patronymic: form.patronymic.trim() || undefined,
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || undefined,
      position: form.position.trim() || undefined,
      comment: form.comment.trim() || undefined,
      is_service_executor: form.isServiceExecutor,
      salary_type: form.salaryType,
      salary_amount: form.salaryType === "fixed" ? value : 0,
      work_percent: form.salaryType === "percent_work" ? value : 0,
    };
    setBusy(true);
    try {
      if (card) {
        const updated = await updateEmployeeCard(orgId, card.id, body);
        setCard(updated);
        show("Сотрудник обновлён", "success");
        setEditing(false);
      } else {
        const created = await createEmployeeCard(orgId, body);
        setCard(created);
        show("Сотрудник добавлен", "success");
        setEditing(false);
        navigation.setParams({ card: created });
      }
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  // --- Создание аккаунта ---
  const handleCreateAccount = () => {
    if (!card || !orgId) return;
    if (!card.email) {
      show("Сначала укажите email в данных сотрудника", "error");
      return;
    }
    setConfirm({
      title: "Создать аккаунт?",
      message: `На ${card.email} будет отправлен пароль для входа в приложение.`,
      confirmLabel: "Создать",
      action: async () => {
        setAccountBusy(true);
        try {
          const res = await createEmployeeAccount(orgId, card.id);
          show(res.message || "Аккаунт создан", "success");
          setCard({ ...card, user_id: res.user_id, account_status: "linked" });
        } catch (e) {
          show(describeError(e), "error");
        } finally {
          setAccountBusy(false);
        }
      },
    });
  };

  // --- Права ---
  const togglePermission = (id: number) => {
    setGrantedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const savePermissions = async () => {
    if (!card || !orgId) return;
    setPermBusy(true);
    try {
      await setCardPermissions(orgId, card.id, Array.from(grantedIds));
      show(
        card.user_id
          ? "Права сохранены. Сотруднику потребуется войти заново"
          : "Права сохранены и применятся при создании аккаунта",
        "success",
      );
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setPermBusy(false);
    }
  };

  // --- Зоны ---
  const setZoneRight = (
    zoneKey: string,
    right: keyof ZoneRights,
    value: boolean,
  ) => {
    setZoneStates((prev) => {
      const zone = prev[zoneKey] || { ...NO_RIGHTS };
      const next = { ...zone, [right]: value };
      if (right === "can_view" && !value) {
        next.can_edit = false;
        next.can_caldav = false;
      }
      if ((right === "can_edit" || right === "can_caldav") && value) {
        next.can_view = true;
      }
      return { ...prev, [zoneKey]: next };
    });
  };

  const saveZones = async () => {
    if (!card || !orgId) return;
    setZonesBusy(true);
    try {
      const rows = [
        { key: UNASSIGNED_KEY, zoneId: null as number | null },
        ...zones.map((z) => ({ key: String(z.id), zoneId: z.id })),
      ];
      for (const row of rows) {
        const state = zoneStates[row.key] || { ...NO_RIGHTS };
        const anyRight = state.can_view || state.can_edit || state.can_caldav;
        const assignment = zoneAssignments[row.key];
        if (anyRight && !assignment) {
          await assignCardWorkZone(orgId, card.id, {
            work_zone_id: row.zoneId,
            ...state,
          });
        } else if (anyRight && assignment) {
          const changed =
            assignment.can_view !== state.can_view ||
            assignment.can_edit !== state.can_edit ||
            assignment.can_caldav !== state.can_caldav;
          if (changed) {
            await updateCardWorkZone(orgId, card.id, assignment.id, state);
          }
        } else if (!anyRight && assignment) {
          await removeCardWorkZone(orgId, card.id, assignment.id);
        }
      }
      show("Рабочие зоны сохранены", "success");
      await loadAccess(card);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setZonesBusy(false);
    }
  };

  // --- Архивация ---
  const toggleActive = () => {
    if (!card || !orgId) return;
    if (card.is_active) {
      setConfirm({
        title: "Архивировать сотрудника?",
        message:
          "Сотрудник будет скрыт из активных списков и перестанет быть исполнителем. Данные сохранятся.",
        destructive: true,
        confirmLabel: "Архивировать",
        action: async () => {
          try {
            await archiveEmployeeCard(orgId, card.id);
            setCard({ ...card, is_active: false });
            show("Сотрудник архивирован", "success");
          } catch (e) {
            show(describeError(e), "error");
          }
        },
      });
    } else {
      setConfirm({
        title: "Восстановить сотрудника?",
        confirmLabel: "Восстановить",
        action: async () => {
          try {
            const updated = await updateEmployeeCard(orgId, card.id, {
              is_active: true,
            });
            setCard(updated);
            show("Сотрудник восстановлен", "success");
          } catch (e) {
            show(describeError(e), "error");
          }
        },
      });
    }
  };

  const fullName = card ? employeeFullName(card) : "";
  const salaryHint =
    form.salaryType === "fixed"
      ? "Фиксированный оклад за месяц, ₽"
      : "Процент от стоимости выполненных работ, %";

  const renderForm = () => (
    <View className="gap-3">
      {error ? (
        <Text
          style={{ color: colors.danger, fontSize: 12.5, fontWeight: "500" }}
        >
          {error}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <TextField
            label="Фамилия *"
            value={form.lastName}
            onChangeText={(v) => setField("lastName", v)}
          />
        </View>
        <View className="flex-1">
          <TextField
            label="Имя *"
            value={form.firstName}
            onChangeText={(v) => setField("firstName", v)}
          />
        </View>
      </View>
      <TextField
        label="Отчество"
        value={form.patronymic}
        onChangeText={(v) => setField("patronymic", v)}
      />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <TextField
            label="Телефон"
            value={form.phone}
            onChangeText={(v) => setField("phone", v)}
            keyboardType="phone-pad"
          />
        </View>
        <View className="flex-1">
          <TextField
            label="Должность"
            value={form.position}
            onChangeText={(v) => setField("position", v)}
          />
        </View>
      </View>
      <TextField
        label="Email (для создания аккаунта)"
        value={form.email}
        onChangeText={(v) => setField("email", v)}
        keyboardType="email-address"
        autoCapitalize="none"
      />
      <TextField
        label="Комментарий"
        value={form.comment}
        onChangeText={(v) => setField("comment", v)}
      />
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "500" }}>
            Исполнитель работ
          </Text>
          <Text style={{ color: colors.inkFaint, fontSize: 11.5, lineHeight: 15 }}>
            Можно назначать в заказ-наряды
          </Text>
        </View>
        <Switch
          value={form.isServiceExecutor}
          onValueChange={(v) => setField("isServiceExecutor", v)}
          trackColor={{ false: colors.line, true: colors.brand }}
        />
      </View>
      <View>
        <Text
          className="mb-1.5"
          style={{ color: colors.inkMuted, fontSize: 12, fontWeight: "500" }}
        >
          Тип оплаты
        </Text>
        <View className="flex-row flex-wrap gap-1.5">
          <Chip
            title="% от работ"
            active={form.salaryType === "percent_work"}
            onPress={() => setField("salaryType", "percent_work")}
          />
          <Chip
            title="Фиксированный оклад"
            active={form.salaryType === "fixed"}
            onPress={() => setField("salaryType", "fixed")}
          />
        </View>
      </View>
      <View>
        <MoneyField
          value={form.salaryValue}
          onChangeText={(v) => setField("salaryValue", v)}
          placeholder={
            form.salaryType === "fixed" ? "Например 30000" : "Например 50"
          }
          className="rounded-xl px-4 py-3 text-base"
          style={{ backgroundColor: colors.surfaceSubtle, color: colors.ink }}
        />
        <Text
          className="mt-1"
          style={{ color: colors.inkFaint, fontSize: 11.5, lineHeight: 15 }}
        >
          {salaryHint}
        </Text>
      </View>
    </View>
  );

  const renderZoneRow = (key: string, name: string) => {
    const state = zoneStates[key] || NO_RIGHTS;
    const rightDefs: { key: keyof ZoneRights; label: string }[] = [
      { key: "can_view", label: "Просмотр" },
      { key: "can_edit", label: "Изменение" },
      { key: "can_caldav", label: "CalDAV" },
    ];
    return (
      <View
        key={key}
        className="px-3 py-2.5"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 14,
        }}
      >
        <Text style={{ color: colors.ink, fontSize: 13.5, fontWeight: "600" }}>
          {name}
        </Text>
        <View className="mt-1.5 flex-row flex-wrap" style={{ gap: 12 }}>
          {rightDefs.map((r) => (
            <Pressable
              key={r.key}
              onPress={() => setZoneRight(key, r.key, !state[r.key])}
              className="flex-row items-center"
              hitSlop={6}
            >
              <View
                className="items-center justify-center"
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 5,
                  borderWidth: 1.5,
                  borderColor: state[r.key] ? colors.brand : colors.line,
                  backgroundColor: state[r.key] ? colors.brand : "transparent",
                }}
              >
                {state[r.key] ? (
                  <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800" }}>
                    ✓
                  </Text>
                ) : null}
              </View>
              <Text
                className="ml-1.5"
                style={{ color: colors.inkMuted, fontSize: 12 }}
              >
                {r.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  };

  const isNew = !card;

  return (
    <Screen underHeader scroll={false}>
      <DetailHeader
        title={isNew ? "Новый сотрудник" : fullName}
        subtitle={
          isNew
            ? "Заполните данные сотрудника"
            : [card?.position, card?.phone].filter(Boolean).join(" · ") ||
              undefined
        }
      />

      <ScrollView
        className="mt-3 flex-1"
        contentContainerStyle={{ paddingBottom: 16, gap: 14 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {card && !editing ? (
          <View className="flex-row flex-wrap" style={{ gap: 4 }}>
            {card.is_director ? (
              <Badge title="Директор" variant="brand" />
            ) : null}
            {card.user_id ? (
              <Badge title="Аккаунт создан" variant="success" />
            ) : (
              <Badge title="Без аккаунта" variant="neutral" />
            )}
            {card.is_service_executor ? (
              <Badge title="Исполнитель" variant="neutral" />
            ) : null}
            {!card.is_active ? (
              <Badge title="В архиве" variant="danger" />
            ) : null}
          </View>
        ) : null}

        {/* --- Данные сотрудника --- */}
        {editing ? (
          renderForm()
        ) : card ? (
          <View
            className="px-3 py-3"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 14,
              gap: 6,
            }}
          >
            {(
              [
                ["Email", card.email],
                ["Телефон", card.phone],
                ["Должность", card.position],
                [
                  "Оплата",
                  card.salary_type === "fixed"
                    ? `Оклад ${toNum(card.salary_amount)} ₽/мес`
                    : `${toNum(card.work_percent)}% от стоимости работ`,
                ],
                ["Комментарий", card.comment],
              ] as [string, string | null | undefined][]
            )
              .filter(([, v]) => v)
              .map(([label, value]) => (
                <View key={label} className="flex-row">
                  <Text
                    style={{ color: colors.inkFaint, fontSize: 12.5, width: 96 }}
                  >
                    {label}
                  </Text>
                  <Text
                    className="flex-1"
                    style={{ color: colors.ink, fontSize: 12.5, fontWeight: "500" }}
                  >
                    {value}
                  </Text>
                </View>
              ))}
          </View>
        ) : null}

        {card && !editing && canManage ? (
          <Button
            title="Изменить данные"
            variant="secondary"
            onPress={() => {
              setForm(formFromCard(card));
              setEditing(true);
            }}
          />
        ) : null}

        {!isNew && editing ? (
          <Button
            title="Отмена"
            variant="ghost"
            onPress={() => {
              setForm(formFromCard(card));
              setEditing(false);
              setError("");
            }}
          />
        ) : null}

        {/* --- Блоки управления (только существующая карточка + права директора) --- */}
        {card && !editing && canManage ? (
          <>
            {/* Доступ в приложение */}
            <View
              className="px-3 py-3"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 14,
                gap: 8,
              }}
            >
              <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}>
                Доступ в приложение
              </Text>
              {card.user_id ? (
                <Text style={{ color: colors.inkMuted, fontSize: 12.5, lineHeight: 17 }}>
                  Аккаунт создан{card.email ? ` (${card.email})` : ""}. Сотрудник
                  входит в приложение по email и паролю.
                </Text>
              ) : (
                <>
                  <Text style={{ color: colors.inkMuted, fontSize: 12.5, lineHeight: 17 }}>
                    {card.email
                      ? `Пароль для входа будет отправлен на ${card.email}`
                      : "Чтобы создать аккаунт, сначала укажите email в данных сотрудника"}
                  </Text>
                  <Button
                    title="Создать аккаунт"
                    variant="secondary"
                    loading={accountBusy}
                    disabled={!card.email}
                    onPress={handleCreateAccount}
                  />
                </>
              )}

            </View>

            {/* Права доступа */}
            {permLoaded && !card.is_director ? (
              <View
                className="px-3 py-3"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 14,
                  gap: 10,
                }}
              >
                <View>
                  <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}>
                    Права доступа
                  </Text>
                  <Text style={{ color: colors.inkFaint, fontSize: 11.5, lineHeight: 15 }}>
                    {card.user_id
                      ? "После сохранения сотруднику потребуется войти заново"
                      : "Применятся при создании аккаунта"}
                  </Text>
                </View>
                {permGroups.map((group) => (
                  <View key={group.id}>
                    <Text
                      style={{
                        color: colors.inkMuted,
                        fontSize: 12,
                        fontWeight: "700",
                        textTransform: "uppercase",
                        letterSpacing: 0.4,
                      }}
                    >
                      {group.title}
                    </Text>
                    <Text
                      style={{ color: colors.inkFaint, fontSize: 11, lineHeight: 14 }}
                    >
                      {group.description}
                    </Text>
                    <View className="mt-1" style={{ gap: 4 }}>
                      {group.permissions.map((p) => (
                        <View
                          key={p.id}
                          className="flex-row items-center justify-between py-1"
                        >
                          <Text
                            className="flex-1 pr-2"
                            style={{ color: colors.ink, fontSize: 13 }}
                          >
                            {p.name}
                          </Text>
                          <Switch
                            value={grantedIds.has(p.id)}
                            onValueChange={() => togglePermission(p.id)}
                            trackColor={{ false: colors.line, true: colors.brand }}
                          />
                        </View>
                      ))}
                    </View>
                  </View>
                ))}
                <Button
                  title="Сохранить права"
                  onPress={() => void savePermissions()}
                  loading={permBusy}
                />
              </View>
            ) : null}

            {/* Рабочие зоны */}
            {zonesLoaded ? (
              <View
                className="px-3 py-3"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 14,
                  gap: 8,
                }}
              >
                <View>
                  <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}>
                    Рабочие зоны планировщика
                  </Text>
                  <Text style={{ color: colors.inkFaint, fontSize: 11.5, lineHeight: 15 }}>
                    Какие зоны сотрудник видит и может редактировать
                  </Text>
                </View>
                {renderZoneRow(UNASSIGNED_KEY, "Без рабочей зоны")}
                {zones.map((z) => renderZoneRow(String(z.id), z.name))}
                <Button
                  title="Сохранить зоны"
                  variant="secondary"
                  onPress={() => void saveZones()}
                  loading={zonesBusy}
                />
              </View>
            ) : null}

            {/* Активность */}
            <Button
              title={card.is_active ? "Архивировать сотрудника" : "Восстановить сотрудника"}
              variant={card.is_active ? "danger" : "secondary"}
              onPress={toggleActive}
            />
          </>
        ) : null}
      </ScrollView>

      {editing ? (
        <View className="pb-2 pt-2">
          <Button
            title={isNew ? "Добавить сотрудника" : "Сохранить"}
            onPress={() => void saveForm()}
            loading={busy}
          />
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirm !== null}
        title={confirm?.title ?? ""}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        destructive={confirm?.destructive}
        onConfirm={() => {
          const action = confirm?.action;
          setConfirm(null);
          if (action) void action();
        }}
        onCancel={() => setConfirm(null)}
      />
    </Screen>
  );
}
