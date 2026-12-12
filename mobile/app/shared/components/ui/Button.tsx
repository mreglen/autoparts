import type { ReactNode } from "react";
import { ActivityIndicator, View } from "react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";
import { PressableScale } from "./motion";

// Спецификация Penpot «Final direction · Components»:
// h=48, radius=24 (pill), текст 15/700; primary #1366d6, CTA #f97316,
// secondary — белый с border 1px #dce4ec и текстом ink.

type ButtonVariant = "primary" | "cta" | "secondary" | "danger" | "ghost";

interface ButtonProps {
  title?: string;
  children?: ReactNode;
  onPress?: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  className?: string;
  style?: object;
  /** Компактный размер для тулбаров и строк. */
  compact?: boolean;
  /** Растянуть на всю ширину. */
  fullWidth?: boolean;
}

export function Button({
  title,
  children,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  icon,
  className = "",
  style,
  compact = false,
  fullWidth = true,
}: ButtonProps) {
  const { colors } = useTheme();
  const inactive = disabled || loading;

  const palette: Record<
    ButtonVariant,
    { bg: string; fg: string; border?: string }
  > = {
    primary: { bg: colors.brand, fg: "#ffffff" },
    cta: { bg: colors.accent, fg: "#ffffff" },
    secondary: { bg: colors.surface, fg: colors.ink, border: colors.line },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    ghost: { bg: "transparent", fg: colors.brand },
  };
  const tone = palette[variant];

  const content = (
    <View
      className={`flex-row items-center justify-center gap-2 ${
        compact ? "px-4 py-2" : "px-5 py-3"
      } ${fullWidth ? "self-stretch" : "self-start"} ${className}`}
      style={[
        {
          backgroundColor: tone.bg,
          borderWidth: tone.border ? 1 : 0,
          borderColor: tone.border,
          borderRadius: 999,
          minHeight: compact ? 36 : 48,
          opacity: inactive ? 0.55 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={tone.fg} /> : icon}
      {typeof children === "string" || title ? (
        <Text
          className={compact ? "text-sm font-bold" : "font-bold"}
          style={[
            { color: tone.fg, fontSize: compact ? 13 : 15, lineHeight: 20 },
          ]}
        >
          {children ?? title}
        </Text>
      ) : (
        children
      )}
    </View>
  );

  if (inactive) return content;
  return <PressableScale onPress={onPress}>{content}</PressableScale>;
}
