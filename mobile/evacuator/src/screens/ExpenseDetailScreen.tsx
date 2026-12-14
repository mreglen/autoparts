import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';

import { api } from '../api/client';
import { categoryMeta, colors, Expense, formatDateLong, formatMoney } from '../theme';
import { Button, Card, styles as ui } from '../ui';
import { CategoryIcon } from '../icons';

export default function ExpenseDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const expense: Expense | undefined = route.params?.expense;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!expense) {
    return (
      <SafeAreaView style={ui.screen} edges={['top']}>
        <View style={ui.screenContent}>
          <TouchableOpacity onPress={() => navigation.goBack()}>
            <Text style={styles.back}>← Назад</Text>
          </TouchableOpacity>
          <Text style={styles.error}>Расход не найден</Text>
        </View>
      </SafeAreaView>
    );
  }

  const meta = categoryMeta[expense.category] || categoryMeta.other;

  const remove = () => {
    Alert.alert('Удалить расход?', `${meta.label} · ${formatMoney(expense.amount)}`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          if (busy) return;
          setBusy(true);
          setError('');
          try {
            await api(`/expenses/${expense.id}`, { method: 'DELETE' });
            navigation.goBack();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Не удалось удалить расход');
            setBusy(false);
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <ScrollView contentContainerStyle={ui.screenContent}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.back}>← Расходы</Text>
        </TouchableOpacity>

        <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
          <View style={styles.iconCircle}>
            <CategoryIcon category={expense.category} size={30} color={colors.brand} />
          </View>
          <Text style={styles.amount}>-{formatMoney(expense.amount)}</Text>
          <Text style={styles.category}>{meta.label}</Text>
        </Card>

        <Text style={styles.sectionTitle}>Детали</Text>
        <Card>
          <View style={styles.lineRow}>
            <Text style={styles.lineLabel}>Дата и время</Text>
            <Text style={styles.lineValue}>{formatDateLong(expense.expense_date, true)}</Text>
          </View>
          {expense.driver_name ? (
            <View style={styles.lineRow}>
              <Text style={styles.lineLabel}>Водитель</Text>
              <Text style={styles.lineValue}>{expense.driver_name}</Text>
            </View>
          ) : null}
          {expense.truck_label ? (
            <View style={styles.lineRow}>
              <Text style={styles.lineLabel}>Эвакуатор</Text>
              <Text style={styles.lineValue}>{expense.truck_label}</Text>
            </View>
          ) : null}
          {expense.comment ? (
            <View style={{ marginTop: 8 }}>
              <Text style={styles.lineLabel}>Комментарий</Text>
              <Text style={styles.comment}>{expense.comment}</Text>
            </View>
          ) : null}
        </Card>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Button
          title={busy ? 'Удаляем…' : 'Удалить расход'}
          color={colors.dangerBg}
          textColor={colors.danger}
          onPress={remove}
          disabled={busy}
          style={{ marginTop: 16 }}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  back: { fontSize: 14, fontWeight: '600', color: colors.brand, marginBottom: 12 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.soft, marginTop: 16, marginBottom: 8 },
  iconCircle: {
    width: 64, height: 64, borderRadius: 32, backgroundColor: colors.brandLight,
    alignItems: 'center', justifyContent: 'center', marginBottom: 12,
  },
  amount: { fontSize: 30, fontWeight: '800', color: colors.warning },
  category: { fontSize: 14, color: colors.muted, marginTop: 4 },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  lineLabel: { fontSize: 13, color: colors.muted },
  lineValue: { fontSize: 13, fontWeight: '600', color: colors.ink, marginLeft: 12, flexShrink: 1, textAlign: 'right' },
  comment: { fontSize: 13, color: colors.ink, marginTop: 4, lineHeight: 19 },
  error: { marginTop: 12, fontSize: 13, color: colors.danger, textAlign: 'center' },
});
