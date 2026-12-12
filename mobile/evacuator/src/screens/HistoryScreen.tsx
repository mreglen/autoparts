import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';

import { api } from '../api/client';
import { categoryMeta, colors, formatDateTime, formatMoney, routeSummary, Ride, Expense } from '../theme';
import { Card, Empty, ScreenHeader, styles as ui } from '../ui';

type HistoryItem = {
  kind: 'ride_completed' | 'ride_cancelled' | 'ride_started' | 'expense';
  date: string;
  ride: Ride | null;
  expense: Expense | null;
};

type Dash = {
  revenue: string | number;
  expenses_total: string | number;
  profit: string | number;
};

const PERIODS = [
  { key: 'week', label: 'Неделя' },
  { key: 'month', label: 'Месяц' },
  { key: 'quarter', label: 'Квартал' },
];

const KIND_META: Record<string, { label: string; color: string; sign: '' | '+' | '-' }> = {
  ride_completed: { label: 'Рейс завершён', color: colors.success, sign: '+' },
  ride_cancelled: { label: 'Рейс отменён', color: colors.danger, sign: '' },
  ride_started: { label: 'Рейс в пути', color: colors.brand, sign: '' },
  expense: { label: 'Расход', color: colors.warning, sign: '-' },
};

export default function HistoryScreen() {
  const [period, setPeriod] = useState('month');
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [dash, setDash] = useState<Dash | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [historyData, dashData] = await Promise.all([
        api<HistoryItem[]>(`/history?period=${period}&limit=100`),
        api<Dash>(`/dashboard?period=${period}`),
      ]);
      setItems(historyData || []);
      setDash(dashData);
    } catch {
      // не стираем данные при ошибке сети
    }
  }, [period]);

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
        <ScreenHeader title="История" />

        <View style={styles.filters}>
          {PERIODS.map((item) => (
            <TouchableOpacity
              key={item.key}
              onPress={() => setPeriod(item.key)}
              style={[styles.filterBtn, period === item.key && styles.filterBtnActive]}
            >
              <Text style={[styles.filterText, period === item.key && styles.filterTextActive]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {dash ? (
          <Card style={{ marginBottom: 16 }}>
            <View style={styles.totalsRow}>
              <View style={{ flex: 1, alignItems: 'center' }}>
                <Text style={[styles.totalValue, { color: colors.success }]}>{formatMoney(dash.revenue)}</Text>
                <Text style={styles.totalLabel}>выручка</Text>
              </View>
              <View style={{ flex: 1, alignItems: 'center' }}>
                <Text style={[styles.totalValue, { color: colors.warning }]}>{formatMoney(dash.expenses_total)}</Text>
                <Text style={styles.totalLabel}>расходы</Text>
              </View>
              <View style={{ flex: 1, alignItems: 'center' }}>
                <Text style={[styles.totalValue, { color: colors.brand }]}>{formatMoney(dash.profit)}</Text>
                <Text style={styles.totalLabel}>прибыль</Text>
              </View>
            </View>
          </Card>
        ) : null}

        {items.length === 0 ? (
          <Empty text="За этот период событий нет" />
        ) : (
          items.map((item, idx) => {
            const meta = KIND_META[item.kind] || KIND_META.expense;
            const isRide = item.ride != null;
            const amount = isRide
              ? item.ride?.price
              : item.expense?.amount;
            const title = isRide ? routeSummary(item.ride?.points) : (categoryMeta[item.expense?.category || 'other'] || categoryMeta.other).label;
            const subtitle = isRide
              ? [item.ride?.client_name, item.ride?.client_car].filter(Boolean).join(' · ')
              : item.expense?.comment || '';
            return (
              <Card key={`${item.kind}-${idx}`} style={{ marginBottom: 8, paddingVertical: 12 }}>
                <View style={styles.itemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemKind}>{meta.label}</Text>
                    <Text style={styles.itemTitle} numberOfLines={1}>{title}</Text>
                    {subtitle ? <Text style={styles.itemSub} numberOfLines={1}>{subtitle}</Text> : null}
                    <Text style={styles.itemDate}>{formatDateTime(item.date)}</Text>
                  </View>
                  {meta.sign && amount ? (
                    <Text style={[styles.itemAmount, { color: meta.color }]}>
                      {meta.sign}{formatMoney(amount)}
                    </Text>
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>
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
  totalsRow: { flexDirection: 'row' },
  totalValue: { fontSize: 15, fontWeight: '800' },
  totalLabel: { fontSize: 11, color: colors.muted, marginTop: 2 },
  itemRow: { flexDirection: 'row', alignItems: 'center' },
  itemKind: { fontSize: 10, fontWeight: '700', color: colors.faint, textTransform: 'uppercase' },
  itemTitle: { fontSize: 13, fontWeight: '600', color: colors.ink, marginTop: 2 },
  itemSub: { fontSize: 11, color: colors.muted, marginTop: 1 },
  itemDate: { fontSize: 10, color: colors.faint, marginTop: 3 },
  itemAmount: { fontSize: 15, fontWeight: '800', marginLeft: 8 },
});
