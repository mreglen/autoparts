import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";

// Status-badge по Penpot: h=24, radius=12, текст 10.5/700, padding-x 7–8.
// Варианты: success (готов), warning (запчасти), danger (долг), brand (новый), neutral.

type BadgeVariant = "success" | "warning" | "danger" | "brand" | "neutral";

interface BadgeProps {
  title: string;
  variant?: BadgeVariant;
  style?: object;
}

export function Badge({ title, variant = "neutral", style }: BadgeProps) {
  const { colors } = useTheme();
  const tones: Record<BadgeVariant, { bg: string; fg: string }> = {
    success: { bg: "#ecfdf5", fg: colors.success },
    warning: { bg: "#fffbeb", fg: colors.warning },
    danger: { bg: "#fef2f2", fg: colors.danger },
    brand: { bg: "#eff6ff", fg: colors.brand },
    neutral: { bg: colors.surfaceSubtle, fg: colors.inkMuted },
  };
  const tone = tones[variant];
  return (
    <View
      style={[
        {
          backgroundColor: tone.bg,
          borderRadius: 12,
          paddingHorizontal: 8,
          height: 24,
          alignItems: "center",
          justifyContent: "center",
          alignSelf: "flex-start",
        },
        style,
      ]}
    >
      <Text
        style={{
          color: tone.fg,
          fontSize: 10.5,
          lineHeight: 14,
          fontWeight: "700",
        }}
        numberOfLines={1}
      >
        {title}
      </Text>
    </View>
  );
}
