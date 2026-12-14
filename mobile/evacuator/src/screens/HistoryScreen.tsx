import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { api } from '../api/client';
import { categoryMeta, colors, formatDateLong, formatMoney, routeSummary, Ride, Expense } from '../theme';
import { Card, DATE_FILTER_TITLES, DateFilterBar, dateFilterQuery, Empty, ScreenHeader, styles as ui } from '../ui';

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

const KIND_META: Record<string, { label: string; color: string; sign: '' | '+' | '-' }> = {
  ride_completed: { label: 'Рейс завершён', color: colors.success, sign: '+' },
  ride_cancelled: { label: 'Рейс отменён', color: colors.danger, sign: '' },
  ride_started: { label: 'Рейс в пути', color: colors.brand, sign: '' },
  expense: { label: 'Расход', color: colors.warning, sign: '-' },
};

export default function HistoryScreen() {
  const navigation = useNavigation<any>();
  const [filter, setFilter] = useState('month');
  const [dateFrom, setDateFrom] = useState(() => new Date(Date.now() - 7 * 86400000));
  const [dateTo, setDateTo] = useState(() => new Date());
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [dash, setDash] = useState<Dash | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const query = dateFilterQuery(filter, dateFrom, dateTo);
      const [historyData, dashData] = await Promise.all([
        api<HistoryItem[]>(`/history?limit=200${query}`),
        api<Dash>(`/dashboard?limit=200${query}`),
      ]);
      setItems(historyData || []);
      setDash(dashData);
    } catch {
      // не стираем данные при ошибке сети
    }
  }, [filter, dateFrom, dateTo]);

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

  const openItem = (item: HistoryItem) => {
    if (item.ride) {
      navigation.navigate('RideDetail', { ride: item.ride });
    } else if (item.expense) {
      navigation.navigate('ExpenseDetail', { expense: item.expense });
    }
  };

  const currentYear = new Date().getFullYear();
  const years = new Set(items.map((item) => new Date(item.date).getFullYear()));
  const multiYear = years.size > 1;

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={ui.screenContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} />}
      >
        <ScreenHeader title="История" subtitle={DATE_FILTER_TITLES[filter]} />

        <DateFilterBar
          filter={filter}
          onFilterChange={setFilter}
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDatesChange={(from, to) => {
            setDateFrom(from);
            setDateTo(to);
          }}
        />

        {dash ? (
          <Card style={{ marginBottom: 16 }}>
            <View style={styles.totalsRow}>
              {([
                ['выручка', formatMoney(dash.revenue), colors.success],
                ['расходы', formatMoney(dash.expenses_total), colors.warning],
                ['прибыль', formatMoney(dash.profit), colors.brand],
              ] as const).map(([label, value, color]) => (
                <View key={label} style={{ flex: 1, alignItems: 'center' }}>
                  <Text style={[styles.totalValue, { color }]} numberOfLines={1}>{value}</Text>
                  <Text style={styles.totalLabel}>{label}</Text>
                </View>
              ))}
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
            const itemYear = new Date(item.date).getFullYear();
            const showYear = multiYear || itemYear !== currentYear;
            return (
              <TouchableOpacity key={`${item.kind}-${idx}`} activeOpacity={0.8} onPress={() => openItem(item)}>
                <Card style={{ marginBottom: 8, paddingVertical: 12 }}>
                  <View style={styles.itemRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemKind}>{meta.label}</Text>
                      <Text style={styles.itemTitle} numberOfLines={1}>{title}</Text>
                      {subtitle ? <Text style={styles.itemSub} numberOfLines={1}>{subtitle}</Text> : null}
                      <Text style={styles.itemDate}>{formatDateLong(item.date, showYear)}</Text>
                    </View>
                    {meta.sign && amount ? (
                      <Text style={[styles.itemAmount, { color: meta.color }]}>
                        {meta.sign}{formatMoney(amount)}
                      </Text>
                    ) : null}
                  </View>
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
