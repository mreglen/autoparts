import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api, LoginResponse } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { colors } from '../theme';
import { Button, Field } from '../ui';
import { Truck } from '../icons';

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (!username.trim() || !password) {
      setError('Введите логин и пароль');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const data = await api<LoginResponse>('/auth/login', {
        method: 'POST',
        auth: false,
        body: { username: username.trim(), password },
      });
      await signIn(data.access_token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.logo}>
            <Truck size={44} color={colors.white} />
          </View>
          <Text style={styles.title}>Эвакуатор</Text>
          <Text style={styles.subtitle}>Учёт рейсов, расходов и прибыли</Text>

          <View style={{ marginTop: 40 }}>
            <Field label="Логин" value={username} onChangeText={setUsername} autoCapitalize="none" placeholder="Ваш логин" />
            <Field label="Пароль" value={password} onChangeText={setPassword} secureTextEntry placeholder="Ваш пароль" />
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Button title={loading ? 'Входим…' : 'Войти'} onPress={submit} disabled={loading} style={{ marginTop: 8 }} />

          <Text style={styles.hint}>Логин и пароль выдаёт администратор вашей компании</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 28,
    paddingTop: 70,
  },
  logo: {
    width: 88,
    height: 88,
    borderRadius: 22,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  title: {
    marginTop: 18,
    fontSize: 28,
    fontWeight: '800',
    color: colors.ink,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 4,
    fontSize: 14,
    color: colors.muted,
    textAlign: 'center',
  },
  errorBox: {
    marginTop: 4,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: colors.dangerBg,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  errorText: {
    color: colors.danger,
    fontSize: 13,
  },
  hint: {
    marginTop: 24,
    textAlign: 'center',
    fontSize: 12,
    color: colors.faint,
  },
});
