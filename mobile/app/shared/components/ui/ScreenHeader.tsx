import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";

// Шапка основного экрана по Ops-макету:
// заголовок 26/800 ink, подзаголовок 13/400 muted,
// справа голая иконка-действие 26px (lucide, цвет ink).
// Используется на таб-экранах (Сегодня, Записи, Заказы, Склад, Финансы, Ещё).

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  /** Иконка-действие справа (lucide ReactNode, size ~24–26). */
  actionIcon?: ReactNode;
  onActionPress?: () => void;
  actionAccessibilityLabel?: string;
  /** Дополнительный слот справа (несколько иконок/бейдж). */
  right?: ReactNode;
}

export function ScreenHeader({
  title,
  subtitle,
  actionIcon,
  onActionPress,
  actionAccessibilityLabel,
  right,
}: ScreenHeaderProps) {
  const { colors } = useTheme();
  return (
    <View className="flex-row items-start">
      <View className="min-w-0 flex-1">
        <Text
          style={{
            color: colors.ink,
            fontSize: 26,
            lineHeight: 33,
            fontWeight: "800",
          }}
          numberOfLines={1}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              color: colors.inkMuted,
              fontSize: 13,
              lineHeight: 16,
              marginTop: 2,
            }}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {!right && actionIcon ? (
        <Pressable
          onPress={onActionPress}
          accessibilityLabel={actionAccessibilityLabel}
          hitSlop={10}
          className="ml-3 mt-1 p-1"
        >
          {actionIcon}
        </Pressable>
      ) : null}
    </View>
  );
}
