import { useState } from "react";
import { ScrollView, Switch, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  createContractor,
  patchContractor,
  type Contractor,
  type ContractorPayload,
} from "../api/directory";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  DetailHeader,
  MoneyField,
  Screen,
  TextField,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "ContractorDetail">;

const SALARY_TYPES = [
  { id: "fixed", label: "Фиксированная сумма" },
  { id: "percent_work", label: "% от работ" },
] as const;

// Настройки подрядчика полным экраном — как на сайте, вместо всплывающей шторки.
export function ContractorDetailScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const initial: Contractor | null = route.params?.contractor ?? null;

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
      navigation.goBack();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen underHeader scroll={false}>
      <DetailHeader
        title={initial ? initial.name : "Новый подрядчик"}
        subtitle={
          initial
            ? [initial.phone, initial.note].filter(Boolean).join(" · ") ||
              undefined
            : "Заполните данные подрядчика"
        }
      />

      <ScrollView
        className="mt-3 flex-1"
        contentContainerStyle={{ paddingBottom: 12 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-3">
          {error ? (
            <Text
              style={{
                color: colors.danger,
                fontSize: 12.5,
                fontWeight: "500",
              }}
            >
              {error}
            </Text>
          ) : null}
          <TextField
            label="Наименование *"
            value={name}
            onChangeText={setName}
          />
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
              style={{
                color: colors.inkMuted,
                fontSize: 12,
                fontWeight: "500",
              }}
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
              style={{
                backgroundColor: colors.surfaceSubtle,
                color: colors.ink,
              }}
            />
          ) : (
            <MoneyField
              value={workPercent}
              onChangeText={setWorkPercent}
              placeholder="Процент от 0 до 100"
              className="rounded-xl px-4 py-3 text-base"
              style={{
                backgroundColor: colors.surfaceSubtle,
                color: colors.ink,
              }}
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
        </View>
      </ScrollView>

      <View className="pb-2 pt-2">
        <Button
          title={initial ? "Сохранить" : "Добавить подрядчика"}
          onPress={() => void save()}
          loading={busy}
        />
      </View>
    </Screen>
  );
}
