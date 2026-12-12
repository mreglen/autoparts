import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";
import { PressableScale } from "./motion";

// Filter-chip по Penpot: h=30, radius=15 (pill).
// Active: fill #1366d6, белый текст 12/700.
// Inactive: fill #f8fafc, border 1px #dce4ec, текст #64748b 12/500.

interface ChipProps {
  title: string;
  active?: boolean;
  onPress?: () => void;
  style?: object;
}

export function Chip({ title, active, onPress, style }: ChipProps) {
  const { colors } = useTheme();
  const content = (
    <View
      style={[
        {
          height: 30,
          borderRadius: 15,
          paddingHorizontal: 12,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: active ? colors.brand : colors.surfaceMuted,
          borderWidth: active ? 0 : 1,
          borderColor: colors.line,
          alignSelf: "flex-start",
        },
        style,
      ]}
    >
      <Text
        style={{
          color: active ? "#ffffff" : colors.inkMuted,
          fontSize: 12,
          lineHeight: 16,
          fontWeight: active ? "700" : "500",
        }}
        numberOfLines={1}
      >
        {title}
      </Text>
    </View>
  );
  if (!onPress) return content;
  return <PressableScale onPress={onPress}>{content}</PressableScale>;
}
