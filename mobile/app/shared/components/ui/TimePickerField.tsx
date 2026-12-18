import { useState } from "react";
import { Pressable, View } from "react-native";
import { Clock, X } from "lucide-react-native";

import { useTheme } from "../../theme/useTheme";
import { NativeDatePicker } from "./NativeDatePicker";
import { AppText as Text } from "./index";

interface TimePickerFieldProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  minuteInterval?: number;
  clearable?: boolean;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseTime(value: string): Date | null {
  const match = TIME_RE.exec(value);
  if (!match) return null;
  const d = new Date();
  d.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return d;
}

function formatTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function TimePickerField({
  value,
  onChange,
  label,
  placeholder = "--:--",
  minuteInterval = 5,
  clearable,
}: TimePickerFieldProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const selected = parseTime(value);

  return (
    <View>
      {label ? (
        <Text
          className="mb-1.5"
          style={{ color: colors.inkMuted, fontSize: 12, fontWeight: "500" }}
        >
          {label}
        </Text>
      ) : null}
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
          <Text
            className="flex-1 text-base"
            style={{ color: selected ? colors.ink : colors.inkFaint }}
            numberOfLines={1}
          >
            {selected ? value : placeholder}
          </Text>
        </View>
        {clearable && selected ? (
          <Pressable
            onPress={() => onChange("")}
            hitSlop={8}
            className="ml-2 rounded-full p-1"
            style={{ backgroundColor: colors.line }}
          >
            <X size={12} color={colors.inkMuted} />
          </Pressable>
        ) : null}
        <Clock size={18} color={colors.inkMuted} style={{ marginLeft: 8 }} />
      </Pressable>
      <NativeDatePicker
        visible={open}
        mode="time"
        value={selected ?? new Date()}
        minuteInterval={minuteInterval}
        onChange={(date) => onChange(formatTime(date))}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}
