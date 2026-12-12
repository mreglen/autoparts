import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { radius } from "../../theme/tokens";
import { AppText as Text, AppTextInput } from "./AppText";

interface DateFieldProps {
  value: string;
  onChangeText: (value: string) => void;
  label?: string;
  error?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Поле даты ГГГГ-ММ-ДД. Нативный date-picker — отдельным этапом, пока текстовый ввод. */
export function DateField({
  value,
  onChangeText,
  label,
  error,
}: DateFieldProps) {
  const { colors } = useTheme();
  const invalid = Boolean(value) && !DATE_RE.test(value);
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
      <AppTextInput
        value={value}
        onChangeText={onChangeText}
        placeholder="ГГГГ-ММ-ДД"
        placeholderTextColor={colors.inkMuted}
        autoCapitalize="none"
        keyboardType="numbers-and-punctuation"
        className="px-3.5"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: invalid || error ? colors.danger : colors.line,
          borderRadius: radius.input,
          color: colors.ink,
          minHeight: 48,
          fontSize: 14,
        }}
      />
      {invalid ? (
        <Text
          className="mt-1"
          style={{ color: colors.danger, fontSize: 11, fontWeight: "500" }}
        >
          Формат даты: ГГГГ-ММ-ДД
        </Text>
      ) : error ? (
        <Text
          className="mt-1"
          style={{ color: colors.danger, fontSize: 11, fontWeight: "500" }}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}
