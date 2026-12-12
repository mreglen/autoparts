import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

// Hero-карточка по Ops-макету: вертикальный градиент #0b4fb3 → #3b93f7,
// radius 24–26, без обводки. Тексты внутри белые / #d8ecff.
// Используется для «финансового героя», карточки авто, карточки организации,
// hero-блока логина.

interface HeroCardProps {
  children: ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  /** Радиус 26 для самых крупных героев (login, vehicle). */
  large?: boolean;
}

export function HeroCard({
  children,
  className,
  style,
  padded = true,
  large = false,
}: HeroCardProps) {
  return (
    <LinearGradient
      colors={["#0b4fb3", "#3b93f7"]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      className={className}
      style={[
        {
          borderRadius: large ? 26 : 24,
          padding: padded ? 20 : 0,
        },
        style,
      ]}
    >
      {children}
    </LinearGradient>
  );
}
