import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { api } from '../api/client';
import { colors, formatDateTime, formatMoney, rideStatusMeta, routeSummary, Ride } from '../theme';
import { Card, Chip, DATE_FILTER_TITLES, DateFilterBar, dateFilterQuery, Empty, ScreenHeader, styles as ui } from '../ui';
import { Plus } from '../icons';

const FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'active', label: 'Активные' },
  { key: 'completed', label: 'Завершённые' },
];

export default function RidesScreen() {
  const navigation = useNavigation<any>();
  const [filter, setFilter] = useState('all');
  const [rides, setRides] = useState<Ride[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [dateFilter, setDateFilter] = useState('month');
  const [dateFrom, setDateFrom] = useState(() => new Date(Date.now() - 7 * 86400000));
  const [dateTo, setDateTo] = useState(() => new Date());

  const load = useCallback(async () => {
    try {
      const status = filter === 'all' ? '' : `&status=${filter}`;
      const data = await api<Ride[]>(`/rides?limit=200${status}${dateFilterQuery(dateFilter, dateFrom, dateTo)}`);
      setRides(data || []);
    } catch {
      // не стираем данные при ошибке сети
    }
  }, [filter, dateFilter, dateFrom, dateTo]);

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

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={ui.screenContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} />}
      >
        <ScreenHeader title="Мои маршруты" subtitle={DATE_FILTER_TITLES[dateFilter]} />

        <DateFilterBar
          filter={dateFilter}
          onFilterChange={setDateFilter}
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDatesChange={(from, to) => {
            setDateFrom(from);
            setDateTo(to);
          }}
        />

        <View style={styles.filters}>
          {FILTERS.map((item) => (
            <TouchableOpacity
              key={item.key}
              onPress={() => setFilter(item.key)}
              style={[styles.filterBtn, filter === item.key && styles.filterBtnActive]}
            >
              <Text style={[styles.filterText, filter === item.key && styles.filterTextActive]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {rides.length === 0 ? (
          <Empty text={`Рейсов ${DATE_FILTER_TITLES[dateFilter]} нет`} />
        ) : (
          rides.map((ride) => {
            const meta = rideStatusMeta[ride.status] || rideStatusMeta.completed;
            return (
              <TouchableOpacity key={ride.id} activeOpacity={0.8} onPress={() => navigation.navigate('RideDetail', { ride })}>
                <Card style={{ marginBottom: 10 }}>
                  <View style={styles.cardTop}>
                    <Chip label={meta.label} color={meta.color} bg={meta.bg} />
                    <Text style={styles.date}>{formatDateTime(ride.started_at)}</Text>
                  </View>
                  <Text style={styles.route}>{routeSummary(ride.points)}</Text>
                  <Text style={styles.client}>
                    {[ride.client_name, ride.client_phone, ride.client_car].filter(Boolean).join(' · ') || 'Клиент не указан'}
                  </Text>
                  <View style={styles.footer}>
                    <Text style={styles.price}>{formatMoney(ride.price)}</Text>
                    {ride.distance_km ? <Text style={styles.km}>{ride.distance_km} км</Text> : null}
                  </View>
                </Card>
              </TouchableOpacity>
            );
          })
        )}
        <View style={{ height: 80 }} />
      </ScrollView>
      <TouchableOpacity
        style={styles.fab}
        onPress={() => navigation.navigate('NewRide')}
        activeOpacity={0.85}
        accessibilityLabel="Новый маршрут"
      >
        <Plus size={28} color={colors.white} />
      </TouchableOpacity>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  filterBtn: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20,
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line,
  },
  filterBtnActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  filterText: { fontSize: 13, fontWeight: '600', color: colors.soft },
  filterTextActive: { color: colors.white },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  date: { fontSize: 11, color: colors.faint },
  route: { fontSize: 14, fontWeight: '700', color: colors.ink, marginTop: 8 },
  client: { fontSize: 12, color: colors.muted, marginTop: 4 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8 },
  price: { fontSize: 16, fontWeight: '800', color: colors.success },
  km: { fontSize: 11, color: colors.faint },
  fab: {
    position: 'absolute', right: 16, bottom: 16, width: 56, height: 56, borderRadius: 28,
    backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
});
