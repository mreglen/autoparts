import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { ChevronLeft } from "lucide-react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";

// Шапка детального/stack-экрана по Ops-макету:
// chevron-left 24px, заголовок 21/800, подзаголовок 12/400 muted,
// опциональная иконка-действие справа 24px.

interface DetailHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  /** Иконка-действие справа (lucide ReactNode ~24px). */
  actionIcon?: ReactNode;
  onActionPress?: () => void;
  actionAccessibilityLabel?: string;
  right?: ReactNode;
}

export function DetailHeader({
  title,
  subtitle,
  onBack,
  actionIcon,
  onActionPress,
  actionAccessibilityLabel,
  right,
}: DetailHeaderProps) {
  const { colors } = useTheme();
  return (
    <View className="flex-row items-start">
      {onBack ? (
        <Pressable
          onPress={onBack}
          accessibilityLabel="Назад"
          hitSlop={10}
          className="mr-3 mt-0.5 p-1"
        >
          <ChevronLeft size={24} color={colors.ink} />
        </Pressable>
      ) : null}
      <View className="min-w-0 flex-1">
        <Text
          style={{
            color: colors.ink,
            fontSize: 21,
            lineHeight: 26,
            fontWeight: "800",
          }}
          numberOfLines={2}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              color: colors.inkMuted,
              fontSize: 12,
              lineHeight: 15,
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
          className="ml-3 mt-0.5 p-1"
        >
          {actionIcon}
        </Pressable>
      ) : null}
    </View>
  );
}
