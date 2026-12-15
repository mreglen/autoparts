import type { ReactNode } from "react";
import {
  RefreshControl,
  ScrollView,
  View,
  type ScrollViewProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTheme } from "../../theme/useTheme";
import { spacing } from "../../theme/tokens";

// Экран по Penpot: фон #f4f7fa (background), контентные отступы 20px по краям.
// Карточки белые поверх фона.

interface ScreenProps extends ScrollViewProps {
  children: ReactNode;
  scroll?: boolean;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  /** Белый фон вместо фирменного #f4f7fa (редкие случаи). */
  plain?: boolean;
}

export function Screen({
  children,
  scroll = true,
  contentContainerStyle,
  onRefresh,
  refreshing = false,
  plain = false,
  ...rest
}: ScreenProps) {
  const { colors } = useTheme();
  const body = scroll ? (
    <ScrollView
      className="flex-1"
      contentContainerStyle={[
        { padding: spacing.screenX, paddingBottom: 32 },
        contentContainerStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.brand}
          />
        ) : undefined
      }
      {...rest}
    >
      {children}
    </ScrollView>
  ) : (
    <View
      className="flex-1"
      style={[{ padding: spacing.screenX }, contentContainerStyle as object]}
    >
      {children}
    </View>
  );
  return (
    <SafeAreaView
      className="flex-1"
      style={{ backgroundColor: plain ? colors.surface : colors.background }}
      edges={["top", "left", "right"]}
    >
      {body}
    </SafeAreaView>
  );
}
