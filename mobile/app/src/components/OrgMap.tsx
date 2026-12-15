import { useMemo } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";

import { useTheme } from "../theme/useTheme";

/** Карта OpenStreetMap с одним маркером — без API-ключей, через официальный embed.
 *  Используется в карточке автосервиса. */

interface OrgMapProps {
  latitude: number;
  longitude: number;
  height?: number;
}

export function OrgMap({ latitude, longitude, height = 220 }: OrgMapProps) {
  const { colors } = useTheme();

  const uri = useMemo(() => {
    const d = 0.012;
    const bbox = [
      longitude - d,
      latitude - d,
      longitude + d,
      latitude + d,
    ].join("%2C");
    return (
      `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}` +
      `&layer=mapnik&marker=${latitude}%2C${longitude}`
    );
  }, [latitude, longitude]);

  return (
    <View
      style={{
        height,
        borderRadius: 17,
        overflow: "hidden",
        borderWidth: 1,
        borderColor: colors.line,
        backgroundColor: colors.surfaceMuted,
      }}
    >
      <WebView
        source={{ uri }}
        style={{ flex: 1, backgroundColor: "transparent" }}
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        startInLoadingState
      />
    </View>
  );
}
