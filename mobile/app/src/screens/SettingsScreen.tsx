import { useCallback, useEffect, useState } from "react";
import { Linking, Platform, ScrollView, Switch, View } from "react-native";
import { CalendarDays, Smartphone } from "lucide-react-native";
import * as Clipboard from "expo-clipboard";

import {
  connectCaldav,
  disconnectCaldav,
  fetchCaldavCredentials,
  fetchCaldavProfileLink,
  fetchCaldavStatus,
  fetchSettings,
  regenerateCaldav,
  saveSettings,
  type CaldavCredentials,
  type CaldavStatus,
} from "../api/directory";
import { describeError } from "../api/errors";
import {
  fetchNotificationPreferences,
  updateNotificationPreferences,
  type NotificationPrefs,
} from "../api/profile";
import { APP_BUILD, APP_VERSION } from "../app/appIdentity";
import { APK_UPDATE_SUPPORTED, requestUpdateCheck } from "../app/appUpdate";
import { otaBuildInfo } from "../app/otaUpdate";
import { canAccessSection } from "../auth/access";
import { useSession } from "../auth/session";
import { usePermissionCodes } from "../auth/permissions";
import {
  Button,
  ConfirmDialog,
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
import { AppText as Text } from "@sg/shared/components/ui";

export function SettingsScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const { user } = useSession();
  const codes = usePermissionCodes();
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

  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const [s, c, n] = await Promise.all([
          canSettings ? fetchSettings() : Promise.resolve(null),
          canPlanner ? fetchCaldavStatus() : Promise.resolve(null),
          fetchNotificationPreferences().catch(() => null),
        ]);
        if (s) {
          setPublicName(s.data.public_name ?? "");
          setPublicDesc(s.data.public_description ?? "");
          setVatRate(String(s.data.vat_rate ?? ""));
        }
        if (c) setCaldav(c);
        if (n) setNotifPrefs(n.notification_prefs);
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

  type NotifChannel = "push" | "email" | "sms" | "caldav";
  const CHANNEL_DEFAULTS: Record<NotifChannel, boolean> = {
    push: true,
    email: true,
    sms: false,
    caldav: true,
  };

  const channelEnabled = (channel: NotifChannel) =>
    Object.values(notifPrefs ?? {}).some(
      (c) => c[channel] ?? CHANNEL_DEFAULTS[channel],
    );

  const toggleChannel = async (channel: NotifChannel, value: boolean) => {
    if (!notifPrefs) return;
    const prev = notifPrefs;
    const next = Object.fromEntries(
      Object.entries(prev).map(([key, p]) => [key, { ...p, [channel]: value }]),
    ) as NotificationPrefs;
    setNotifPrefs(next);
    try {
      await updateNotificationPreferences(next);
    } catch (e) {
      setNotifPrefs(prev);
      show(describeError(e), "error");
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

  /** Подключить CalDAV прямо на этом устройстве:
   *  iOS — .mobileconfig через Safari, Android — caldav:// ссылка в DAVx⁵. */
  const openDeviceSetup = async () => {
    setCaldavBusy(true);
    try {
      if (Platform.OS === "ios") {
        const { profile_url } = await fetchCaldavProfileLink();
        await Linking.openURL(profile_url);
        show(
          "Откроется Safari — подтвердите установку профиля в Настройках",
          "success",
        );
      } else {
        const creds = await fetchCaldavCredentials();
        const m = creds.server_url.match(/^https?:\/\/([^/]+)(\/.*)?$/);
        const host = m?.[1] ?? "";
        const base = (m?.[2] ?? "/").replace(/\/+$/, "") + "/";
        const link = `caldav://${creds.username}:${encodeURIComponent(creds.password)}@${host}${base}${creds.username}/`;
        try {
          await Linking.openURL(link);
        } catch {
          setCredentials(creds);
          show(
            "DAVx⁵ не найден — данные доступа открыты, введите их вручную",
            "error",
          );
        }
      }
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setCaldavBusy(false);
    }
  };

  return (
    <Screen
      underHeader
      onRefresh={() => void load(true)}
      refreshing={refreshing}
      contentContainerStyle={{ paddingTop: 8 }}
    >
      {loading ? (
        <View className="mt-3">
          <SkeletonRows count={6} />
        </View>
      ) : (
        <View className="mt-3 gap-5">
          {notifPrefs ? (
            <View>
              <SectionHeader title="Уведомления" />
              <View
                className="px-4 py-1"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: radius.card,
                }}
              >
                {(
                  [
                    ["push", "Push", null],
                    ["email", "Почта", null],
                    ["sms", "СМС", "скоро"],
                    ...(canPlanner
                      ? [["caldav", "Календарь", "CalDAV"] as const]
                      : []),
                  ] as const
                ).map(([channel, label, hint], index, rows) => (
                  <View
                    key={channel}
                    className="flex-row items-center justify-between py-3"
                    style={
                      index < rows.length - 1
                        ? { borderBottomWidth: 1, borderColor: colors.line }
                        : undefined
                    }
                  >
                    <View className="flex-row items-center gap-1.5">
                      <Text style={{ color: colors.ink, fontSize: 14 }}>
                        {label}
                      </Text>
                      {hint ? (
                        <Text style={{ color: colors.inkFaint, fontSize: 11 }}>
                          {hint}
                        </Text>
                      ) : null}
                    </View>
                    <Switch
                      value={channelEnabled(channel)}
                      onValueChange={(v) => void toggleChannel(channel, v)}
                      trackColor={{
                        false: colors.surfaceSubtle,
                        true: colors.brand,
                      }}
                      style={{ transform: [{ scale: 0.9 }] }}
                    />
                  </View>
                ))}
              </View>
            </View>
          ) : null}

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
                  style={{
                    minHeight: 72,
                    textAlignVertical: "top",
                    paddingVertical: 10,
                  }}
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
                    <Button
                      title={
                        Platform.OS === "ios"
                          ? "Подключить на этом iPhone"
                          : "Подключить в DAVx⁵"
                      }
                      variant="secondary"
                      icon={<Smartphone size={16} color={colors.accent} />}
                      onPress={() => void openDeviceSetup()}
                      loading={caldavBusy}
                      style={{ minHeight: 42 }}
                    />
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
                  Версия: {APP_VERSION}
                  {APP_BUILD ? ` (build ${APP_BUILD})` : ""}
                </Text>
                {(() => {
                  const ota = otaBuildInfo();
                  if (!ota) return null;
                  const id = ota.isEmbeddedLaunch
                    ? "встроенная"
                    : (ota.updateId ?? "").slice(0, 8) || "—";
                  const stamp = ota.createdAt
                    ? ` · ${formatDayMonth(ota.createdAt)} ${formatTime(ota.createdAt)}`
                    : "";
                  return (
                    <Text
                      className="mt-0.5"
                      style={{ color: colors.inkFaint, fontSize: 11 }}
                    >
                      Сборка: {id}
                      {stamp}
                    </Text>
                  );
                })()}
              </View>
              {APK_UPDATE_SUPPORTED ? (
                <Button
                  title="Обновление"
                  variant="secondary"
                  onPress={requestUpdateCheck}
                  style={{ minHeight: 40 }}
                />
              ) : null}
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
              Данные для подключения календаря на другом устройстве.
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
