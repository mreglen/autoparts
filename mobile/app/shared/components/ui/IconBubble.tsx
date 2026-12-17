import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";

// Круглый баббл с иконкой по Penpot: ellipse 40–42px, fill #eff6ff,
// внутри stroke-иконка brand-цвета. Иконка передаётся готовым ReactNode
// (lucide-react-native, size ~20–22).

interface IconBubbleProps {
  children: React.ReactNode;
  size?: number;
  tone?: "brand" | "success" | "warning" | "danger" | "neutral";
  style?: object;
}

export function IconBubble({
  children,
  size = 40,
  tone = "brand",
  style,
}: IconBubbleProps) {
  const { colors } = useTheme();
  const tones: Record<string, string> = {
    brand: colors.brandSoft,
    success: colors.successSoft,
    warning: colors.warningSoft,
    danger: colors.dangerSoft,
    neutral: colors.surfaceSubtle,
  };
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tones[tone],
          alignItems: "center",
          justifyContent: "center",
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
