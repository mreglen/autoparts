import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  View,
} from "react-native";
import {
  Car,
  ChevronRight,
  ClipboardList,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  createClientParty,
  deleteClientParty,
  fetchClientParties,
  PERSON_TYPE_LABELS,
  updateClient,
  updateClientParty,
  type ClientParty,
  type ClientPartyPayload,
  type ClientPersonType,
} from "../api/directory";
import { fetchOrders, type OrderListItem } from "../api/orders";
import {
  createVehicle,
  fetchClientVehicles,
  updateVehicleStaff,
  type FormVehicle,
} from "../api/orderForm";
import { describeError } from "../api/errors";
import {
  Badge,
  Button,
  Chip,
  ConfirmDialog,
  DetailHeader,
  Screen,
  TextField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { radius } from "../theme/tokens";
import {
  formatClientPhone,
  formatDayMonth,
  formatMoney,
  normalizeOrderStatus,
  ORDER_STATUS_LABELS,
} from "../utils/format";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "ClientDetail">;

const num = (v: number | string | undefined | null) =>
  v == null ? 0 : Number(v);

const PERSON_TYPES: ClientPersonType[] = ["individual", "legal", "ie"];

interface PartyFormState {
  person_type: ClientPersonType;
  legal_name: string;
  address: string;
  inn: string;
  kpp: string;
  ogrn: string;
}

const EMPTY_PARTY_FORM: PartyFormState = {
  person_type: "legal",
  legal_name: "",
  address: "",
  inn: "",
  kpp: "",
  ogrn: "",
};

function partyPayload(form: PartyFormState): ClientPartyPayload {
  const clean = (v: string) => {
    const t = v.trim();
    return t ? t : null;
  };
  return {
    person_type: form.person_type,
    legal_name: clean(form.legal_name),
    address: clean(form.address),
    inn: clean(form.inn),
    kpp: form.person_type === "legal" ? clean(form.kpp) : null,
    ogrn: clean(form.ogrn),
  };
}

export function ClientDetailScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const [client, setClient] = useState(route.params.client);

  const [vehicles, setVehicles] = useState<FormVehicle[] | null>(null);
  const [parties, setParties] = useState<ClientParty[] | null>(null);
  const [orders, setOrders] = useState<OrderListItem[] | null>(null);
  const [vehicleForm, setVehicleForm] = useState<{
    id: number | null;
    make: string;
    model: string;
    year: string;
    plate: string;
    vin: string;
  } | null>(null);
  const [vehicleSaving, setVehicleSaving] = useState(false);

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: client.name ?? "",
    phone: client.phone?.startsWith("__no_phone_") ? "" : (client.phone ?? ""),
    email: client.email ?? "",
    discount: String(num(client.discount_percent) || ""),
    person_type: "individual" as ClientPersonType,
    legal_name: "",
    address: "",
    inn: "",
    kpp: "",
    ogrn: "",
  });

  const [partyForm, setPartyForm] = useState<PartyFormState | null>(null);
  const [partyEditingId, setPartyEditingId] = useState<number | null>(null);
  const [partySaving, setPartySaving] = useState(false);
  const [partyDeleting, setPartyDeleting] = useState<ClientParty | null>(null);

  const loadAux = useCallback(async () => {
    try {
      const v = await fetchClientVehicles(client.id);
      setVehicles(v.data);
    } catch {
      setVehicles([]);
    }
    try {
      setParties(await fetchClientParties(client.id));
    } catch {
      setParties([]);
    }
    try {
      const r = await fetchOrders({ clientId: client.id, limit: 30 });
      setOrders(r.data.items);
    } catch {
      setOrders([]);
    }
  }, [client.id]);

  useEffect(() => {
    const t = setTimeout(() => void loadAux(), 0);
    return () => clearTimeout(t);
  }, [loadAux]);

  const saveClient = async () => {
    if (form.name.trim().length < 2) {
      show("Укажите имя клиента", "error");
      return;
    }
    setSaving(true);
    try {
      const clean = (v: string) => {
        const t = v.trim();
        return t ? t : null;
      };
      await updateClient(client.id, {
        name: form.name.trim(),
        phone: form.phone.trim() || undefined,
        email: clean(form.email),
        discount_percent: Number(form.discount.replace(",", ".")) || 0,
        person_type: form.person_type,
        legal_name: clean(form.legal_name),
        address: clean(form.address),
        inn: clean(form.inn),
        kpp: form.person_type === "legal" ? clean(form.kpp) : null,
        ogrn: clean(form.ogrn),
      });
      setClient((prev) => ({
        ...prev,
        name: form.name.trim(),
        phone: form.phone.trim() || prev.phone,
        email: clean(form.email),
        discount_percent: Number(form.discount.replace(",", ".")) || 0,
      }));
      setEditing(false);
      show("Клиент сохранён", "success");
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setSaving(false);
    }
  };

  const saveParty = async () => {
    if (!partyForm) return;
    setPartySaving(true);
    try {
      const payload = partyPayload(partyForm);
      if (partyEditingId) {
        await updateClientParty(client.id, partyEditingId, payload);
      } else {
        await createClientParty(client.id, payload);
      }
      setParties(await fetchClientParties(client.id));
      setPartyForm(null);
      setPartyEditingId(null);
      show("Контрагент сохранён", "success");
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setPartySaving(false);
    }
  };

  const removeParty = async () => {
    if (!partyDeleting) return;
    try {
      await deleteClientParty(client.id, partyDeleting.id);
      setParties(await fetchClientParties(client.id));
      show("Контрагент удалён", "success");
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setPartyDeleting(null);
    }
  };

  const saveVehicle = async () => {
    if (!vehicleForm) return;
    if (!vehicleForm.make.trim()) {
      show("Укажите марку автомобиля", "error");
      return;
    }
    setVehicleSaving(true);
    try {
      const clean = (v: string) => {
        const t = v.trim();
        return t ? t : undefined;
      };
      const payload = {
        make: vehicleForm.make.trim(),
        model: clean(vehicleForm.model),
        year: vehicleForm.year.trim() ? Number(vehicleForm.year) : null,
        plate: clean(vehicleForm.plate),
        vin: clean(vehicleForm.vin),
      };
      if (vehicleForm.id) {
        await updateVehicleStaff(vehicleForm.id, payload);
      } else {
        await createVehicle({ client_id: client.id, ...payload });
      }
      const v = await fetchClientVehicles(client.id);
      setVehicles(v.data);
      setVehicleForm(null);
      show("Автомобиль сохранён", "success");
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setVehicleSaving(false);
    }
  };

  const sectionTitle = (title: string) => (
    <Text
      className="mb-2 mt-4"
      style={{ color: colors.inkSoft, fontSize: 12, fontWeight: "800" }}
    >
      {title}
    </Text>
  );

  const card = (children: React.ReactNode) => (
    <View
      className="px-3.5 py-3"
      style={{
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: radius.row,
      }}
    >
      {children}
    </View>
  );

  const infoRow = (label: string, value?: string | null) =>
    value ? (
      <View className="flex-row justify-between py-1">
        <Text style={{ color: colors.inkMuted, fontSize: 12 }}>{label}</Text>
        <Text
          className="ml-3 flex-1 text-right"
          style={{ color: colors.ink, fontSize: 12.5, fontWeight: "600" }}
        >
          {value}
        </Text>
      </View>
    ) : null;

  const phoneMissing =
    !client.phone || client.phone.startsWith("__no_phone_");

  return (
    <Screen>
      <DetailHeader
        title={client.name}
        subtitle={formatClientPhone(client.phone)}
        right={
          <Pressable
            onPress={() => setEditing((v) => !v)}
            hitSlop={8}
            accessibilityLabel={editing ? "Отменить редактирование" : "Редактировать"}
            className="items-center justify-center"
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: editing ? colors.brand : colors.line,
            }}
          >
            <Pencil size={17} color={colors.brand} />
          </Pressable>
        }
      />

      {editing ? (
        <View className="mt-3">
          {card(
            <View className="gap-3">
              <TextField
                label="Имя"
                value={form.name}
                onChangeText={(v) => setForm((f) => ({ ...f, name: v }))}
              />
              <TextField
                label="Телефон"
                value={form.phone}
                onChangeText={(v) => setForm((f) => ({ ...f, phone: v }))}
                keyboardType="phone-pad"
              />
              <TextField
                label="Email"
                value={form.email}
                onChangeText={(v) => setForm((f) => ({ ...f, email: v }))}
                keyboardType="email-address"
                autoCapitalize="none"
              />
              <TextField
                label="Скидка, %"
                value={form.discount}
                onChangeText={(v) => setForm((f) => ({ ...f, discount: v }))}
                keyboardType="decimal-pad"
              />
              <View>
                <Text
                  className="mb-1.5"
                  style={{ color: colors.inkMuted, fontSize: 12, fontWeight: "500" }}
                >
                  Тип
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {PERSON_TYPES.map((t) => (
                    <Chip
                      key={t}
                      title={PERSON_TYPE_LABELS[t]}
                      active={form.person_type === t}
                      onPress={() => setForm((f) => ({ ...f, person_type: t }))}
                    />
                  ))}
                </View>
              </View>
              {form.person_type !== "individual" ? (
                <>
                  <TextField
                    label={form.person_type === "ie" ? "ФИО / название ИП" : "Юридическое название"}
                    value={form.legal_name}
                    onChangeText={(v) => setForm((f) => ({ ...f, legal_name: v }))}
                  />
                  <TextField
                    label="Адрес"
                    value={form.address}
                    onChangeText={(v) => setForm((f) => ({ ...f, address: v }))}
                  />
                  <TextField
                    label="ИНН"
                    value={form.inn}
                    onChangeText={(v) => setForm((f) => ({ ...f, inn: v }))}
                    keyboardType="number-pad"
                  />
                  {form.person_type === "legal" ? (
                    <TextField
                      label="КПП"
                      value={form.kpp}
                      onChangeText={(v) => setForm((f) => ({ ...f, kpp: v }))}
                      keyboardType="number-pad"
                    />
                  ) : null}
                  <TextField
                    label="ОГРН"
                    value={form.ogrn}
                    onChangeText={(v) => setForm((f) => ({ ...f, ogrn: v }))}
                    keyboardType="number-pad"
                  />
                </>
              ) : null}
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <Button
                    title="Сохранить"
                    onPress={() => void saveClient()}
                    loading={saving}
                  />
                </View>
                <View className="flex-1">
                  <Button
                    variant="secondary"
                    title="Отмена"
                    onPress={() => setEditing(false)}
                  />
                </View>
              </View>
            </View>,
          )}
        </View>
      ) : (
        <>
          <View className="mt-3 flex-row gap-2">
            {!phoneMissing ? (
              <View className="flex-1">
                <Button
                  title="Позвонить"
                  onPress={() => void Linking.openURL(`tel:${client.phone}`)}
                />
              </View>
            ) : null}
          </View>

          {sectionTitle("Данные")}
          {card(
            <View>
              {infoRow("Телефон", formatClientPhone(client.phone))}
              {infoRow("Email", client.email)}
              {infoRow("Скидка", `${num(client.discount_percent)}%`)}
              {client.last_visit_at
                ? infoRow("Последний визит", formatDayMonth(client.last_visit_at))
                : null}
            </View>,
          )}

          {sectionTitle("Статистика")}
          <View className="flex-row flex-wrap" style={{ gap: 6 }}>
            {[
              ["Заказов", String(client.orders_count ?? 0)],
              ["Сумма заказов", formatMoney(num(client.orders_total))],
              ["Оплачено", formatMoney(num(client.paid_total))],
              ["Долг", formatMoney(num(client.debt_amount))],
            ].map(([label, value]) => (
              <View
                key={label}
                className="px-3 py-2.5"
                style={{
                  minWidth: "48%",
                  flexGrow: 1,
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 14,
                }}
              >
                <Text style={{ color: colors.inkMuted, fontSize: 11 }}>
                  {label}
                </Text>
                <Text
                  className="mt-1"
                  style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}
                >
                  {value}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}

      {sectionTitle("Автомобили")}
      {vehicles === null ? (
        <ActivityIndicator color={colors.brand} />
      ) : (
        <View className="gap-2">
          {vehicles.length === 0 && !vehicleForm ? (
            <Text style={{ color: colors.inkMuted, fontSize: 13 }}>
              Нет привязанных авто
            </Text>
          ) : null}
          {vehicles.map((v) => (
            <View key={v.id}>
              {card(
                <View className="flex-row items-center">
                  <View
                    className="items-center justify-center"
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: colors.brandSoft,
                    }}
                  >
                    <Car size={18} color={colors.brand} />
                  </View>
                  <Text
                    className="ml-3 flex-1"
                    style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}
                    numberOfLines={1}
                  >
                    {[v.make, v.model, v.plate].filter(Boolean).join(" ")}
                  </Text>
                  <Pressable
                    onPress={() =>
                      setVehicleForm({
                        id: v.id,
                        make: v.make ?? "",
                        model: v.model ?? "",
                        year: v.year ? String(v.year) : "",
                        plate: v.plate ?? "",
                        vin: v.vin ?? "",
                      })
                    }
                    hitSlop={8}
                    className="p-1.5"
                    accessibilityLabel="Редактировать автомобиль"
                  >
                    <Pencil size={15} color={colors.brand} />
                  </Pressable>
                </View>,
              )}
            </View>
          ))}

          {vehicleForm ? (
            card(
              <View className="gap-3">
                <Text
                  style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}
                >
                  {vehicleForm.id
                    ? "Редактировать автомобиль"
                    : "Новый автомобиль"}
                </Text>
                <TextField
                  label="Марка"
                  value={vehicleForm.make}
                  onChangeText={(v) =>
                    setVehicleForm((f) => (f ? { ...f, make: v } : f))
                  }
                />
                <TextField
                  label="Модель"
                  value={vehicleForm.model}
                  onChangeText={(v) =>
                    setVehicleForm((f) => (f ? { ...f, model: v } : f))
                  }
                />
                <View className="flex-row gap-2">
                  <View className="flex-1">
                    <TextField
                      label="Год"
                      value={vehicleForm.year}
                      onChangeText={(v) =>
                        setVehicleForm((f) => (f ? { ...f, year: v } : f))
                      }
                      keyboardType="number-pad"
                    />
                  </View>
                  <View className="flex-1">
                    <TextField
                      label="Госномер"
                      value={vehicleForm.plate}
                      onChangeText={(v) =>
                        setVehicleForm((f) => (f ? { ...f, plate: v } : f))
                      }
                      autoCapitalize="characters"
                    />
                  </View>
                </View>
                <TextField
                  label="VIN"
                  value={vehicleForm.vin}
                  onChangeText={(v) =>
                    setVehicleForm((f) => (f ? { ...f, vin: v } : f))
                  }
                  autoCapitalize="characters"
                />
                <View className="flex-row gap-2">
                  <View className="flex-1">
                    <Button
                      title="Сохранить"
                      onPress={() => void saveVehicle()}
                      loading={vehicleSaving}
                    />
                  </View>
                  <View className="flex-1">
                    <Button
                      variant="secondary"
                      title="Отмена"
                      onPress={() => setVehicleForm(null)}
                    />
                  </View>
                </View>
              </View>,
            )
          ) : (
            <Pressable
              onPress={() =>
                setVehicleForm({
                  id: null,
                  make: "",
                  model: "",
                  year: "",
                  plate: "",
                  vin: "",
                })
              }
              className="flex-row items-center justify-center gap-1.5"
              style={{
                minHeight: 44,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.pill,
              }}
            >
              <Plus size={15} color={colors.brand} />
              <Text
                style={{ color: colors.brand, fontSize: 13, fontWeight: "700" }}
              >
                Добавить автомобиль
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {sectionTitle("История заказ-нарядов")}
      {orders === null ? (
        <ActivityIndicator color={colors.brand} />
      ) : orders.length === 0 ? (
        <Text style={{ color: colors.inkMuted, fontSize: 13 }}>
          Заказ-нарядов в этой организации пока нет
        </Text>
      ) : (
        <View className="gap-2">
          {orders.map((o) => (
            <Pressable
              key={o.id}
              onPress={() => navigation.navigate("OrderDetail", { id: o.id })}
              className="flex-row items-center px-3.5 py-2.5"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.row,
              }}
            >
              <ClipboardList size={16} color={colors.brand} />
              <View className="ml-2.5 min-w-0 flex-1">
                <Text
                  style={{
                    color: colors.ink,
                    fontSize: 13.5,
                    fontWeight: "700",
                  }}
                  numberOfLines={1}
                >
                  {o.order_number ? `№${o.order_number}` : `#${o.id}`}
                  {o.vehicle?.make
                    ? ` · ${[o.vehicle.make, o.vehicle.model].filter(Boolean).join(" ")}`
                    : ""}
                </Text>
                <Text
                  className="mt-0.5"
                  style={{ color: colors.inkMuted, fontSize: 11 }}
                  numberOfLines={1}
                >
                  {[
                    o.created_at ? formatDayMonth(o.created_at) : null,
                    ORDER_STATUS_LABELS[normalizeOrderStatus(o.status)] ??
                      o.status,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              <Text
                className="ml-2 tabular-nums"
                style={{
                  color: colors.accent,
                  fontSize: 13,
                  fontWeight: "800",
                }}
              >
                {formatMoney(o.grand_total)}
              </Text>
              <ChevronRight size={15} color={colors.inkFaint} />
            </Pressable>
          ))}
        </View>
      )}

      {sectionTitle("Контрагенты (реквизиты)")}
      {parties === null ? (
        <ActivityIndicator color={colors.brand} />
      ) : (
        <View className="gap-2">
          {parties.map((p) => (
            <View key={p.id}>
              {card(
                <View>
                  <View className="flex-row items-center justify-between">
                    <Badge
                      title={PERSON_TYPE_LABELS[p.person_type] ?? p.person_type}
                      variant="brand"
                    />
                    <View className="flex-row gap-1">
                      <Pressable
                        onPress={() => {
                          setPartyEditingId(p.id);
                          setPartyForm({
                            person_type: p.person_type,
                            legal_name: p.legal_name ?? "",
                            address: p.address ?? "",
                            inn: p.inn ?? "",
                            kpp: p.kpp ?? "",
                            ogrn: p.ogrn ?? "",
                          });
                        }}
                        hitSlop={8}
                        className="p-1.5"
                        accessibilityLabel="Редактировать контрагента"
                      >
                        <Pencil size={15} color={colors.brand} />
                      </Pressable>
                      <Pressable
                        onPress={() => setPartyDeleting(p)}
                        hitSlop={8}
                        className="p-1.5"
                        accessibilityLabel="Удалить контрагента"
                      >
                        <Trash2 size={15} color={colors.danger} />
                      </Pressable>
                    </View>
                  </View>
                  <View className="mt-1.5">
                    {infoRow("Название", p.legal_name)}
                    {infoRow("ИНН", p.inn)}
                    {p.person_type === "legal" ? infoRow("КПП", p.kpp) : null}
                    {infoRow("ОГРН", p.ogrn)}
                    {infoRow("Адрес", p.address)}
                  </View>
                </View>,
              )}
            </View>
          ))}

          {partyForm ? (
            card(
              <View className="gap-3">
                <View className="flex-row flex-wrap gap-2">
                  {PERSON_TYPES.map((t) => (
                    <Chip
                      key={t}
                      title={PERSON_TYPE_LABELS[t]}
                      active={partyForm.person_type === t}
                      onPress={() =>
                        setPartyForm((f) => (f ? { ...f, person_type: t } : f))
                      }
                    />
                  ))}
                </View>
                <TextField
                  label="Название / ФИО"
                  value={partyForm.legal_name}
                  onChangeText={(v) =>
                    setPartyForm((f) => (f ? { ...f, legal_name: v } : f))
                  }
                />
                <TextField
                  label="ИНН"
                  value={partyForm.inn}
                  onChangeText={(v) =>
                    setPartyForm((f) => (f ? { ...f, inn: v } : f))
                  }
                  keyboardType="number-pad"
                />
                {partyForm.person_type === "legal" ? (
                  <TextField
                    label="КПП"
                    value={partyForm.kpp}
                    onChangeText={(v) =>
                      setPartyForm((f) => (f ? { ...f, kpp: v } : f))
                    }
                    keyboardType="number-pad"
                  />
                ) : null}
                <TextField
                  label="ОГРН"
                  value={partyForm.ogrn}
                  onChangeText={(v) =>
                    setPartyForm((f) => (f ? { ...f, ogrn: v } : f))
                  }
                  keyboardType="number-pad"
                />
                <TextField
                  label="Адрес"
                  value={partyForm.address}
                  onChangeText={(v) =>
                    setPartyForm((f) => (f ? { ...f, address: v } : f))
                  }
                />
                <View className="flex-row gap-2">
                  <View className="flex-1">
                    <Button
                      title="Сохранить"
                      onPress={() => void saveParty()}
                      loading={partySaving}
                    />
                  </View>
                  <View className="flex-1">
                    <Button
                      variant="secondary"
                      title="Отмена"
                      onPress={() => {
                        setPartyForm(null);
                        setPartyEditingId(null);
                      }}
                    />
                  </View>
                </View>
              </View>,
            )
          ) : (
            <Pressable
              onPress={() => {
                setPartyEditingId(null);
                setPartyForm(EMPTY_PARTY_FORM);
              }}
              className="flex-row items-center justify-center gap-1.5"
              style={{
                minHeight: 44,
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.pill,
              }}
            >
              <Plus size={15} color={colors.brand} />
              <Text style={{ color: colors.brand, fontSize: 13, fontWeight: "700" }}>
                Добавить контрагента
              </Text>
            </Pressable>
          )}
        </View>
      )}

      <ConfirmDialog
        visible={!!partyDeleting}
        title="Удалить контрагента?"
        message={partyDeleting?.legal_name ?? undefined}
        confirmLabel="Удалить"
        destructive
        onConfirm={() => void removeParty()}
        onCancel={() => setPartyDeleting(null)}
      />
    </Screen>
  );
}
