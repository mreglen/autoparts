import { Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery } from "@tanstack/react-query";

import { fetchNotificationFeed } from "@sg/shared/api/notifications";
import { useTheme } from "@sg/shared/theme/useTheme";

import type { RootStackParamList } from "../navigation/types";
import {
  Bell,
} from "lucide-react-native";
import { AppText as Text } from "@sg/shared/components/ui";

/** Колокольчик с числом непрочитанных — переход в ленту уведомлений. */
export function NotificationsBell() {
  const { colors } = useTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { data } = useQuery({
    queryKey: ["notifications-feed"],
    queryFn: () => fetchNotificationFeed(50),
    refetchInterval: 30_000,
  });
  const unread = data?.data?.unread_count ?? 0;

  return (
    <Pressable
      onPress={() => navigation.navigate("Notifications")}
      className="h-10 w-10 items-center justify-center rounded-full"
      style={{ backgroundColor: colors.surfaceSubtle }}
      hitSlop={8}
    >
      <Bell
        size={20}
        color={colors.inkMuted}
       />
      {unread > 0 ? (
        <View
          className="absolute -right-0.5 -top-0.5 h-4 min-w-[16px] items-center justify-center rounded-full px-1"
          style={{ backgroundColor: colors.danger }}
        >
          <Text className="text-[10px] font-bold" style={{ color: "#fff" }}>
            {unread > 99 ? "99+" : unread}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
