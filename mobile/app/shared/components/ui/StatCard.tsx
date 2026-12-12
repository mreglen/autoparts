import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";
import { PressableScale } from "./motion";

// Stat-карточка по Ops-макету: белая r17 с обводкой #dce4ec,
// значение 20/800 (цвет задаётся tone), подпись 10.5/500 muted.
// В макете три такие карточки в ряд через 8px.

interface StatCardProps {
  value: string;
  label: string;
  tone?: "ink" | "brand" | "success" | "warning" | "danger" | "accent";
  onPress?: () => void;
  style?: object;
}

export function StatCard({
  value,
  label,
  tone = "ink",
  onPress,
  style,
}: StatCardProps) {
  const { colors } = useTheme();
  const tones: Record<string, string> = {
    ink: colors.ink,
    brand: colors.brand,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
    accent: colors.accent,
  };
  const content = (
    <View
      style={[
        {
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 17,
          paddingHorizontal: 12,
          paddingVertical: 10,
          minHeight: 70,
        },
        style,
      ]}
    >
      <Text
        style={{
          color: tones[tone],
          fontSize: 20,
          lineHeight: 26,
          fontWeight: "800",
        }}
        numberOfLines={1}
      >
        {value}
      </Text>
      <Text
        style={{
          color: colors.inkMuted,
          fontSize: 10.5,
          lineHeight: 15,
          marginTop: 4,
          fontWeight: "500",
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
  if (!onPress) return content;
  return <PressableScale onPress={onPress}>{content}</PressableScale>;
}
