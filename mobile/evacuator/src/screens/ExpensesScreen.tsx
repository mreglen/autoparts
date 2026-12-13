import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';

import { api } from '../api/client';
import { categoryMeta, colors, Expense, formatDateTime, formatMoney } from '../theme';
import { Alert } from 'react-native';
import { Card, Empty, ScreenHeader, styles as ui } from '../ui';
import { CategoryIcon } from '../icons';

export default function ExpensesScreen({ navigation }: any) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<Expense[]>('/expenses?period=month&limit=100');
      setExpenses(data || []);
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

  const total = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const byCategory = expenses.reduce<Record<string, number>>((acc, e) => {
    acc[e.category] = (acc[e.category] || 0) + Number(e.amount || 0);
    return acc;
  }, {});
  const maxCat = Math.max(...Object.values(byCategory), 1);

  const remove = (expense: Expense) => {
    Alert.alert('Удалить расход?', `${categoryMeta[expense.category]?.label || 'Прочее'} · ${formatMoney(expense.amount)}`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          try {
            await api(`/expenses/${expense.id}`, { method: 'DELETE' });
            load();
          } catch {
            // ignore
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={ui.screenContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} />}
      >
        <ScreenHeader title="Расходы" subtitle="за текущий месяц" />

        <Card style={{ alignItems: 'center', paddingVertical: 20 }}>
          <Text style={styles.totalValue}>{formatMoney(total)}</Text>
          <Text style={styles.totalLabel}>всего расходов за месяц</Text>
        </Card>

        {Object.keys(byCategory).length > 0 ? (
          <>
            <Text style={styles.sectionTitle}>По категориям</Text>
            <Card>
              {Object.entries(byCategory)
                .sort((a, b) => b[1] - a[1])
                .map(([cat, sum]) => {
                  const meta = categoryMeta[cat] || categoryMeta.other;
                  return (
                    <View key={cat} style={styles.catRow}>
                      <View style={styles.catIcon}><CategoryIcon category={cat} size={20} color={colors.muted} /></View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.catTop}>
                          <Text style={styles.catLabel}>{meta.label}</Text>
                          <Text style={styles.catSum}>{formatMoney(sum)}</Text>
                        </View>
                        <View style={styles.catBarBg}>
                          <View style={[styles.catBar, { width: `${Math.max((sum / maxCat) * 100, 4)}%` }]} />
                        </View>
                      </View>
                    </View>
                  );
                })}
            </Card>
          </>
        ) : null}

        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Операции</Text>
          <TouchableOpacity onPress={() => navigation.navigate('NewExpense')}>
            <Text style={styles.addBtn}>+ Добавить</Text>
          </TouchableOpacity>
        </View>

        {expenses.length === 0 ? (
          <Empty text="Расходов за месяц нет" />
        ) : (
          expenses.map((expense) => {
            const meta = categoryMeta[expense.category] || categoryMeta.other;
            return (
              <TouchableOpacity key={expense.id} onLongPress={() => remove(expense)}>
                <Card style={{ marginBottom: 8, paddingVertical: 12 }}>
                  <View style={styles.expRow}>
                    <View style={styles.catIcon}><CategoryIcon category={expense.category} size={20} color={colors.muted} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.expTitle}>{meta.label}</Text>
                      <Text style={styles.expSub} numberOfLines={1}>
                        {expense.comment || formatDateTime(expense.expense_date)}
                      </Text>
                    </View>
                    <Text style={styles.expAmount}>-{formatMoney(expense.amount)}</Text>
                  </View>
                </Card>
              </TouchableOpacity>
            );
          })
        )}
        <Text style={styles.hint}>Удерживайте операцию, чтобы удалить</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  totalValue: { fontSize: 30, fontWeight: '800', color: colors.warning },
  totalLabel: { fontSize: 12, color: colors.muted, marginTop: 4 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.soft, marginBottom: 8 },
  sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16 },
  addBtn: { fontSize: 13, fontWeight: '700', color: colors.brand },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  catIcon: { width: 28, alignItems: 'center' },
  catTop: { flexDirection: 'row', justifyContent: 'space-between' },
  catLabel: { fontSize: 13, fontWeight: '600', color: colors.ink },
  catSum: { fontSize: 13, fontWeight: '700', color: colors.ink },
  catBarBg: { height: 5, borderRadius: 3, backgroundColor: colors.lineSoft, marginTop: 4, overflow: 'hidden' },
  catBar: { height: 5, borderRadius: 3, backgroundColor: colors.brand },
  expRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  expTitle: { fontSize: 13, fontWeight: '600', color: colors.ink },
  expSub: { fontSize: 11, color: colors.faint, marginTop: 1 },
  expAmount: { fontSize: 14, fontWeight: '700', color: colors.warning },
  hint: { marginTop: 8, fontSize: 11, color: colors.faint, textAlign: 'center' },
});
