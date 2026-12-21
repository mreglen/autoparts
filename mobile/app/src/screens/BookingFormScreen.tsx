import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { BookUser, Check, ChevronDown } from "lucide-react-native";

import { createBooking, isDuplicateBookingError } from "../api/bookings";
import { ApiError, describeError } from "../api/errors";
import {
  fetchClientsPage,
  type ClientPageRow,
} from "../api/directory";
import { fetchWorkZones } from "../api/orders";
import { fetchClientVehicles, type FormVehicle } from "../api/orderForm";
import {
  contactDisplayName,
  phoneDigits,
  pickContactPhone,
  samePhone,
  suggestSubtitle,
  type ContactLike,
} from "../components/bookings/clientSuggest";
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

// expo-contacts — нативный модуль с версии 1.0.19. Ленивый require: без него
// OTA-бандл упал бы на старых сборках, где модуля ещё нет.
let Contacts: typeof import("expo-contacts") | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Contacts = require("expo-contacts") as typeof import("expo-contacts");
} catch {
  Contacts = null;
}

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
  // Выбранный из подсказок клиент и его авто — уходят в client_id /
  // garage_vehicle_id. Ручная правка имени/телефона сбрасывает привязку.
  const [clientId, setClientId] = useState<number | null>(null);
  const [vehicleId, setVehicleId] = useState<number | null>(null);
  const [clientVehicles, setClientVehicles] = useState<FormVehicle[]>([]);
  const [suggest, setSuggest] = useState<ClientPageRow[]>([]);
  const [suggestFor, setSuggestFor] = useState<"name" | "phone" | null>(null);
  const [contactBusy, setContactBusy] = useState(false);
  // Клиент из справочника, найденный по номеру импортированного контакта.
  const [existingClient, setExistingClient] = useState<ClientPageRow | null>(
    null,
  );
  const [contactPermDenied, setContactPermDenied] = useState(false);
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

  // Подсказки из справочника клиентов: ищем по активному полю (имя или телефон).
  useEffect(() => {
    if (!suggestFor) return;
    const raw = suggestFor === "name" ? name : phone;
    const q = suggestFor === "phone" ? phoneDigits(raw) : raw.trim();
    const t = setTimeout(() => {
      if (q.length < 2) {
        setSuggest([]);
        return;
      }
      void fetchClientsPage({ q, limit: 8 })
        .then((r) => setSuggest(r.data.items ?? []))
        .catch(() => setSuggest([]));
    }, 300);
    return () => clearTimeout(t);
  }, [name, phone, suggestFor]);

  const resetClientLink = () => {
    setClientId(null);
    setVehicleId(null);
    setClientVehicles([]);
  };

  const onNameChange = (v: string) => {
    setName(v);
    setSuggestFor("name");
    if (clientId != null) resetClientLink();
  };

  const onPhoneChange = (v: string) => {
    setPhone(v);
    setSuggestFor("phone");
    if (clientId != null) resetClientLink();
  };

  /** Подстановка клиента из подсказки/контакта + его автомобилей. */
  const applyClient = (c: ClientPageRow) => {
    setName(c.name);
    if (c.phone) setPhone(c.phone);
    setClientId(c.id);
    setVehicleId(null);
    setSuggest([]);
    setSuggestFor(null);
    void fetchClientVehicles(c.id)
      .then((r) => {
        const list = r.data ?? [];
        setClientVehicles(list);
        const v = list[0];
        if (v) {
          setVehicleId(v.id);
          setMake(v.make ?? "");
          setModel(v.model ?? "");
        }
      })
      .catch(() => setClientVehicles([]));
  };

  const pickVehicle = (v: FormVehicle | null) => {
    setVehicleId(v?.id ?? null);
    setMake(v?.make ?? "");
    setModel(v?.model ?? "");
  };

  const pickFromContacts = async () => {
    if (!Contacts || contactBusy) return;
    setContactBusy(true);
    try {
      const perm = await Contacts.requestPermissionsAsync();
      // iOS 18+: «ограниченный» доступ — пикер всё равно можно показать.
      if (!perm.granted && perm.accessPrivileges !== "limited") {
        setContactPermDenied(true);
        return;
      }
      const picked = await Contacts.Contact.presentPicker();
      if (!picked) return;
      const contact: ContactLike = await picked.getDetails([
        Contacts.ContactField.FULL_NAME,
        Contacts.ContactField.GIVEN_NAME,
        Contacts.ContactField.FAMILY_NAME,
        Contacts.ContactField.PHONES,
      ]);
      const contactPhone = pickContactPhone(contact);
      if (!contactPhone) {
        show("У контакта нет номера телефона", "error");
        return;
      }
      resetClientLink();
      const contactName = contactDisplayName(contact);
      if (contactName) setName(contactName);
      setPhone(contactPhone);
      // Уже есть такой клиент в базе? Предложим использовать существующего.
      try {
        const r = await fetchClientsPage({
          q: phoneDigits(contactPhone),
          limit: 10,
        });
        const found = (r.data.items ?? []).find((c) =>
          samePhone(c.phone, contactPhone),
        );
        if (found) setExistingClient(found);
      } catch {
        /* проверка дубля не критична */
      }
    } catch (e) {
      console.warn("[booking] contact picker failed:", e);
      show("Не удалось открыть контакты", "error");
    } finally {
      setContactBusy(false);
    }
  };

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
        client_id: clientId,
        garage_vehicle_id: vehicleId,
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
        // Однозначный отказ сервера (валидация и т.п.): запись не создана, поля
        // могут измениться — нужен новый ключ. При таймауте/обрыве ключ оставляем:
        // запись могла создаться, повтор вернёт её же, а не дубль.
        if (e instanceof ApiError && e.kind === "http" && e.status < 500) {
          requestIdRef.current = newRequestId();
        }
        setError(describeError(e));
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const renderSuggestions = () => (
    <View
      className="mt-1.5 overflow-hidden rounded-xl"
      style={{
        backgroundColor: colors.surfaceSubtle,
        borderWidth: 1,
        borderColor: colors.line,
      }}
    >
      {suggest.map((c, i) => (
        <Pressable
          key={c.id}
          onPress={() => applyClient(c)}
          className="px-4 py-2.5"
          style={i > 0 ? { borderTopWidth: 1, borderColor: colors.line } : null}
        >
          <Text
            className="text-sm font-medium"
            style={{ color: colors.ink }}
            numberOfLines={1}
          >
            {c.name}
          </Text>
          {suggestSubtitle(c) ? (
            <Text
              className="text-xs"
              style={{ color: colors.inkMuted }}
              numberOfLines={1}
            >
              {suggestSubtitle(c)}
            </Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );

  return (
    <Screen underHeader>
      <DetailHeader
        title="Новая запись"
        subtitle="Запись клиента на обслуживание"
      />
      <View className="mt-4 gap-3.5">
        {Contacts ? (
          <Pressable
            onPress={() => void pickFromContacts()}
            disabled={contactBusy}
            className="flex-row items-center gap-2 self-start rounded-xl px-3 py-2"
            style={{ backgroundColor: colors.surfaceSubtle }}
          >
            <BookUser size={16} color={colors.brand} />
            <Text
              className="text-sm font-medium"
              style={{ color: colors.brand }}
            >
              {contactBusy ? "Открываю контакты…" : "Из контактов телефона"}
            </Text>
          </Pressable>
        ) : null}
        <View>
          <TextField
            label="Имя клиента *"
            value={name}
            onChangeText={onNameChange}
            onFocus={() => setSuggestFor("name")}
            placeholder="Иван Петров"
          />
          {suggestFor === "name" && suggest.length > 0
            ? renderSuggestions()
            : null}
        </View>
        <View>
          <TextField
            label="Телефон"
            value={phone}
            onChangeText={onPhoneChange}
            onFocus={() => setSuggestFor("phone")}
            placeholder="+7 900 000-00-00"
            keyboardType="phone-pad"
          />
          {suggestFor === "phone" && suggest.length > 0
            ? renderSuggestions()
            : null}
        </View>
        {clientId != null ? (
          <Text
            style={{ color: colors.inkMuted, fontSize: 12, marginTop: -6 }}
          >
            Клиент из справочника — при изменении имени или телефона привязка
            снимется
          </Text>
        ) : null}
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
        {clientVehicles.length > 1 ? (
          <View className="flex-row flex-wrap gap-2">
            {clientVehicles.map((v) => {
              const active = vehicleId === v.id;
              const label =
                [v.make, v.model, v.plate].filter(Boolean).join(" ") ||
                `Авто #${v.id}`;
              return (
                <Pressable
                  key={v.id}
                  onPress={() => pickVehicle(active ? null : v)}
                  className="rounded-full px-3 py-1.5"
                  style={{
                    backgroundColor: active
                      ? colors.brand
                      : colors.surfaceSubtle,
                    borderWidth: 1,
                    borderColor: active ? colors.brand : colors.line,
                  }}
                >
                  <Text
                    className="text-xs font-medium"
                    style={{ color: active ? "#fff" : colors.ink }}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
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

      <ConfirmDialog
        visible={existingClient !== null}
        title="Клиент уже есть в базе"
        message={`Найден клиент «${existingClient?.name ?? ""}» с этим номером. Использовать его карточку?`}
        confirmLabel="Использовать"
        onConfirm={() => {
          const c = existingClient;
          setExistingClient(null);
          if (c) applyClient(c);
        }}
        onCancel={() => setExistingClient(null)}
      />

      <ConfirmDialog
        visible={contactPermDenied}
        title="Нет доступа к контактам"
        message="Разрешите доступ к контактам в настройках телефона, чтобы подставлять клиента из адресной книги."
        confirmLabel="Открыть настройки"
        onConfirm={() => {
          setContactPermDenied(false);
          void Linking.openSettings();
        }}
        onCancel={() => setContactPermDenied(false)}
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
