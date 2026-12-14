import React, { useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View, ViewStyle } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { colors } from './theme';

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Button({
  title,
  onPress,
  color = colors.brand,
  textColor = colors.white,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  color?: string;
  textColor?: string;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      disabled={disabled}
      style={[styles.button, { backgroundColor: color }, disabled && { opacity: 0.6 }, style]}
    >
      <Text style={[styles.buttonText, { color: textColor }]}>{title}</Text>
    </TouchableOpacity>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  autoCapitalize = 'sentences',
  secureTextEntry,
}: {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'numeric' | 'phone-pad' | 'decimal-pad';
  autoCapitalize?: 'none' | 'sentences';
  secureTextEntry?: boolean;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        secureTextEntry={secureTextEntry}
        style={styles.input}
      />
    </View>
  );
}

export function Chip({ label, color, bg }: { label: string; color: string; bg: string }) {
  return (
    <View style={[styles.chip, { backgroundColor: bg }]}>
      <Text style={[styles.chipText, { color }]}>{label}</Text>
    </View>
  );
}

export function ScreenHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.screenTitle}>{title}</Text>
      {subtitle ? <Text style={styles.screenSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <View style={{ paddingVertical: 32, alignItems: 'center' }}>
      <Text style={{ color: colors.faint, fontSize: 14 }}>{text}</Text>
    </View>
  );
}

// === фильтр по датам (Расходы / История) ===

export const DATE_FILTERS: { key: string; label: string }[] = [
  { key: 'today', label: 'Сегодня' },
  { key: 'week', label: 'Неделя' },
  { key: 'month', label: 'Месяц' },
  { key: 'all', label: 'Все' },
  { key: 'custom', label: 'Период' },
];

export const DATE_FILTER_TITLES: Record<string, string> = {
  today: 'за сегодня',
  week: 'за неделю',
  month: 'за текущий месяц',
  all: 'за всё время',
  custom: 'за выбранный период',
};

const dayStartIso = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
const dayEndIso = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59).toISOString();
const fmtDay = (d: Date) => d.toLocaleDateString('ru-RU');

/** Query-фрагмент для /expenses, /history, /dashboard по выбранному фильтру. */
export function dateFilterQuery(filter: string, dateFrom: Date, dateTo: Date): string {
  if (filter === 'custom') {
    return `&date_from=${encodeURIComponent(dayStartIso(dateFrom))}&date_to=${encodeURIComponent(dayEndIso(dateTo))}`;
  }
  if (filter === 'today') {
    return `&date_from=${encodeURIComponent(dayStartIso(new Date()))}`;
  }
  return `&period=${filter}`;
}

export function DateFilterBar({
  filter,
  onFilterChange,
  dateFrom,
  dateTo,
  onDatesChange,
}: {
  filter: string;
  onFilterChange: (key: string) => void;
  dateFrom: Date;
  dateTo: Date;
  onDatesChange: (from: Date, to: Date) => void;
}) {
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);

  const applyDate = (date: Date) => {
    if (picker === 'from') {
      onDatesChange(date, date > dateTo ? date : dateTo);
    } else if (picker === 'to') {
      onDatesChange(date < dateFrom ? date : dateFrom, date);
    }
  };

  const onPickDate = (_event: any, date?: Date) => {
    if (Platform.OS === 'android') setPicker(null);
    if (!date) return;
    applyDate(date);
  };

  return (
    <View>
      <View style={filterStyles.row}>
        {DATE_FILTERS.map((item) => (
          <TouchableOpacity
            key={item.key}
            onPress={() => onFilterChange(item.key)}
            style={[filterStyles.btn, filter === item.key && filterStyles.btnActive]}
          >
            <Text style={[filterStyles.text, filter === item.key && filterStyles.textActive]}>{item.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {filter === 'custom' ? (
        <View style={filterStyles.row}>
          <TouchableOpacity style={filterStyles.rangeBtn} onPress={() => setPicker('from')}>
            <Text style={filterStyles.rangeLabel}>с</Text>
            <Text style={filterStyles.rangeValue}>{fmtDay(dateFrom)}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={filterStyles.rangeBtn} onPress={() => setPicker('to')}>
            <Text style={filterStyles.rangeLabel}>по</Text>
            <Text style={filterStyles.rangeValue}>{fmtDay(dateTo)}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {picker && Platform.OS === 'android' ? (
        <DateTimePicker
          value={picker === 'from' ? dateFrom : dateTo}
          mode="date"
          display="default"
          onChange={onPickDate}
        />
      ) : null}
      {picker && Platform.OS === 'ios' ? (
        <Modal transparent visible animationType="fade" onRequestClose={() => setPicker(null)}>
          <TouchableOpacity style={filterStyles.iosBackdrop} activeOpacity={1} onPress={() => setPicker(null)}>
            <TouchableOpacity activeOpacity={1} style={filterStyles.iosSheet} onPress={() => {}}>
              <Text style={filterStyles.iosTitle}>{picker === 'from' ? 'Дата начала' : 'Дата конца'}</Text>
              <DateTimePicker
                value={picker === 'from' ? dateFrom : dateTo}
                mode="date"
                display="inline"
                onChange={onPickDate}
                style={filterStyles.iosPicker}
                locale="ru-RU"
              />
              <TouchableOpacity style={filterStyles.iosDone} onPress={() => setPicker(null)}>
                <Text style={filterStyles.iosDoneText}>Готово</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
      ) : null}
    </View>
  );
}

const filterStyles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  btn: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20,
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line,
  },
  btnActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  text: { fontSize: 12, fontWeight: '600', color: colors.soft },
  textActive: { color: colors.white },
  rangeBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 10, borderRadius: 12,
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line,
  },
  rangeLabel: { fontSize: 12, color: colors.faint },
  iosBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'center', padding: 24 },
  iosSheet: { backgroundColor: colors.white, borderRadius: 16, padding: 16, alignItems: 'center' },
  iosTitle: { fontSize: 15, fontWeight: '700', color: colors.ink, marginBottom: 8 },
  iosPicker: { alignSelf: 'center' },
  iosDone: {
    marginTop: 12, alignSelf: 'stretch', backgroundColor: colors.brand, borderRadius: 12,
    paddingVertical: 12, alignItems: 'center',
  },
  iosDoneText: { color: colors.white, fontSize: 15, fontWeight: '700' },
  rangeValue: { fontSize: 13, fontWeight: '700', color: colors.ink },
});

export const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
  },
  button: {
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '700',
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.soft,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: colors.white,
  },
  chip: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  chipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.ink,
  },
  screenSubtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  screenContent: {
    padding: 16,
    paddingBottom: 40,
  },
});
