import type { ReactNode } from "react";
import { View } from "react-native";
import { ChevronRight } from "lucide-react-native";

import { useTheme } from "../../theme/useTheme";
import { radius } from "../../theme/tokens";
import { AppText as Text } from "./AppText";
import { PressableScale } from "./motion";

// Строка раздела/списка по Penpot «menu / Строка раздела»:
// белая карточка h≈64, radius 16, border 1px #dce4ec,
// опциональный icon bubble 40px, title 14.5/700 ink, subtitle 11.5/400 muted,
// chevron-right справа.

interface ListRowProps {
  title: string;
  subtitle?: string;
  right?: string;
  onPress?: () => void;
  destructive?: boolean;
  /** Иконка в brand-баббле слева (lucide node). */
  icon?: ReactNode;
  /** Кастомный контент справа вместо текста/chevron. */
  trailing?: ReactNode;
}

export function ListRow({
  title,
  subtitle,
  right,
  onPress,
  destructive,
  icon,
  trailing,
}: ListRowProps) {
  const { colors } = useTheme();
  const content = (
    <View
      className="flex-row items-center px-3 py-3"
      style={{
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: radius.row,
        minHeight: 64,
      }}
    >
      {icon ? <View className="mr-3">{icon}</View> : null}
      <View className="min-w-0 flex-1">
        <Text
          style={{
            color: destructive ? colors.danger : colors.ink,
            fontSize: 14.5,
            lineHeight: 18,
            fontWeight: "700",
          }}
          numberOfLines={1}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            className="mt-0.5"
            style={{ color: colors.inkMuted, fontSize: 11.5, lineHeight: 14 }}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? (
        <View className="ml-3">{trailing}</View>
      ) : right ? (
        <Text
          className="ml-3"
          style={{ color: colors.inkMuted, fontSize: 12, lineHeight: 15 }}
        >
          {right}
        </Text>
      ) : null}
      {onPress && !trailing ? (
        <ChevronRight
          size={20}
          color={colors.inkMuted}
          style={{ marginLeft: 6 }}
        />
      ) : null}
    </View>
  );
  if (!onPress) return content;
  return <PressableScale onPress={onPress}>{content}</PressableScale>;
}
