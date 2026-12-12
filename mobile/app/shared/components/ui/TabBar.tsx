import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";

// Таб-бар по Penpot «System · Единая навигация · Ops v2»: белая полоса с
// верхней обводкой, pill-индикатор 48×4 над активной иконкой, иконки 20px,
// лейблы ~9px (active 800 brand / inactive 500 muted).

export function TabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={{
        flexDirection: "row",
        backgroundColor: colors.surface,
        borderTopWidth: 1,
        borderTopColor: colors.line,
        paddingBottom: insets.bottom,
      }}
    >
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        // Навигаторы скрывают запрещённые разделы через tabBarButton: () => null.
        if (options.tabBarButton && options.tabBarButton({ route } as never) === null) {
          return null;
        }
        const label = options.title ?? route.name;
        const focused = state.index === index;
        const color = focused ? colors.brand : colors.inkMuted;
        const icon = options.tabBarIcon?.({ focused, color, size: 20 });

        const onPress = () => {
          const event = navigation.emit({
            type: "tabPress",
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params as never);
          }
        };

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            style={{ flex: 1, alignItems: "center", paddingBottom: 6 }}
          >
            <View
              style={{
                width: 48,
                height: 4,
                borderRadius: 2,
                backgroundColor: focused ? colors.brand : "transparent",
                marginBottom: 6,
              }}
            />
            {icon}
            <Text
              style={{
                color,
                fontSize: 8.6,
                lineHeight: 12,
                marginTop: 3,
                fontWeight: focused ? "800" : "500",
              }}
              numberOfLines={1}
            >
              {typeof label === "string" ? label : route.name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
