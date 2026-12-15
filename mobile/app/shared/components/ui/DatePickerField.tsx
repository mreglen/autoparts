import { useState } from "react";
import { Pressable, View } from "react-native";
import { CalendarDays } from "lucide-react-native";

import { toIsoDate } from "../../utils/format";
import { useTheme } from "../../theme/useTheme";
import { NativeDatePicker } from "./NativeDatePicker";
import { AppText as Text } from "./index";

interface DatePickerFieldProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  minimumDate?: Date;
  maximumDate?: Date;
}

function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatIsoDate(value: string): string {
  const date = parseIsoDate(value);
  if (!date) return "";
  return date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function DatePickerField({
  value,
  onChange,
  label,
  placeholder = "Выберите дату",
  minimumDate,
  maximumDate,
}: DatePickerFieldProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const selected = parseIsoDate(value);

  return (
    <View>
      <Pressable
        onPress={() => setOpen(true)}
        className="flex-row items-center justify-between rounded-xl px-4"
        style={{
          backgroundColor: colors.surfaceSubtle,
          minHeight: 48,
          borderWidth: 1,
          borderColor: colors.line,
        }}
      >
        <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
          {label ? (
            <Text
              className="text-xs font-medium"
              style={{ color: colors.inkMuted }}
            >
              {label}
            </Text>
          ) : null}
          <Text
            className="flex-1 text-base"
            style={{ color: selected ? colors.ink : colors.inkFaint }}
            numberOfLines={1}
          >
            {selected ? formatIsoDate(value) : placeholder}
          </Text>
        </View>
        <CalendarDays size={18} color={colors.inkMuted} />
      </Pressable>
      <NativeDatePicker
        visible={open}
        value={selected ?? new Date()}
        minimumDate={minimumDate}
        maximumDate={maximumDate}
        onChange={(date) => onChange(toIsoDate(date))}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}
