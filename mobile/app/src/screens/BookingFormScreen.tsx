import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Check, ChevronDown } from "lucide-react-native";

import { createBooking, isDuplicateBookingError } from "../api/bookings";
import { describeError } from "../api/errors";
import { fetchWorkZones } from "../api/orders";
import {
  Button,
  ConfirmDialog,
  DatePickerField,
  DetailHeader,
  Screen,
  Sheet,
  TextField,
  TimePickerField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { newRequestId } from "../utils/requestId";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "BookingNew">;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function BookingFormScreen({ navigation, route }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState(
    () => route.params?.date ?? new Date().toISOString().slice(0, 10),
  );
  const [time, setTime] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [zoneId, setZoneId] = useState<number | null>(
    route.params?.zoneId ?? null,
  );
  const [zones, setZones] = useState<{ id: number; name: string }[]>([]);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [zoneSheet, setZoneSheet] = useState(false);
  const [dupPrompt, setDupPrompt] = useState<string | null>(null);
  // Идемпотентность: ключ живёт с экземпляром формы — ретраи сети/двойной тап
  // не создают дубли; ref-гард — от второго вызова до применения setBusy.
  const requestIdRef = useRef(newRequestId());
  const busyRef = useRef(false);

  const zoneTitle =
    zoneId == null
      ? "Не назначено"
      : (zones.find((z) => z.id === zoneId)?.name ?? "Не назначено");

  useEffect(() => {
    void fetchWorkZones()
      .then((r) => setZones(r.data.work_zones ?? []))
      .catch(() => {});
  }, []);

  const submit = async () => {
    setError("");
    if (name.trim().length < 2) {
      setError("Имя клиента — минимум 2 символа");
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
    void send(false);
  };

  const send = async (allowDuplicate: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await createBooking({
        name: name.trim(),
        phone: phone.trim() || undefined,
        preferred_date: date,
        preferred_time: time || undefined,
        vehicle_make: make.trim() || undefined,
        vehicle_model: model.trim() || undefined,
        work_zone_id: zoneId,
        notes: notes.trim() || undefined,
        client_request_id: requestIdRef.current,
        allow_duplicate: allowDuplicate || undefined,
      });
      show("Запись создана", "success");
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
    <Screen underHeader>
      <DetailHeader
        title="Новая запись"
        subtitle="Запись клиента на обслуживание"
      />
      <View className="mt-4 gap-3.5">
        <TextField
          label="Имя клиента *"
          value={name}
          onChangeText={setName}
          placeholder="Иван Петров"
        />
        <TextField
          label="Телефон"
          value={phone}
          onChangeText={setPhone}
          placeholder="+7 900 000-00-00"
          keyboardType="phone-pad"
        />
        <View className="flex-row gap-3">
          <View className="flex-1">
            <DatePickerField
              value={date}
              onChange={setDate}
              label="Дата записи"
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
        <View className="flex-row gap-3">
          <View className="flex-1">
            <TextField
              label="Марка авто"
              value={make}
              onChangeText={setMake}
              placeholder="Kia"
            />
          </View>
          <View className="flex-1">
            <TextField
              label="Модель"
              value={model}
              onChangeText={setModel}
              placeholder="Rio"
            />
          </View>
        </View>
        <View>
          <Text
            className="mb-1.5"
            style={{ color: colors.inkMuted, fontSize: 12, fontWeight: "600" }}
          >
            Рабочая зона
          </Text>
          <Pressable
            onPress={() => setZoneSheet(true)}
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
              style={{ color: colors.ink }}
              numberOfLines={1}
            >
              {zoneTitle}
            </Text>
            <ChevronDown
              size={18}
              color={colors.inkMuted}
              style={{ marginLeft: 8 }}
            />
          </Pressable>
        </View>
        <TextField
          label="Комментарий"
          value={notes}
          onChangeText={setNotes}
          placeholder="Пожелания клиента"
          multiline
          numberOfLines={3}
          style={{
            minHeight: 80,
            textAlignVertical: "top",
            paddingVertical: 12,
          }}
        />

        {error ? (
          <Text
            style={{ color: colors.danger, fontSize: 12.5, fontWeight: "500" }}
          >
            {error}
          </Text>
        ) : null}

        <View className="mt-1">
          <Button
            title={busy ? "Сохранение…" : "Создать запись"}
            onPress={() => void submit()}
            loading={busy}
            style={{ minHeight: 52 }}
          />
        </View>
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

      <Sheet
        visible={zoneSheet}
        title="Рабочая зона"
        onClose={() => setZoneSheet(false)}
      >
        {[{ id: null as number | null, name: "Не назначено" }, ...zones].map(
          (z) => (
            <Pressable
              key={z.id ?? "none"}
              onPress={() => {
                setZoneId(z.id);
                setZoneSheet(false);
              }}
              className="mb-2 flex-row items-center justify-between rounded-xl px-4 py-3"
              style={{ backgroundColor: colors.surfaceSubtle }}
            >
              <Text
                className="text-sm font-medium"
                style={{ color: colors.ink }}
              >
                {z.name}
              </Text>
              {zoneId === z.id ? (
                <Check size={16} color={colors.brand} />
              ) : null}
            </Pressable>
          ),
        )}
      </Sheet>
    </Screen>
  );
}
