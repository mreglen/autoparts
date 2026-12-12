import { View, type TextInputProps } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { radius } from "../../theme/tokens";
import { AppText as Text, AppTextInput } from "./AppText";

// Текстовое поле по Penpot: белое, border 1px #dce4ec, radius 14, h=48,
// лейбл 12/500 muted над полем, ошибка — красная обводка + текст 11/500 danger.

interface TextFieldProps extends TextInputProps {
  label?: string;
  error?: string;
}

export function TextField({ label, error, style, ...rest }: TextFieldProps) {
  const { colors } = useTheme();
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
        placeholderTextColor={colors.inkMuted}
        className="px-3.5"
        style={[
          {
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: error ? colors.danger : colors.line,
            borderRadius: radius.input,
            minHeight: 48,
            color: colors.ink,
            fontSize: 14,
            lineHeight: 18,
            paddingVertical: 0,
            textAlignVertical: "center",
          },
          style,
        ]}
        {...rest}
      />
      {error ? (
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
