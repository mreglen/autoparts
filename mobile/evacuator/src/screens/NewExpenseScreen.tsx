import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';

import { api } from '../api/client';
import { categoryMeta, colors } from '../theme';
import { Button, Card, Field, styles as ui } from '../ui';

const CATEGORIES = ['fuel', 'repair', 'wash', 'tires', 'other'];

export default function NewExpenseScreen() {
  const navigation = useNavigation<any>();
  const [category, setCategory] = useState('fuel');
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const amountNum = Number(String(amount).replace(',', '.').replace(/[^\d.]/g, ''));
  const canSave = amountNum > 0 && !saving;

  const save = async () => {
    if (!canSave) return;
    setError('');
    setSaving(true);
    try {
      await api('/expenses', {
        method: 'POST',
        body: {
          category,
          amount: amountNum,
          comment: comment.trim() || null,
          expense_date: new Date().toISOString(),
        },
      });
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить расход');
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={ui.screen} edges={['top']}>
      <KeyboardAwareScrollView contentContainerStyle={ui.screenContent} keyboardShouldPersistTaps="handled" enableOnAndroid extraScrollHeight={16}>
        <Text style={styles.title}>Новый расход</Text>

        <Text style={styles.sectionTitle}>Категория</Text>
        <View style={styles.catGrid}>
          {CATEGORIES.map((cat) => {
            const meta = categoryMeta[cat];
            const active = category === cat;
            return (
              <TouchableOpacity
                key={cat}
                onPress={() => setCategory(cat)}
                style={[styles.catBtn, active && styles.catBtnActive]}
              >
                <Text style={{ fontSize: 24 }}>{meta.icon}</Text>
                <Text style={[styles.catText, active && styles.catTextActive]}>{meta.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.sectionTitle}>Сумма</Text>
        <Card>
          <Field value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" />
        </Card>

        <Text style={styles.sectionTitle}>Комментарий</Text>
        <Card>
          <Field value={comment} onChangeText={setComment} placeholder="Например: АЗС Лукойл, 40 л" />
        </Card>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Button title={saving ? 'Сохраняем…' : 'Сохранить расход'} onPress={save} disabled={!canSave} style={{ marginTop: 12 }} />
        <Button title="Отмена" color={colors.line} textColor={colors.soft} onPress={() => navigation.goBack()} style={{ marginTop: 8 }} />
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '800', color: colors.ink, marginBottom: 14 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.soft, marginTop: 14, marginBottom: 8 },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  catBtn: {
    width: '31%', alignItems: 'center', paddingVertical: 14, borderRadius: 14,
    backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.line, flexGrow: 1,
  },
  catBtnActive: { borderColor: colors.brand, backgroundColor: colors.brandLighter },
  catText: { fontSize: 12, fontWeight: '600', color: colors.soft, marginTop: 4 },
  catTextActive: { color: colors.brand },
  error: { marginTop: 12, fontSize: 13, color: colors.danger, textAlign: 'center' },
});
