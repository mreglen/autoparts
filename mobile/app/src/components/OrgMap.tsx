import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { MapPin } from "lucide-react-native";

import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "./ui";

/** Карта OpenStreetMap с одним ярким маркером — без API-ключей.
 *  Leaflet + OSM-тайлы: чистый вид без ссылок-подвала embed-iframe.
 *  Используется в карточке автосервиса.
 *  Зависит от CDN (unpkg + tile.osm.org): при недоступности показывает
 *  заглушку вместо белого прямоугольника — сигнал идёт через postMessage. */

const MAP_LOAD_TIMEOUT_MS = 12_000;

interface OrgMapProps {
  latitude: number;
  longitude: number;
  height?: number;
}

export function OrgMap({ latitude, longitude, height = 220 }: OrgMapProps) {
  const { colors } = useTheme();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const html = useMemo(() => {
    const lat = latitude;
    const lon = longitude;
    return `<!DOCTYPE html>
<html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<style>
  html,body,#map{margin:0;padding:0;height:100%;width:100%;background:#eef1f4}
  .leaflet-control-attribution{font-size:8px !important;line-height:1.2;background:rgba(255,255,255,.55)!important;padding:0 3px;color:#888}
  .leaflet-control-attribution a{color:#888;text-decoration:none}
  .sg-pin-wrap{position:relative;width:36px;height:46px}
  .sg-pin-pulse{position:absolute;left:50%;bottom:2px;width:26px;height:10px;margin-left:-13px;border-radius:50%;background:rgba(255,59,48,.30);animation:sgpulse 1.8s ease-out infinite}
  .sg-pin{position:absolute;left:50%;top:0;width:26px;height:26px;margin-left:-13px;border-radius:50% 50% 50% 0;background:#ff3b30;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.45);transform:rotate(-45deg)}
  .sg-pin-dot{position:absolute;left:50%;top:7px;width:8px;height:8px;margin-left:-4px;border-radius:50%;background:#fff}
  @keyframes sgpulse{0%{transform:scale(.6);opacity:1}100%{transform:scale(1.6);opacity:0}}
</style>
</head>
<body>
<div id="map"></div>
<script>
  var sgNotify = function(m){ try { window.ReactNativeWebView.postMessage(m); } catch(e){} };
  window.onerror = function(){ sgNotify('map:error'); };
</script>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" onerror="sgNotify('map:error')"></script>
<script>
  try {
    var map = L.map('map', {
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      touchZoom: true,
      dragging: true,
      keyboard: false,
      zoomSnap: 0.5
    }).setView([${lat}, ${lon}], 16);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19
    }).addTo(map);
    var icon = L.divIcon({
      className: '',
      html: '<div class="sg-pin-wrap"><div class="sg-pin-pulse"></div><div class="sg-pin"></div><div class="sg-pin-dot"></div></div>',
      iconSize: [36, 46],
      iconAnchor: [18, 44]
    });
    L.marker([${lat}, ${lon}], { icon: icon, interactive: false }).addTo(map);
    // WebView иногда отдаёт карту до финального layout — центр «уезжает».
    // Пересчитываем размер и повторно центрируем на координате.
    var recenter = function(){
      map.invalidateSize(false);
      map.setView([${lat}, ${lon}], 16, { animate: false });
    };
    window.addEventListener('load', function(){ setTimeout(recenter, 60); setTimeout(recenter, 400); });
    document.addEventListener('resize', recenter);
    sgNotify('map:ready');
  } catch (e) {
    sgNotify('map:error');
  }
</script>
</body></html>`;
  }, [latitude, longitude]);

  useEffect(() => {
    if (ready || failed) return undefined;
    const timer = setTimeout(() => setFailed(true), MAP_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready, failed]);

  if (failed) {
    return (
      <View
        style={{
          height,
          borderRadius: 17,
          overflow: "hidden",
          borderWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.surfaceMuted,
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
        }}
      >
        <MapPin size={22} color={colors.inkFaint} />
        <Text style={{ color: colors.inkMuted, fontSize: 12 }}>
          Карта временно недоступна
        </Text>
      </View>
    );
  }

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
        source={{ html }}
        style={{ flex: 1, backgroundColor: "transparent" }}
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        originWhitelist={["*"]}
        startInLoadingState
        onMessage={(event) => {
          const message = event.nativeEvent.data;
          if (message === "map:ready") setReady(true);
          else if (message === "map:error") setFailed(true);
        }}
        onError={() => setFailed(true)}
      />
    </View>
  );
}
