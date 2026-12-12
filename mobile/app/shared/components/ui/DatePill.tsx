import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";
import { PressableScale } from "./motion";

// Пилюля выбора дня по Ops-макету: 46x58, r17.
// Обычная — белая с обводкой #dce4ec (день недели 10/700 muted, число 16/800 ink).
// Активная — заливка brand (день недели #d8ecff, число белый).

interface DatePillProps {
  weekday: string;
  day: string;
  active?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  style?: object;
}

export function DatePill({
  weekday,
  day,
  active,
  disabled,
  onPress,
  style,
}: DatePillProps) {
  const { colors } = useTheme();
  const content = (
    <View
      style={[
        {
          width: 46,
          height: 58,
          borderRadius: 17,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: active ? colors.brand : colors.surface,
          borderWidth: active ? 0 : 1,
          borderColor: colors.line,
          opacity: disabled ? 0.45 : 1,
        },
        style,
      ]}
    >
      <Text
        style={{
          color: active ? "#d8ecff" : colors.inkMuted,
          fontSize: 10,
          lineHeight: 14,
          fontWeight: "700",
        }}
      >
        {weekday}
      </Text>
      <Text
        style={{
          color: active ? "#ffffff" : colors.ink,
          fontSize: 16,
          lineHeight: 21,
          fontWeight: "800",
          marginTop: 3,
        }}
      >
        {day}
      </Text>
    </View>
  );
  if (!onPress || disabled) return content;
  return <PressableScale onPress={onPress}>{content}</PressableScale>;
}
