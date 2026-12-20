import { useState } from "react";
import { Modal, Platform, Pressable, View } from "react-native";
import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./index";

// MinuteInterval в @react-native-community/datetimepicker не экспортируется.
type MinuteInterval = 1 | 2 | 3 | 4 | 5 | 6 | 10 | 12 | 15 | 20 | 30;

interface NativeDatePickerProps {
  visible: boolean;
  value: Date;
  mode?: "date" | "time";
  title?: string;
  minimumDate?: Date;
  maximumDate?: Date;
  minuteInterval?: number;
  /** iOS: сетка календаря (inline) вместо барабанчиков. Только mode="date". */
  calendarInline?: boolean;
  onChange: (date: Date) => void;
  onClose: () => void;
}

function IosDatePickerSheet({
  initialValue,
  mode,
  minimumDate,
  maximumDate,
  minuteInterval,
  calendarInline,
  onConfirm,
  onCancel,
}: {
  initialValue: Date;
  mode: "date" | "time";
  minimumDate?: Date;
  maximumDate?: Date;
  minuteInterval?: number;
  calendarInline?: boolean;
  onConfirm: (date: Date) => void;
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(initialValue);
  const inline = calendarInline && mode === "date";

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable className="flex-1 bg-black/40" onPress={onCancel} />
      <View
        className="absolute bottom-0 left-0 right-0 rounded-t-2xl px-4 pb-6 pt-3"
        style={{ backgroundColor: colors.surface }}
      >
        <View
          className="mb-3 h-1 w-10 self-center rounded-full"
          style={{ backgroundColor: colors.lineStrong }}
        />
        <DateTimePicker
          value={draft}
          mode={mode}
          display={inline ? "inline" : "spinner"}
          themeVariant="light"
          locale="ru-RU"
          style={inline ? { alignSelf: "center" } : { width: "100%", height: 180 }}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          minuteInterval={minuteInterval as MinuteInterval}
          onChange={(_event: DateTimePickerEvent, date?: Date) => {
            if (date) setDraft(date);
          }}
        />
        <View className="mt-3 flex-row justify-end gap-2">
          <Pressable onPress={onCancel} className="rounded-xl px-4 py-2">
            <Text
              className="text-sm font-medium"
              style={{ color: colors.inkMuted }}
            >
              Отмена
            </Text>
          </Pressable>
          <Pressable
            onPress={() => onConfirm(draft)}
            className="rounded-xl px-4 py-2"
            style={{ backgroundColor: colors.brand }}
          >
            <Text className="text-sm font-semibold" style={{ color: "#fff" }}>
              Готово
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

export function NativeDatePicker({
  visible,
  value,
  mode = "date",
  title,
  minimumDate,
  maximumDate,
  minuteInterval,
  calendarInline,
  onChange,
  onClose,
}: NativeDatePickerProps) {
  if (!visible) return null;

  if (Platform.OS === "ios") {
    return (
      <IosDatePickerSheet
        initialValue={value}
        mode={mode}
        minimumDate={minimumDate}
        maximumDate={maximumDate}
        minuteInterval={minuteInterval}
        calendarInline={calendarInline}
        onConfirm={(date) => {
          onChange(date);
          onClose();
        }}
        onCancel={onClose}
      />
    );
  }

  return (
    <DateTimePicker
      value={value}
      mode={mode}
      display="default"
      title={title}
      minimumDate={minimumDate}
      maximumDate={maximumDate}
      minuteInterval={minuteInterval}
      onChange={(event: DateTimePickerEvent, date?: Date) => {
        if (event.type === "set" && date) onChange(date);
        onClose();
      }}
    />
  );
}
