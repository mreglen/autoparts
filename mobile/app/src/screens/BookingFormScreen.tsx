import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import { createBooking } from "../api/bookings";
import { describeError } from "../api/errors";
import { fetchWorkZones } from "../api/orders";
import {
  Button,
  Chip,
  DatePickerField,
  DetailHeader,
  Screen,
  TextField,
  TimePickerField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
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
      });
      show("Запись создана", "success");
      navigation.goBack();
    } catch (e) {
      setError(describeError(e));
    } finally {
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
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, paddingBottom: 4 }}
          >
            <Chip
              title="Не назначено"
              active={zoneId === null}
              onPress={() => setZoneId(null)}
            />
            {zones.map((z) => (
              <Chip
                key={z.id}
                title={z.name}
                active={zoneId === z.id}
                onPress={() => setZoneId(z.id)}
              />
            ))}
          </ScrollView>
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
    </Screen>
  );
}
