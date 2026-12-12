import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';

import { api } from '../api/client';
import { colors, formatMoney } from '../theme';
import { Button, Card, Field, styles as ui } from '../ui';

type Point = {
  address: string;
  lat?: number;
  lon?: number;
  kind: 'start' | 'waypoint' | 'end';
};

type Suggestion = { address: string; lat: number; lon: number };

const POINT_TITLES: Record<string, string> = {
  start: 'Откуда',
  waypoint: 'Промежуточная точка',
  end: 'Куда',
};

export default function NewRideScreen() {
  const navigation = useNavigation<any>();
  const [points, setPoints] = useState<Point[]>([
    { address: '', kind: 'start' },
    { address: '', kind: 'end' },
  ]);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientCar, setClientCar] = useState('');
  const [comment, setComment] = useState('');
  const [tariff, setTariff] = useState<number | null>(null);
  const [route, setRoute] = useState<{ distance_km: number; duration_min: number } | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [suggestions, setSuggestions] = useState<{ idx: number; items: Suggestion[] } | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    api<{ tariff_per_km?: number | string }>('/company')
      .then((c) => setTariff(c.tariff_per_km ? Number(c.tariff_per_km) : null))
      .catch(() => {});
  }, []);

  const updatePoint = (idx: number, address: string) => {
    setPoints((prev) => prev.map((p, i) => (i === idx ? { ...p, address, lat: undefined, lon: undefined } : p)));
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (address.trim().length < 3) {
      setSuggestions(null);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      try {
        const items = await api<Suggestion[]>(`/geo/suggest?q=${encodeURIComponent(address.trim())}&limit=4`);
        setSuggestions({ idx, items: items || [] });
      } catch {
        setSuggestions(null);
      }
    }, 450);
  };

  const pickSuggestion = (item: Suggestion) => {
    if (!suggestions) return;
    setPoints((prev) => prev.map((p, i) => (i === suggestions.idx ? { ...p, address: item.address, lat: item.lat, lon: item.lon } : p)));
    setSuggestions(null);
  };

  const addWaypoint = () => {
    if (points.filter((p) => p.kind === 'waypoint').length >= 4) return;
    setPoints((prev) => {
      const next = [...prev];
      next.splice(next.length - 1, 0, { address: '', kind: 'waypoint' });
      return next;
    });
  };

  const removeWaypoint = (idx: number) => {
    setPoints((prev) => prev.filter((_, i) => i !== idx));
  };

  const geoPoints = points.filter((p) => p.lat != null && p.lon != null);

  const calcRoute = useCallback(async () => {
    if (geoPoints.length < 2) {
      setRoute(null);
      return;
    }
    setRouteLoading(true);
    try {
      const res = await api<{ distance_km: number | string; duration_min: number }>('/geo/route', {
        method: 'POST',
        body: { points: geoPoints },
      });
      setRoute({ distance_km: Number(res.distance_km), duration_min: res.duration_min });
    } catch {
      setRoute(null);
    } finally {
      setRouteLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(geoPoints)]);

  useEffect(() => {
    calcRoute();
  }, [calcRoute]);

  const price = route && tariff ? Math.round(route.distance_km * tariff * 100) / 100 : null;

  const canSave =
    points[0].address.trim().length > 2 && points[points.length - 1].address.trim().length > 2 && !saving;

  const save = async () => {
    if (!canSave) return;
    setError('');
    setSaving(true);
    try {
      await api('/rides', {
        method: 'POST',
        body: {
          points: points.map((p) => ({ address: p.address.trim(), lat: p.lat, lon: p.lon, kind: p.kind })),
          client_name: clientName.trim() || null,
          client_phone: clientPhone.trim() || null,
          client_car: clientCar.trim() || null,
          comment: comment.trim() || null,
          distance_km: route ? route.distance_km : null,
          duration_min: route ? route.duration_min : null,
          price,
        },
      });
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось начать рейс');
      setSaving(false);
    }
  };

  const fmtDuration = (min: number) => {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h > 0 ? `${h} ч ${m} мин` : `${m} мин`;
  };

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView contentContainerStyle={ui.screenContent} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Новый маршрут</Text>

        <Card>
          {points.map((point, idx) => (
            <View key={idx} style={{ marginBottom: 4 }}>
              <View style={styles.pointHeader}>
                <View style={[styles.dot, point.kind === 'start' && { backgroundColor: colors.success }, point.kind === 'end' && { backgroundColor: colors.danger }]} />
                <Text style={styles.pointTitle}>{POINT_TITLES[point.kind]}</Text>
                {point.kind === 'waypoint' ? (
                  <TouchableOpacity onPress={() => removeWaypoint(idx)}>
                    <Text style={styles.remove}>убрать</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Field
                value={point.address}
                onChangeText={(text) => updatePoint(idx, text)}
                placeholder="Адрес…"
              />
              {suggestions && suggestions.idx === idx && suggestions.items.length > 0 ? (
                <View style={styles.suggestBox}>
                  {suggestions.items.map((item, sIdx) => (
                    <TouchableOpacity key={sIdx} onPress={() => pickSuggestion(item)} style={styles.suggestItem}>
                      <Text numberOfLines={2} style={styles.suggestText}>{item.address}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </View>
          ))}
          <TouchableOpacity onPress={addWaypoint} style={styles.addWp}>
            <Text style={styles.addWpText}>+ Промежуточная точка</Text>
          </TouchableOpacity>
        </Card>

        <Text style={styles.sectionTitle}>Клиент</Text>
        <Card>
          <Field label="Имя" value={clientName} onChangeText={setClientName} placeholder="Иван" />
          <Field label="Телефон" value={clientPhone} onChangeText={setClientPhone} placeholder="+7 900 000-00-00" keyboardType="phone-pad" />
          <Field label="Авто клиента" value={clientCar} onChangeText={setClientCar} placeholder="Kia Rio, А001АА77" />
        </Card>

        <Text style={styles.sectionTitle}>Расчёт</Text>
        <Card>
          {route ? (
            <View style={styles.calcRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.calcValue}>~{route.distance_km} км</Text>
                <Text style={styles.calcLabel}>расстояние</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.calcValue}>{fmtDuration(route.duration_min)}</Text>
                <Text style={styles.calcLabel}>в пути</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.calcValue, { color: colors.success }]}>{price != null ? formatMoney(price) : '—'}</Text>
                <Text style={styles.calcLabel}>{tariff ? `по тарифу ${formatMoney(tariff)}/км` : 'тариф не задан'}</Text>
              </View>
            </View>
          ) : (
            <Text style={styles.calcHint}>
              {routeLoading ? 'Считаем маршрут…' : 'Выберите адреса из подсказок — посчитаем расстояние, время и стоимость'}
            </Text>
          )}
        </Card>

        <Text style={styles.sectionTitle}>Комментарий</Text>
        <Card>
          <Field value={comment} onChangeText={setComment} placeholder="Например: машина заблокирована во дворе" />
        </Card>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Button title={saving ? 'Начинаем…' : 'Начать рейс'} onPress={save} disabled={!canSave} style={{ marginTop: 12 }} />
        <Button title="Отмена" color={colors.line} textColor={colors.soft} onPress={() => navigation.goBack()} style={{ marginTop: 8 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '800', color: colors.ink, marginBottom: 14 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.soft, marginTop: 16, marginBottom: 8 },
  pointHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, marginTop: 4 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand, marginRight: 8 },
  pointTitle: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.soft },
  remove: { fontSize: 12, color: colors.danger },
  suggestBox: {
    marginTop: -8, marginBottom: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.white, overflow: 'hidden',
  },
  suggestItem: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  suggestText: { fontSize: 13, color: colors.ink },
  addWp: { paddingVertical: 8, alignItems: 'center' },
  addWpText: { fontSize: 14, fontWeight: '600', color: colors.brand },
  calcRow: { flexDirection: 'row' },
  calcValue: { fontSize: 17, fontWeight: '800', color: colors.ink },
  calcLabel: { fontSize: 10, color: colors.muted, marginTop: 2 },
  calcHint: { fontSize: 13, color: colors.muted, lineHeight: 19 },
  error: { marginTop: 12, fontSize: 13, color: colors.danger, textAlign: 'center' },
});
