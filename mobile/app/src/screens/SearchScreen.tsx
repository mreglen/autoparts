import { useState } from "react";
import { View } from "react-native";
import { Search } from "lucide-react-native";

import { EmptyState, Screen, ScreenHeader, SearchField } from "../components/ui";
import { useTheme } from "../theme/useTheme";

/** Глобальный поиск — отдельный экран. Источники данных подключатся с разделами этапов 6+. */
export function SearchScreen() {
  const { colors } = useTheme();
  const [query, setQuery] = useState("");

  return (
    <Screen scroll={false}>
      <ScreenHeader title="Поиск" />
      <View className="mt-3">
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Клиент, авто, заказ-наряд, деталь…"
        />
      </View>
      <EmptyState
        icon={<Search size={30} color={colors.inkFaint} />}
        title="Поиск по разделам"
        subtitle="Поиск по разделам появится вместе с ними."
      />
    </Screen>
  );
}
