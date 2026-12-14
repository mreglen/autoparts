import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { colors, EvakClient, formatDateTime, formatMoney, rideStatusMeta, routeSummary, Ride } from '../theme';
import { Button, Card, Chip, Empty, styles as ui } from '../ui';

type Dash = {
  revenue: string | number;
  expenses_total: string | number;
  profit: string | number;
  rides_count: number;
  active_count: number;
  active_rides: Ride[];
};

export default function HomeScreen() {
  const navigation = useNavigation<any>();
  const { user, signOut } = useAuth();
  const [dash, setDash] = useState<Dash | null>(null);
  const [recent, setRecent] = useState<Ride[]>([]);
  const [clients, setClients] = useState<EvakClient[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [dashData, ridesData, clientsData] = await Promise.all([
        api<Dash>('/dashboard?period=month'),
        api<Ride[]>('/rides?period=week&limit=3'),
        api<EvakClient[]>('/clients'),
      ]);
      setDash(dashData);
      setRecent((ridesData || []).filter((r) => r.status !== 'active').slice(0, 2));
      setClients(clientsData || []);
    } catch {
      // данные не стираем — офлайн не страшен
    }
  }, []);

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

  const activeRide = dash?.active_rides?.[0];

  const finishRide = async (status: 'completed' | 'cancelled') => {
    if (!activeRide) return;
    try {
      await api(`/rides/${activeRide.id}/finish`, { method: 'POST', body: { status } });
      await load();
    } catch {
      // ignore
    }
  };

  const firstName = user?.first_name || user?.username || 'Водитель';

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={ui.screenContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} />}
      >
        <View style={styles.headerRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(firstName[0] || 'В').toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.hello}>Привет, {firstName}!</Text>
            <Text style={styles.sub}>{user?.company_name || 'На линии'}</Text>
          </View>
          <TouchableOpacity onPress={signOut}>
            <Text style={styles.logout}>Выйти</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.sectionTitle}>Сегодня</Text>
        <View style={styles.statsRow}>
          {[
            [String(dash?.rides_count ?? '—'), 'рейсов', colors.brand],
            [dash ? formatMoney(dash.revenue) : '—', 'выручка', colors.success],
            [dash ? formatMoney(dash.expenses_total) : '—', 'расходы', colors.warning],
          ].map(([value, label, color]) => (
            <View key={String(label)} style={styles.statCard}>
              <Text style={[styles.statValue, { color: color as string }]} numberOfLines={1}>
                {value as string}
              </Text>
              <Text style={styles.statLabel}>{label as string}</Text>
            </View>
          ))}
        </View>

        {activeRide ? (
          <>
            <Text style={styles.sectionTitle}>Активный рейс</Text>
            <Card>
              <Chip label={rideStatusMeta.active.label} color={rideStatusMeta.active.color} bg={rideStatusMeta.active.bg} />
              <Text style={styles.rideRoute}>{routeSummary(activeRide.points)}</Text>
              <Text style={styles.rideClient}>
                {[activeRide.client_name, activeRide.client_car].filter(Boolean).join(' · ') || 'Клиент не указан'}
              </Text>
              <View style={styles.rideFooter}>
                <Text style={styles.ridePrice}>{formatMoney(activeRide.price)}</Text>
                <Text style={styles.rideMeta}>
                  {activeRide.distance_km ? `${activeRide.distance_km} км` : ''} · выехал {formatDateTime(activeRide.started_at)}
                </Text>
              </View>
              <View style={styles.rideActions}>
                <Button title="Завершить рейс" color={colors.success} onPress={() => finishRide('completed')} style={{ flex: 1 }} />
                <Button title="Отмена" color={colors.dangerBg} textColor={colors.danger} onPress={() => finishRide('cancelled')} style={{ flex: 0.45 }} />
              </View>
            </Card>
          </>
        ) : null}

        <Button
          title="+ Новый маршрут"
          onPress={() => navigation.navigate('NewRide')}
          style={{ marginTop: 20, paddingVertical: 20, borderRadius: 16 }}
        />

        {recent.length > 0 ? (
          <>
            <Text style={[styles.sectionTitle, { marginTop: 24 }]}>Последние рейсы</Text>
            {recent.map((ride) => (
              <TouchableOpacity key={ride.id} activeOpacity={0.8} onPress={() => navigation.navigate('RideDetail', { ride })}>
                <Card style={{ marginBottom: 10, paddingVertical: 12 }}>
                  <View style={styles.recentRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.recentRoute} numberOfLines={1}>{routeSummary(ride.points)}</Text>
                      <Text style={styles.recentDate}>{formatDateTime(ride.started_at)}</Text>
                    </View>
                    <Text style={styles.recentPrice}>{formatMoney(ride.price)}</Text>
                  </View>
                </Card>
              </TouchableOpacity>
            ))}
          </>
        ) : (
          !activeRide && <Empty text="Рейсов пока не было — начните первый маршрут" />
        )}

        <View style={styles.clientsHeader}>
          <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Клиенты</Text>
          <TouchableOpacity onPress={() => navigation.navigate('Clients')}>
            <Text style={styles.clientsAll}>Все →</Text>
          </TouchableOpacity>
        </View>
        {clients.length === 0 ? (
          <TouchableOpacity activeOpacity={0.8} onPress={() => navigation.navigate('Clients')}>
            <Card style={{ paddingVertical: 14 }}>
              <Text style={styles.clientsEmpty}>Клиенты появятся автоматически из ваших рейсов</Text>
            </Card>
          </TouchableOpacity>
        ) : (
          clients.slice(0, 3).map((client) => (
            <TouchableOpacity key={client.key} activeOpacity={0.8} onPress={() => navigation.navigate('ClientDetail', { client })}>
              <Card style={{ marginBottom: 8, paddingVertical: 12 }}>
                <View style={styles.clientRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.clientName} numberOfLines={1}>{client.name || client.phone || 'Без имени'}</Text>
                    <Text style={styles.clientSub} numberOfLines={1}>
                      {[client.phone, client.car].filter(Boolean).join(' · ') || '—'}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.clientTotal}>{formatMoney(client.total)}</Text>
                    <Text style={styles.clientCount}>{client.rides_count} рейс.</Text>
                  </View>
                </View>
              </Card>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  clientsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, marginBottom: 10 },
  clientsAll: { fontSize: 13, fontWeight: '700', color: colors.brand },
  clientsEmpty: { fontSize: 12, color: colors.faint, textAlign: 'center' },
  clientRow: { flexDirection: 'row', alignItems: 'center' },
  clientName: { fontSize: 13, fontWeight: '700', color: colors.ink },
  clientSub: { fontSize: 11, color: colors.muted, marginTop: 1 },
  clientTotal: { fontSize: 13, fontWeight: '800', color: colors.success, marginLeft: 8 },
  clientCount: { fontSize: 10, color: colors.faint, marginTop: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
  avatar: {
    width: 48, height: 48, borderRadius: 24, backgroundColor: colors.brandLight,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: 18, fontWeight: '700', color: colors.brand },
  hello: { fontSize: 20, fontWeight: '700', color: colors.ink },
  sub: { fontSize: 12, color: colors.success, marginTop: 1 },
  logout: { fontSize: 13, color: colors.faint, fontWeight: '600' },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.soft, marginBottom: 10 },
  statsRow: { flexDirection: 'row', gap: 8, marginBottom: 20 },
  statCard: {
    flex: 1, backgroundColor: colors.white, borderRadius: 14, borderWidth: 1, borderColor: colors.line,
    paddingVertical: 12, alignItems: 'center',
  },
  statValue: { fontSize: 16, fontWeight: '800' },
  statLabel: { fontSize: 11, color: colors.muted, marginTop: 2 },
  rideRoute: { fontSize: 14, fontWeight: '700', color: colors.ink, marginTop: 10 },
  rideClient: { fontSize: 12, color: colors.muted, marginTop: 4 },
  rideFooter: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 10 },
  ridePrice: { fontSize: 18, fontWeight: '800', color: colors.success },
  rideMeta: { fontSize: 11, color: colors.faint },
  rideActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  recentRow: { flexDirection: 'row', alignItems: 'center' },
  recentRoute: { fontSize: 13, fontWeight: '600', color: colors.ink },
  recentDate: { fontSize: 11, color: colors.faint, marginTop: 2 },
  recentPrice: { fontSize: 14, fontWeight: '700', color: colors.ink, marginLeft: 8 },
});
