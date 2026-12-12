import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { radius, spacing } from "../../theme/tokens";

// Карточка по Penpot: белая, border 1px #dce4ec, radius 20 (hero — 24).
// Без теней — в макете плоский «структурный» стиль с обводкой.

interface CardProps {
  children: ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
  /** Внутренние отступы 16px; выключить для карточек-обёрток списков. */
  padded?: boolean;
  /** Радиус hero (24) для крупных акцентных карточек. */
  hero?: boolean;
}

export function Card({
  children,
  className,
  style,
  padded = true,
  hero = false,
}: CardProps) {
  const { colors } = useTheme();
  return (
    <View
      className={className}
      style={[
        {
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: hero ? radius.hero : radius.card,
          padding: padded ? spacing.cardInner : 0,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
