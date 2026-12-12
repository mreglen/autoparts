import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";

// Прогресс-бар по Ops-макету: трек h6 r3 #dce4ec,
// активная часть brand (или accent) на ту же высоту.

interface ProgressBarProps {
  /** 0..1 */
  progress: number;
  tone?: "brand" | "accent" | "success" | "warning" | "danger";
  height?: number;
  style?: object;
}

export function ProgressBar({
  progress,
  tone = "brand",
  height = 6,
  style,
}: ProgressBarProps) {
  const { colors } = useTheme();
  const tones: Record<string, string> = {
    brand: colors.brand,
    accent: colors.accent,
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
  };
  const pct = Math.max(0, Math.min(1, progress));
  return (
    <View
      style={[
        {
          height,
          borderRadius: height / 2,
          backgroundColor: colors.line,
          overflow: "hidden",
        },
        style,
      ]}
    >
      <View
        style={{
          height,
          width: `${pct * 100}%`,
          borderRadius: height / 2,
          backgroundColor: tones[tone],
        }}
      />
    </View>
  );
}
