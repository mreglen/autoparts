import type { ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";

// Секционный заголовок по Penpot: 17/800 ink Golos Text,
// опциональная подпись 12/400 muted и действие справа.

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  style?: object;
}

export function SectionHeader({
  title,
  subtitle,
  action,
  style,
}: SectionHeaderProps) {
  const { colors } = useTheme();
  return (
    <View
      className="mb-2 mt-5 flex-row items-end justify-between"
      style={style}
    >
      <View className="min-w-0 flex-1">
        <Text
          style={{
            color: colors.ink,
            fontSize: 17,
            lineHeight: 21,
            fontWeight: "800",
          }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            className="mt-0.5"
            style={{ color: colors.inkMuted, fontSize: 12, lineHeight: 15 }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {action ? <View className="ml-3">{action}</View> : null}
    </View>
  );
}
