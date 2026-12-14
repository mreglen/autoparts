import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { api } from '../api/client';
import { colors, EvakClient, formatDateLong, formatMoney } from '../theme';
import { Card, Empty, ScreenHeader, styles as ui } from '../ui';

export function clientTitle(client: EvakClient): string {
  return client.name || client.phone || 'Без имени';
}

export default function ClientsScreen() {
  const navigation = useNavigation<any>();
  const [clients, setClients] = useState<EvakClient[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<EvakClient[]>('/clients');
      setClients(data || []);
    } catch {
      // не стираем данные при ошибке сети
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

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={ui.screenContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} />}
      >
        <ScreenHeader title="Клиенты" subtitle={clients.length ? `всего: ${clients.length}` : undefined} />

        {clients.length === 0 ? (
          <Empty text="Клиентов пока нет — они появятся из рейсов" />
        ) : (
          clients.map((client) => (
            <TouchableOpacity key={client.key} activeOpacity={0.8} onPress={() => navigation.navigate('ClientDetail', { client })}>
              <Card style={{ marginBottom: 8, paddingVertical: 12 }}>
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>{clientTitle(client)}</Text>
                    <Text style={styles.sub} numberOfLines={1}>
                      {[client.phone, client.car].filter(Boolean).join(' · ') || '—'}
                    </Text>
                    {client.last_ride_at ? (
                      <Text style={styles.date}>последний рейс: {formatDateLong(client.last_ride_at)}</Text>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.total}>{formatMoney(client.total)}</Text>
                    <Text style={styles.count}>{client.rides_count} рейс{client.rides_count === 1 ? '' : client.rides_count < 5 ? 'а' : 'ов'}</Text>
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
  row: { flexDirection: 'row', alignItems: 'center' },
  name: { fontSize: 14, fontWeight: '700', color: colors.ink },
  sub: { fontSize: 11, color: colors.muted, marginTop: 2 },
  date: { fontSize: 10, color: colors.faint, marginTop: 3 },
  total: { fontSize: 15, fontWeight: '800', color: colors.success, marginLeft: 8 },
  count: { fontSize: 10, color: colors.faint, marginTop: 2 },
});
