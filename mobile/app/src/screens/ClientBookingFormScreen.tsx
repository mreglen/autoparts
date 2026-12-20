import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { PenLine } from "lucide-react-native";

import { isDuplicateBookingError } from "../api/bookings";
import {
  createClientInspectionBooking,
  fetchGarageVehicles,
  fetchMyClientOrgs,
  type GarageVehicle,
  type MyClientOrg,
} from "../api/clientAccount";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  ConfirmDialog,
  DatePickerField,
  ListRow,
  Screen,
  TimePickerField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { invalidateEntities } from "../offline";
import { toIsoDate } from "../utils/format";
import { newRequestId } from "../utils/requestId";
import { useTheme } from "../theme/useTheme";
import {
  AppText as Text,
  AppTextInput as TextInput,
} from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "ClientBookingNew">;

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

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function vehicleTitle(v: GarageVehicle): string {
  return [v.make, v.model].filter(Boolean).join(" ") || "Авто";
}

function vehicleSubtitle(v: GarageVehicle): string {
  return [v.plate, v.year ? String(v.year) : null].filter(Boolean).join(" · ");
}

export function ClientBookingFormScreen({ route, navigation }: Props) {
  const prefillOrg = route.params?.organizationId;
  const prefillVehicleId = route.params?.vehicleId;
  const { colors } = useTheme();
  const { show } = useToast();

  const [orgs, setOrgs] = useState<MyClientOrg[]>([]);
  const [orgId, setOrgId] = useState(prefillOrg ?? "");
  const [vehicles, setVehicles] = useState<GarageVehicle[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);

  const [vehicleId, setVehicleId] = useState<number | null>(
    prefillVehicleId ?? null,
  );
  const [manualVehicle, setManualVehicle] = useState(false);
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");

  const [date, setDate] = useState(() => toIsoDate(new Date()));
  const [time, setTime] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dupPrompt, setDupPrompt] = useState<string | null>(null);
  // Идемпотентность: ключ живёт с экземпляром формы — ретраи сети/двойной тап
  // не создают дубли; ref-гард — от второго вызова до применения setBusy.
  const requestIdRef = useRef(newRequestId());
  const busyRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void fetchMyClientOrgs()
      .then((r) => {
        if (cancelled) return;
        const list = r.data ?? [];
        setOrgs(list);
        setOrgId((prev) => prev || list[0]?.organization_id || "");
      })
      .catch((e) => show(describeError(e), "error"));
    return () => {
      cancelled = true;
    };
  }, [show]);

  useEffect(() => {
    if (!orgId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- сброс гаража при смене СТО
      setVehicles([]);
      return;
    }
    let cancelled = false;
    setVehiclesLoading(true);
    void fetchGarageVehicles(orgId)
      .then((r) => {
        if (cancelled) return;
        const list = r.data ?? [];
        setVehicles(list);
        setVehicleId((prev) =>
          prev != null && list.some((v) => v.id === prev)
            ? prev
            : (list[0]?.id ?? null),
        );
        if (list.length === 0) setManualVehicle(true);
      })
      .catch(() => {
        if (!cancelled) setVehicles([]);
      })
      .finally(() => {
        if (!cancelled) setVehiclesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  const inputStyle = {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    color: colors.ink,
    minHeight: 48,
  } as const;

  const submit = async () => {
    setError("");
    if (!orgId) {
      setError("Не удалось определить автосервис");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError("Укажите дату в формате ГГГГ-ММ-ДД");
      return;
    }
    if (time && !TIME_RE.test(time)) {
      setError("Время в формате ЧЧ:ММ");
      return;
    }
    const useManual = manualVehicle || vehicleId == null;
    if (useManual && !make.trim()) {
      setError("Укажите марку автомобиля или выберите авто из гаража");
      return;
    }
    void send(false);
  };

  const send = async (allowDuplicate: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const useManual = manualVehicle || vehicleId == null;
    try {
      await createClientInspectionBooking({
        organization_id: orgId,
        preferred_date: date,
        preferred_time: time || undefined,
        garage_vehicle_id: useManual ? undefined : (vehicleId ?? undefined),
        vehicle_make: useManual ? make.trim() : undefined,
        vehicle_model: useManual ? model.trim() || undefined : undefined,
        notes: notes.trim() || undefined,
        client_request_id: requestIdRef.current,
        allow_duplicate: allowDuplicate || undefined,
      });
      await invalidateEntities(["bookings"]);
      show("Запись отправлена — автосервис подтвердит её", "success");
      navigation.goBack();
    } catch (e) {
      if (isDuplicateBookingError(e)) {
        // Новый ключ: иначе повтор с allow_duplicate попадёт под тот же
        // request_id и backend вернёт первую запись вместо дубля.
        requestIdRef.current = newRequestId();
        setDupPrompt(describeError(e));
      } else {
        setError(describeError(e));
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen underHeader contentContainerStyle={{ paddingTop: 8 }}>
      <View className="gap-4">
        {orgs.length > 1 ? (
          <View>
            <FieldLabel>Автосервис</FieldLabel>
            <View className="flex-row flex-wrap gap-2">
              {orgs.map((o) => {
                const active = o.organization_id === orgId;
                return (
                  <Chip
                    key={o.organization_id}
                    title={o.organization_name ?? o.organization_id}
                    active={active}
                    onPress={() => {
                      setOrgId(o.organization_id);
                      setManualVehicle(false);
                      setVehicleId(null);
                    }}
                  />
                );
              })}
            </View>
          </View>
        ) : null}

        <View>
          <FieldLabel>Автомобиль</FieldLabel>
          {vehiclesLoading ? (
            <Text className="text-sm" style={{ color: colors.inkMuted }}>
              Загрузка гаража…
            </Text>
          ) : vehicles.length > 0 ? (
            <View className="gap-2">
              {vehicles.map((v) => (
                <ListRow
                  key={v.id}
                  title={vehicleTitle(v)}
                  subtitle={vehicleSubtitle(v)}
                  right={vehicleId === v.id ? "Выбрано" : undefined}
                  onPress={() => {
                    setVehicleId(v.id);
                    setManualVehicle(false);
                  }}
                />
              ))}
              <Pressable
                onPress={() => {
                  setManualVehicle(true);
                  setVehicleId(null);
                }}
                className="flex-row items-center px-4"
                style={{
                  backgroundColor: manualVehicle
                    ? colors.brand
                    : colors.surface,
                  borderWidth: 1,
                  borderColor: manualVehicle ? colors.brand : colors.line,
                  borderRadius: 14,
                  minHeight: 48,
                }}
              >
                <PenLine
                  size={16}
                  color={manualVehicle ? "#fff" : colors.inkMuted}
                  style={{ marginRight: 8 }}
                />
                <Text
                  className="text-sm font-medium"
                  style={{ color: manualVehicle ? "#fff" : colors.inkSoft }}
                >
                  Указать вручную
                </Text>
              </Pressable>
            </View>
          ) : (
            <Text className="text-sm" style={{ color: colors.inkMuted }}>
              В гараже нет авто — укажите марку и модель.
            </Text>
          )}
          {manualVehicle || vehicles.length === 0 ? (
            <View className="mt-3 flex-row gap-3">
              <View className="flex-[2]">
                <TextInput
                  value={make}
                  onChangeText={setMake}
                  placeholder="Марка *"
                  placeholderTextColor={colors.inkFaint}
                  className="px-3.5 text-sm"
                  style={inputStyle}
                />
              </View>
              <View className="flex-[3]">
                <TextInput
                  value={model}
                  onChangeText={setModel}
                  placeholder="Модель"
                  placeholderTextColor={colors.inkFaint}
                  className="px-3.5 text-sm"
                  style={inputStyle}
                />
              </View>
            </View>
          ) : null}
        </View>

        <View className="flex-row gap-3">
          <View className="flex-1">
            <DatePickerField
              value={date}
              onChange={setDate}
              label="Желаемая дата"
            />
          </View>
          <View className="flex-1">
            <TimePickerField
              label="Время"
              value={time}
              onChange={setTime}
              clearable
            />
          </View>
        </View>

        <View>
          <FieldLabel>Комментарий</FieldLabel>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Комментарий (необязательно)"
            placeholderTextColor={colors.inkFaint}
            multiline
            numberOfLines={3}
            className="px-3.5 text-sm"
            style={[inputStyle, { minHeight: 80, textAlignVertical: "top" }]}
          />
        </View>

        {error ? (
          <Text className="text-sm" style={{ color: colors.danger }}>
            {error}
          </Text>
        ) : null}

        <Button
          title="Записаться"
          onPress={() => void submit()}
          loading={busy}
        />
      </View>

      <ConfirmDialog
        visible={dupPrompt !== null}
        title="Запись уже существует"
        message={dupPrompt ?? ""}
        confirmLabel="Создать дубликат"
        onConfirm={() => {
          setDupPrompt(null);
          void send(true);
        }}
        onCancel={() => setDupPrompt(null)}
      />
    </Screen>
  );
}
