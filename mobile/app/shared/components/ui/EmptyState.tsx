import type { ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";
import { Button } from "./Button";
import { IconBubble } from "./IconBubble";

// Пустое состояние: крупный баббл с иконкой, заголовок 17/800,
// подпись 12.5/400 muted, опциональная CTA-кнопка.

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  actionTitle?: string;
  onAction?: () => void;
  style?: object;
}

export function EmptyState({
  icon,
  title,
  subtitle,
  actionTitle,
  onAction,
  style,
}: EmptyStateProps) {
  const { colors } = useTheme();
  return (
    <View className="items-center px-8 py-10" style={style}>
      {icon ? (
        <IconBubble size={64} style={{ marginBottom: 14 }}>
          {icon}
        </IconBubble>
      ) : null}
      <Text
        className="text-center"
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
          className="mt-1.5 text-center"
          style={{ color: colors.inkMuted, fontSize: 12.5, lineHeight: 17 }}
        >
          {subtitle}
        </Text>
      ) : null}
      {actionTitle && onAction ? (
        <View className="mt-5 self-stretch">
          <Button title={actionTitle} onPress={onAction} compact />
        </View>
      ) : null}
    </View>
  );
}
