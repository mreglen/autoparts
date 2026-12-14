import React, { useCallback, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';

import { api } from '../api/client';
import { clientKeyOf, colors, EvakClient, formatDateLong, formatMoney, rideStatusMeta, routeSummary, Ride } from '../theme';
import { Card, Chip, Empty, styles as ui } from '../ui';
import { clientTitle } from './ClientsScreen';

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export default function ClientDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const client: EvakClient | undefined = route.params?.client;
  const [rides, setRides] = useState<Ride[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!client) return;
    try {
      const data = await api<Ride[]>('/rides?period=all&limit=500');
      setRides((data || []).filter((ride) => clientKeyOf(ride) === client.key));
    } catch {
      // не стираем данные при ошибке сети
    }
  }, [client]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (!client) {
    return (
      <SafeAreaView style={ui.screen} edges={['top']}>
        <View style={ui.screenContent}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Text style={styles.back}>← Назад</Text>
          </TouchableOpacity>
          <Text style={styles.error}>Клиент не найден</Text>
        </View>
      </SafeAreaView>
    );
  }

  const total = rides.reduce((sum, ride) => sum + (ride.status === 'completed' ? Number(ride.price || 0) : 0), 0);
  const completed = rides.filter((ride) => ride.status === 'completed').length;
  const avg = completed > 0 ? Math.round(total / completed) : 0;

  const callClient = () => {
    if (!client.phone) return;
    const phone = client.phone.replace(/[^\d+]/g, '');
    if (phone) Linking.openURL(`tel:${phone}`).catch(() => {});
  };

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={ui.screenContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} />}
      >
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.back}>← Клиенты</Text>
        </TouchableOpacity>

        <Card style={{ alignItems: 'center', paddingVertical: 20 }}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{clientTitle(client).trim().charAt(0).toUpperCase() || '?'}</Text>
          </View>
          <Text style={styles.name}>{clientTitle(client)}</Text>
          {client.phone ? (
            <TouchableOpacity onPress={callClient}>
              <Text style={styles.phone}>{client.phone}</Text>
            </TouchableOpacity>
          ) : null}
          {client.car ? <Text style={styles.car}>{client.car}</Text> : null}
        </Card>

        <Card style={{ marginTop: 12 }}>
          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{rides.length}</Text>
              <Text style={styles.statLabel}>{plural(rides.length, 'рейс', 'рейса', 'рейсов')}</Text>
            </View>
            <View style={styles.stat}>
              <Text style={[styles.statValue, { color: colors.success }]}>{formatMoney(total)}</Text>
              <Text style={styles.statLabel}>выручка</Text>
            </View>
            <View style={styles.stat}>
              <Text style={[styles.statValue, { color: colors.brand }]}>{avg ? formatMoney(avg) : '—'}</Text>
              <Text style={styles.statLabel}>средний чек</Text>
            </View>
          </View>
        </Card>

        <Text style={styles.sectionTitle}>История рейсов</Text>
        {rides.length === 0 ? (
          <Empty text="Рейсов не найдено" />
        ) : (
          rides.map((ride) => {
            const meta = rideStatusMeta[ride.status] || rideStatusMeta.completed;
            return (
              <TouchableOpacity key={ride.id} activeOpacity={0.8} onPress={() => navigation.navigate('RideDetail', { ride })}>
                <Card style={{ marginBottom: 8, paddingVertical: 12 }}>
                  <View style={styles.rideTop}>
                    <Chip label={meta.label} color={meta.color} bg={meta.bg} />
                    <Text style={styles.ridePrice}>{formatMoney(ride.price)}</Text>
                  </View>
                  <Text style={styles.rideRoute} numberOfLines={1}>{routeSummary(ride.points)}</Text>
                  <Text style={styles.rideDate}>
                    {formatDateLong(ride.started_at)}{ride.distance_km ? ` · ${ride.distance_km} км` : ''}
                  </Text>
                </Card>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  back: { fontSize: 14, fontWeight: '600', color: colors.brand, marginBottom: 12 },
  error: { marginTop: 12, fontSize: 13, color: colors.danger, textAlign: 'center' },
  avatar: {
    width: 64, height: 64, borderRadius: 32, backgroundColor: colors.brandLight,
    alignItems: 'center', justifyContent: 'center', marginBottom: 10,
  },
  avatarText: { fontSize: 26, fontWeight: '800', color: colors.brand },
  name: { fontSize: 20, fontWeight: '800', color: colors.ink },
  phone: { fontSize: 15, fontWeight: '700', color: colors.brand, marginTop: 6 },
  car: { fontSize: 12, color: colors.muted, marginTop: 4 },
  statsRow: { flexDirection: 'row' },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 15, fontWeight: '800', color: colors.ink },
  statLabel: { fontSize: 10, color: colors.muted, marginTop: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.soft, marginTop: 16, marginBottom: 8 },
  rideTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ridePrice: { fontSize: 14, fontWeight: '800', color: colors.success },
  rideRoute: { fontSize: 13, fontWeight: '600', color: colors.ink, marginTop: 8 },
  rideDate: { fontSize: 10, color: colors.faint, marginTop: 4 },
});
