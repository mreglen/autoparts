import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";
import { SIDEBAR_WIDTH } from "../../utils/useIsTablet";

// Боковая навигация для планшета — заменяет нижний TabBar. Рендерится абсолютно
// поверх левого края навигатора, контент отодвинут через sceneContainerStyle.
// Пункты те же, что в нижнем таб-баре: иконка + лейбл, активный — brand.

export function SideBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        bottom: 0,
        width: SIDEBAR_WIDTH,
        backgroundColor: colors.surface,
        borderRightWidth: 1,
        borderRightColor: colors.line,
        paddingTop: insets.top + 12,
        paddingBottom: insets.bottom + 8,
        paddingHorizontal: 12,
      }}
    >
      <View style={{ paddingHorizontal: 10, paddingBottom: 14 }}>
        <Text
          style={{
            color: colors.brand,
            fontSize: 17,
            lineHeight: 22,
            fontWeight: "800",
          }}
        >
          Свой Гараж
        </Text>
        <Text
          style={{
            color: colors.inkFaint,
            fontSize: 11,
            lineHeight: 15,
            marginTop: 1,
          }}
        >
          Автосервис
        </Text>
      </View>

      <View style={{ gap: 2 }}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          // Навигаторы скрывают запрещённые разделы через tabBarButton: () => null.
          if (
            options.tabBarButton &&
            options.tabBarButton({ route } as never) === null
          ) {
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
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: 10,
                paddingHorizontal: 10,
                borderRadius: 12,
                backgroundColor: focused ? colors.brandSoft : "transparent",
              }}
            >
              {icon}
              <Text
                style={{
                  color: focused ? colors.brand : colors.ink,
                  fontSize: 13.5,
                  lineHeight: 18,
                  marginLeft: 10,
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
    </View>
  );
}
