import React, { useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';

import { api } from '../api/client';
import { colors, formatDateTime, formatMoney, rideStatusMeta, Ride, stripPostcodes } from '../theme';
import { Button, Card, Chip, Field, styles as ui } from '../ui';

const POINT_TITLES: Record<string, string> = {
  start: 'Откуда',
  waypoint: 'Промежуточная точка',
  end: 'Куда',
};

function fmtDuration(min?: number | null) {
  if (!min) return '—';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h} ч ${m} мин` : `${m} мин`;
}

function parsePrice(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const num = Number(trimmed.replace(',', '.'));
  return Number.isFinite(num) && num >= 0 ? num : NaN;
}

export default function RideDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const ride: Ride | undefined = route.params?.ride;

  const [price, setPrice] = useState<number | null>(ride?.price != null ? Number(ride.price) : null);
  const [priceText, setPriceText] = useState(ride?.price != null ? String(ride.price) : '');
  const [priceDirty, setPriceDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  if (!ride) {
    return (
      <SafeAreaView style={ui.screen} edges={['top']}>
        <View style={ui.screenContent}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Text style={styles.back}>← Назад</Text>
          </TouchableOpacity>
          <Text style={styles.error}>Маршрут не найден</Text>
        </View>
      </SafeAreaView>
    );
  }

  const meta = rideStatusMeta[ride.status] || rideStatusMeta.completed;
  const editable = ride.status !== 'cancelled';
  const parsed = parsePrice(priceText);
  const priceInvalid = parsed !== null && Number.isNaN(parsed);

  const savePrice = async (): Promise<number | null | undefined> => {
    if (priceInvalid) {
      setError('Введите корректную сумму');
      return undefined;
    }
    setError('');
    setSaved('');
    setBusy(true);
    try {
      await api(`/rides/${ride.id}`, { method: 'PATCH', body: { price: parsed } });
      setPrice(parsed);
      setPriceDirty(false);
      setSaved('Цена сохранена');
      return parsed;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить цену');
      return undefined;
    } finally {
      setBusy(false);
    }
  };

  const finish = async (status: 'completed' | 'cancelled') => {
    if (busy) return;
    if (status === 'completed' && priceInvalid) {
      setError('Введите корректную сумму');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const body: Record<string, unknown> = { status };
      if (status === 'completed') {
        body.price = parsed;
      }
      await api(`/rides/${ride.id}/finish`, { method: 'POST', body });
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить рейс');
      setBusy(false);
    }
  };

  const callClient = () => {
    if (!ride.client_phone) return;
    const phone = ride.client_phone.replace(/[^\d+]/g, '');
    if (phone) Linking.openURL(`tel:${phone}`).catch(() => {});
  };

  const changePrice = (text: string) => {
    setPriceText(text);
    setPriceDirty(true);
    setSaved('');
  };

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <KeyboardAwareScrollView contentContainerStyle={ui.screenContent} keyboardShouldPersistTaps="handled" enableOnAndroid extraScrollHeight={16}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.back}>← Мои маршруты</Text>
        </TouchableOpacity>

        <Card>
          <View style={styles.topRow}>
            <Chip label={meta.label} color={meta.color} bg={meta.bg} />
            <Text style={styles.price}>{price != null ? formatMoney(price) : '—'}</Text>
          </View>
          <View style={styles.factRow}>
            <View style={styles.fact}>
              <Text style={styles.factValue}>{ride.distance_km ? `${ride.distance_km} км` : '—'}</Text>
              <Text style={styles.factLabel}>расстояние</Text>
            </View>
            <View style={styles.fact}>
              <Text style={styles.factValue}>{fmtDuration(ride.duration_min)}</Text>
              <Text style={styles.factLabel}>в пути</Text>
            </View>
            <View style={styles.fact}>
              <Text style={styles.factValue} numberOfLines={1}>{ride.truck_label || '—'}</Text>
              <Text style={styles.factLabel}>эвакуатор</Text>
            </View>
          </View>
        </Card>

        {editable && !confirming ? (
          <>
            <Text style={styles.sectionTitle}>Цена рейса</Text>
            <Card>
              <Field
                label="Итоговая сумма, ₽"
                value={priceText}
                onChangeText={changePrice}
                placeholder="Не указана"
                keyboardType="decimal-pad"
              />
              {priceInvalid ? <Text style={styles.error}>Введите корректную сумму</Text> : null}
              {saved ? <Text style={styles.saved}>{saved}</Text> : null}
              {priceDirty && !priceInvalid ? (
                <Button title={busy ? 'Сохраняем…' : 'Сохранить цену'} onPress={() => savePrice()} disabled={busy} />
              ) : null}
            </Card>
          </>
        ) : null}

        <Text style={styles.sectionTitle}>Маршрут</Text>
        <Card>
          {(ride.points || []).map((point, idx) => (
            <View key={idx} style={styles.pointRow}>
              <View style={[
                styles.dot,
                point.kind === 'start' && { backgroundColor: colors.success },
                point.kind === 'end' && { backgroundColor: colors.danger },
              ]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.pointKind}>{POINT_TITLES[point.kind] || 'Точка'}</Text>
                <Text style={styles.pointAddress}>{stripPostcodes(point.address)}</Text>
              </View>
            </View>
          ))}
        </Card>

        <Text style={styles.sectionTitle}>Клиент</Text>
        <Card>
          {ride.client_name ? (
            <View style={styles.lineRow}>
              <Text style={styles.lineLabel}>Имя</Text>
              <Text style={styles.lineValue}>{ride.client_name}</Text>
            </View>
          ) : null}
          {ride.client_phone ? (
            <TouchableOpacity style={styles.lineRow} onPress={callClient}>
              <Text style={styles.lineLabel}>Телефон</Text>
              <Text style={[styles.lineValue, { color: colors.brand }]}>{ride.client_phone}</Text>
            </TouchableOpacity>
          ) : null}
          {ride.client_car ? (
            <View style={styles.lineRow}>
              <Text style={styles.lineLabel}>Авто</Text>
              <Text style={styles.lineValue}>{ride.client_car}</Text>
            </View>
          ) : null}
          {!ride.client_name && !ride.client_phone && !ride.client_car ? (
            <Text style={styles.empty}>Клиент не указан</Text>
          ) : null}
        </Card>

        <Text style={styles.sectionTitle}>Детали</Text>
        <Card>
          <View style={styles.lineRow}>
            <Text style={styles.lineLabel}>Начат</Text>
            <Text style={styles.lineValue}>{formatDateTime(ride.started_at)}</Text>
          </View>
          {ride.finished_at ? (
            <View style={styles.lineRow}>
              <Text style={styles.lineLabel}>Завершён</Text>
              <Text style={styles.lineValue}>{formatDateTime(ride.finished_at)}</Text>
            </View>
          ) : null}
          {ride.driver_name ? (
            <View style={styles.lineRow}>
              <Text style={styles.lineLabel}>Водитель</Text>
              <Text style={styles.lineValue}>{ride.driver_name}</Text>
            </View>
          ) : null}
          {ride.comment ? (
            <View style={{ marginTop: 8 }}>
              <Text style={styles.lineLabel}>Комментарий</Text>
              <Text style={styles.comment}>{ride.comment}</Text>
            </View>
          ) : null}
        </Card>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {ride.status === 'active' && !confirming ? (
          <View style={styles.actions}>
            <Button title="Завершить рейс" color={colors.success} onPress={() => setConfirming(true)} disabled={busy} style={{ flex: 1 }} />
            <Button title="Отмена" color={colors.dangerBg} textColor={colors.danger} onPress={() => finish('cancelled')} disabled={busy} style={{ flex: 0.45 }} />
          </View>
        ) : null}

        {ride.status === 'active' && confirming ? (
          <>
            <Text style={styles.sectionTitle}>Завершение рейса</Text>
            <Card>
              <Text style={styles.confirmHint}>Проверьте итоговую сумму — по факту она может отличаться от расчётной</Text>
              <Field
                label="Итоговая сумма, ₽"
                value={priceText}
                onChangeText={changePrice}
                placeholder="Без суммы"
                keyboardType="decimal-pad"
              />
              {priceInvalid ? <Text style={styles.error}>Введите корректную сумму</Text> : null}
              <View style={styles.actions}>
                <Button title={busy ? 'Завершаем…' : 'Подтвердить'} color={colors.success} onPress={() => finish('completed')} disabled={busy || priceInvalid} style={{ flex: 1 }} />
                <Button title="Назад" color={colors.line} textColor={colors.soft} onPress={() => setConfirming(false)} disabled={busy} style={{ flex: 0.5 }} />
              </View>
            </Card>
          </>
        ) : null}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  back: { fontSize: 14, fontWeight: '600', color: colors.brand, marginBottom: 12 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.soft, marginTop: 16, marginBottom: 8 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  price: { fontSize: 22, fontWeight: '800', color: colors.success },
  factRow: { flexDirection: 'row', marginTop: 14 },
  fact: { flex: 1 },
  factValue: { fontSize: 15, fontWeight: '800', color: colors.ink },
  factLabel: { fontSize: 10, color: colors.muted, marginTop: 2 },
  pointRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 10 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand, marginRight: 10, marginTop: 4 },
  pointKind: { fontSize: 11, fontWeight: '600', color: colors.muted },
  pointAddress: { fontSize: 13, color: colors.ink, marginTop: 1 },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  lineLabel: { fontSize: 13, color: colors.muted },
  lineValue: { fontSize: 13, fontWeight: '600', color: colors.ink, marginLeft: 12, flexShrink: 1, textAlign: 'right' },
  comment: { fontSize: 13, color: colors.ink, marginTop: 4, lineHeight: 19 },
  empty: { fontSize: 13, color: colors.faint },
  error: { marginTop: 12, fontSize: 13, color: colors.danger, textAlign: 'center' },
  saved: { marginTop: -6, marginBottom: 8, fontSize: 12, color: colors.success },
  confirmHint: { fontSize: 13, color: colors.muted, lineHeight: 19, marginBottom: 12 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
});
