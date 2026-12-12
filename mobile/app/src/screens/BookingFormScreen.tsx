import { useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import { createBooking } from "../api/bookings";
import { describeError } from "../api/errors";
import {
  Button,
  DateField,
  DetailHeader,
  Screen,
  TextField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "BookingNew">;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function BookingFormScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
    <Screen>
      <DetailHeader
        title="Новая запись"
        subtitle="Запись клиента на обслуживание"
        onBack={() => navigation.goBack()}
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
            <DateField
              value={date}
              onChangeText={setDate}
              label="Дата записи"
            />
          </View>
          <View className="flex-1">
            <TextField
              label="Время"
              value={time}
              onChangeText={setTime}
              placeholder="ЧЧ:ММ"
              keyboardType="numbers-and-punctuation"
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
        <TextField
          label="Комментарий"
          value={notes}
          onChangeText={setNotes}
          placeholder="Пожелания клиента"
          multiline
          numberOfLines={3}
          style={{ minHeight: 80, textAlignVertical: "top", paddingVertical: 12 }}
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
