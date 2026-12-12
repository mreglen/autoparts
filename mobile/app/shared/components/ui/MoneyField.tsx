import type { TextInputProps } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { radius } from "../../theme/tokens";
import { AppTextInput } from "./AppText";

interface MoneyFieldProps
  extends Omit<TextInputProps, "keyboardType" | "value" | "onChangeText"> {
  value: string;
  onChangeText: (value: string) => void;
}

/** Поле суммы: цифровая клавиатура, хранит строку как на вебе (запятая допустима). */
export function MoneyField({
  value,
  onChangeText,
  placeholder = "0,00",
  ...rest
}: MoneyFieldProps) {
  const { colors } = useTheme();
  return (
    <AppTextInput
      value={value}
      onChangeText={(text) => onChangeText(text.replace(/[^\d.,\s-]/g, ""))}
      keyboardType="decimal-pad"
      placeholder={placeholder}
      placeholderTextColor={colors.inkMuted}
      className="px-3.5"
      style={{
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: radius.input,
        color: colors.ink,
        minHeight: 48,
        fontSize: 14,
      }}
      {...rest}
    />
  );
}
