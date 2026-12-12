import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { CalendarDays} from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import {
  connectCaldav,
  disconnectCaldav,
  fetchCaldavStatus,
  fetchSettings,
  regenerateCaldav,
  saveSettings,
  type CaldavCredentials,
  type CaldavStatus,
} from "../api/directory";
import { describeError } from "../api/errors";
import { APP_VERSION } from "../app/appIdentity";
import { requestUpdateCheck } from "../app/appUpdate";
import { canAccessSection } from "../auth/access";
import { useSession } from "../auth/session";
import { currentPermissionCodes } from "../auth/permissions";
import {
  Button,
  ConfirmDialog,
  DetailHeader,
  MoneyField,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonRows,
  TextField,
  useToast,
} from "../components/ui";
import { formatDayMonth, formatTime } from "../utils/format";
import { useTheme } from "../theme/useTheme";
import { radius } from "../theme/tokens";
import type { RootStackParamList } from "../navigation/types";
import { AppText as Text } from "@sg/shared/components/ui";

export function SettingsScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const { user } = useSession();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const codes = currentPermissionCodes();
  const canSettings = canAccessSection(user, codes, "settings");
  const canPlanner = canAccessSection(user, codes, "planner");

  const [caldav, setCaldav] = useState<CaldavStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [publicName, setPublicName] = useState("");
  const [publicDesc, setPublicDesc] = useState("");
  const [vatRate, setVatRate] = useState("");
  const [saving, setSaving] = useState(false);

  const [credentials, setCredentials] = useState<CaldavCredentials | null>(
    null,
  );
  const [caldavBusy, setCaldavBusy] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const [s, c] = await Promise.all([
          canSettings ? fetchSettings() : Promise.resolve(null),
          canPlanner ? fetchCaldavStatus() : Promise.resolve(null),
        ]);
        if (s) {
          setPublicName(s.data.public_name ?? "");
          setPublicDesc(s.data.public_description ?? "");
          setVatRate(String(s.data.vat_rate ?? ""));
        }
        if (c) setCaldav(c);
      } catch (e) {
        show(describeError(e), "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canSettings, canPlanner, show],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const vat = Number(String(vatRate).replace(",", "."));
      await saveSettings({
        public_name: publicName.trim() || undefined,
        public_description: publicDesc.trim() || undefined,
        vat_rate: Number.isFinite(vat) ? vat : undefined,
      });
      show("Настройки сохранены", "success");
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setSaving(false);
    }
  };

  const caldavAction = async (fn: () => Promise<CaldavCredentials | void>) => {
    setCaldavBusy(true);
    try {
      const creds = await fn();
      if (creds) setCredentials(creds);
      const status = await fetchCaldavStatus();
      setCaldav(status);
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setCaldavBusy(false);
    }
  };

  const copyCreds = async () => {
    if (!credentials) return;
    await Clipboard.setStringAsync(
      `${credentials.server_url}\n${credentials.username}\n${credentials.password}`,
    );
    show("Данные скопированы", "success");
  };

  return (
    <Screen onRefresh={() => void load(true)} refreshing={refreshing}>
      <DetailHeader
        title="Настройки"
        subtitle="Карточка сервиса, календарь, приложение"
        onBack={() => navigation.goBack()}
      />
      {loading ? (
        <View className="mt-3">
          <SkeletonRows count={6} />
        </View>
      ) : (
        <View className="mt-3 gap-5">
          {canSettings ? (
            <View>
              <SectionHeader title="Публичная карточка" />
              <View
                className="gap-3 p-4"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: radius.card,
                }}
              >
                <TextField
                  label="Название"
                  value={publicName}
                  onChangeText={setPublicName}
                  placeholder="Название автосервиса"
                />
                <TextField
                  label="Описание"
                  value={publicDesc}
                  onChangeText={setPublicDesc}
                  placeholder="Описание для клиентов"
                  multiline
                  style={{ minHeight: 72, textAlignVertical: "top", paddingVertical: 10 }}
                />
                <View>
                  <Text
                    className="mb-1.5"
                    style={{
                      color: colors.inkMuted,
                      fontSize: 12,
                      fontWeight: "500",
                    }}
                  >
                    Ставка НДС, %
                  </Text>
                  <MoneyField
                    value={vatRate}
                    onChangeText={setVatRate}
                    placeholder="22"
                    className="px-3.5"
                    style={{
                      backgroundColor: colors.surface,
                      borderWidth: 1,
                      borderColor: colors.line,
                      borderRadius: radius.input,
                      minHeight: 48,
                      color: colors.ink,
                      fontSize: 14,
                    }}
                  />
                </View>
                <Button
                  title="Сохранить"
                  onPress={() => void save()}
                  loading={saving}
                />
              </View>
            </View>
          ) : null}

          {canPlanner ? (
            <View>
              <SectionHeader title="Синхронизация календаря" />
              <View
                className="p-4"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: radius.card,
                }}
              >
                {!caldav?.configured ? (
                  <Text style={{ color: colors.inkMuted, fontSize: 13.5 }}>
                    Синхронизация календаря отключена на сервере.
                  </Text>
                ) : caldav?.enabled ? (
                  <View className="gap-2">
                    <View className="flex-row items-center gap-2">
                      <CalendarDays size={18} color={colors.success} />
                      <Text
                        style={{
                          color: colors.ink,
                          fontSize: 14,
                          fontWeight: "700",
                        }}
                      >
                        Подключено
                      </Text>
                    </View>
                    <Text style={{ color: colors.inkMuted, fontSize: 12 }}>
                      Логин: {caldav.username}
                      {caldav.last_synced_at
                        ? ` · синхронизировано ${formatDayMonth(caldav.last_synced_at)} ${formatTime(caldav.last_synced_at)}`
                        : ""}
                    </Text>
                    <View className="mt-1 flex-row gap-2">
                      <View className="flex-1">
                        <Button
                          title="Новые данные доступа"
                          variant="secondary"
                          onPress={() => void caldavAction(regenerateCaldav)}
                          loading={caldavBusy}
                          style={{ minHeight: 42 }}
                        />
                      </View>
                      <View className="flex-1">
                        <Button
                          title="Отключить"
                          variant="danger"
                          onPress={() => setConfirmDisconnect(true)}
                          style={{ minHeight: 42 }}
                        />
                      </View>
                    </View>
                  </View>
                ) : (
                  <View className="gap-3">
                    <Text style={{ color: colors.inkMuted, fontSize: 13.5 }}>
                      Подключите календарь планировщика к iPhone/Android: сервер
                      отдаёт планировщику записи по CalDAV.
                    </Text>
                    <Button
                      title="Подключить"
                      onPress={() => void caldavAction(connectCaldav)}
                      loading={caldavBusy}
                      style={{ alignSelf: "flex-start", minHeight: 42 }}
                    />
                  </View>
                )}
              </View>
              <Text
                className="mt-2"
                style={{ color: colors.inkFaint, fontSize: 11.5 }}
              >
                iPhone: Настройки → Пароли и учётные записи → Учётная запись
                CalDAV. Android: любое CalDAV-приложение (например DAVx⁵).
              </Text>
            </View>
          ) : null}

          <View>
            <SectionHeader title="О приложении" />
            <View
              className="flex-row items-center justify-between p-4"
              style={{
                backgroundColor: colors.surface,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: radius.card,
              }}
            >
              <View>
                <Text
                  style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}
                >
                  Свой Гараж · Автосервис
                </Text>
                <Text
                  className="mt-0.5"
                  style={{ color: colors.inkMuted, fontSize: 12 }}
                >
                  Версия {APP_VERSION}
                </Text>
              </View>
              <Button
                title="Обновление"
                variant="secondary"
                onPress={requestUpdateCheck}
                style={{ minHeight: 40 }}
              />
            </View>
          </View>
        </View>
      )}

      <Sheet
        visible={!!credentials}
        title="Данные доступа CalDAV"
        onClose={() => setCredentials(null)}
      >
        {credentials ? (
          <ScrollView>
            <Text style={{ color: colors.inkMuted, fontSize: 13.5 }}>
              Сохраните данные — пароль показывается один раз.
            </Text>
            <View className="mt-3 gap-2.5">
              {[
                ["Сервер", credentials.server_url],
                ["Логин", credentials.username],
                ["Пароль", credentials.password],
              ].map(([label, value]) => (
                <View
                  key={label}
                  className="px-4 py-3"
                  style={{
                    backgroundColor: colors.surfaceSubtle,
                    borderRadius: 14,
                  }}
                >
                  <Text style={{ color: colors.inkMuted, fontSize: 11 }}>
                    {label}
                  </Text>
                  <Text
                    className="mt-1"
                    style={{
                      color: colors.ink,
                      fontSize: 14,
                      fontWeight: "600",
                    }}
                    selectable
                  >
                    {value}
                  </Text>
                </View>
              ))}
            </View>
            <View className="mt-4">
              <Button title="Скопировать" onPress={() => void copyCreds()} />
            </View>
          </ScrollView>
        ) : null}
      </Sheet>

      <ConfirmDialog
        visible={confirmDisconnect}
        title="Отключить синхронизацию календаря?"
        message="Календарь на устройствах перестанет получать записи планировщика."
        confirmLabel="Отключить"
        destructive
        onConfirm={() => {
          setConfirmDisconnect(false);
          void caldavAction(async () => {
            await disconnectCaldav();
          }).then(() => show("Синхронизация отключена", "success"));
        }}
        onCancel={() => setConfirmDisconnect(false)}
      />
    </Screen>
  );
}
