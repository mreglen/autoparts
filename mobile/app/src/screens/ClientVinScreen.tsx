import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import {
  Building2,
  CarFront,
  CheckCircle2,
  ChevronRight,
  CirclePlus,
  CloudOff,
  PenLine,
  Search,
} from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";

import {
  createGarageVehicle,
  fetchMyClientOrgs,
  type MyClientOrg,
} from "../api/clientAccount";
import { describeError } from "../api/errors";
import {
  lookupVehiclesByVin,
  vinVehicleTitle,
  type VinVehicle,
} from "../api/laximo";
import {
  Button,
  DetailHeader,
  EmptyState,
  IconBubble,
  Screen,
  SectionHeader,
  Sheet,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { invalidateEntities } from "../offline";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";
import {
  mapCandidateToCreatePayload,
  mapCandidateToGarageForm,
  sanitizeVinInput,
} from "../utils/vehicleLookup";

type VinRoute = RouteProp<RootStackParamList, "ClientVin">;

function candidateSubtitle(v: VinVehicle): string {
  return [v.engine, v.transmission, v.body, v.color]
    .filter(Boolean)
    .join(" · ");
}

export function ClientVinScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const route = useRoute<VinRoute>();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { vin } = route.params;

  const [garageTarget, setGarageTarget] = useState<VinVehicle | null>(null);
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set());
  const [savingGarage, setSavingGarage] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["laximo-by-vin", vin],
    queryFn: () => lookupVehiclesByVin(vin),
    staleTime: 10 * 60_000,
  });

  const { data: orgs } = useQuery({
    queryKey: ["my-client-orgs"],
    queryFn: fetchMyClientOrgs,
    staleTime: 5 * 60_000,
  });
  const orgList: MyClientOrg[] = orgs?.data ?? [];

  const candidates = (data?.candidates ?? []).filter(
    (c) => c.catalog && c.vehicle_id && c.ssd != null,
  );
  const noCatalog = (data?.candidates ?? []).filter(
    (c) => !(c.catalog && c.vehicle_id && c.ssd != null),
  );

  const vehicleKey = (v: VinVehicle) =>
    `${v.catalog ?? ""}|${v.vehicle_id ?? ""}`;

  const openVehicle = (vehicle: VinVehicle) => {
    navigation.navigate("ClientVinCatalog", {
      vehicle: { ...vehicle, vin },
    });
  };

  const saveToGarage = async (vehicle: VinVehicle, orgId: string) => {
    if (savingGarage) return;
    setSavingGarage(true);
    try {
      const fields = mapCandidateToGarageForm(vehicle, sanitizeVinInput(vin));
      const payload = mapCandidateToCreatePayload(vehicle, fields);
      await createGarageVehicle(orgId, payload);
      await invalidateEntities(["garage-vehicles"]);
      setAddedKeys((prev) => new Set(prev).add(vehicleKey(vehicle)));
      setGarageTarget(null);
      show("Автомобиль добавлен в гараж", "success");
    } catch (e) {
      show(describeError(e), "error");
    } finally {
      setSavingGarage(false);
    }
  };

  const handleAddToGarage = (vehicle: VinVehicle) => {
    if (orgList.length === 0) {
      show("Нет доступного автосервиса", "error");
      return;
    }
    if (orgList.length === 1) {
      void saveToGarage(vehicle, orgList[0].organization_id);
      return;
    }
    setGarageTarget(vehicle);
  };

  const manualAddButton = (
    <Button
      title="Добавить авто вручную"
      variant="secondary"
      onPress={() =>
        navigation.navigate("ClientVehicleForm", { prefillVin: vin })
      }
      icon={<PenLine size={17} color={colors.brand} />}
      style={{ marginTop: 16 }}
    />
  );

  return (
    <Screen>
      <DetailHeader
        title="Подбор по VIN"
        onBack={() => navigation.goBack()}
      />
      <View
        className="mb-4 mt-3 flex-row items-center gap-3 px-4 py-3"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 17,
        }}
      >
        <IconBubble>
          <CarFront size={20} color={colors.brand} />
        </IconBubble>
        <View className="min-w-0 flex-1">
          <Text className="text-xs" style={{ color: colors.inkMuted }}>
            VIN автомобиля
          </Text>
          <Text
            className="text-base font-bold tracking-wider"
            style={{ color: colors.ink }}
          >
            {vin}
          </Text>
        </View>
      </View>

      {isLoading ? (
        <View className="items-center py-12">
          <ActivityIndicator color={colors.brand} />
          <Text className="mt-3 text-sm" style={{ color: colors.inkMuted }}>
            Определяем автомобиль…
          </Text>
        </View>
      ) : error ? (
        <View className="items-center py-12">
          <CloudOff size={36} color={colors.inkFaint} />
          <Text
            className="mt-3 text-center text-sm"
            style={{ color: colors.inkMuted }}
          >
            {describeError(error)}
          </Text>
          <Button
            title="Повторить"
            onPress={() => void refetch()}
            style={{ marginTop: 16 }}
          />
          {manualAddButton}
        </View>
      ) : candidates.length === 0 ? (
        <View className="items-center py-12 px-4">
          <EmptyState
            icon={<Search size={26} color={colors.inkFaint} />}
            title="Автомобиль не найден"
            subtitle={
              data?.message ||
              "Проверьте VIN — каталог не определил этот автомобиль"
            }
          />
          {manualAddButton}
        </View>
      ) : (
        <>
          <SectionHeader title="Выберите автомобиль" />
          {candidates.map((vehicle, idx) => {
            const added = addedKeys.has(vehicleKey(vehicle));
            return (
              <Pressable
                key={`${vehicleKey(vehicle)}|${idx}`}
                onPress={() => openVehicle(vehicle)}
                className="mb-2 flex-row items-center gap-3 px-4 py-3"
                style={{
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 17,
                }}
              >
                <IconBubble>
                  <CarFront size={20} color={colors.brand} />
                </IconBubble>
                <View className="min-w-0 flex-1">
                  <Text
                    className="text-base font-medium"
                    style={{ color: colors.ink }}
                    numberOfLines={2}
                  >
                    {vinVehicleTitle(vehicle)}
                  </Text>
                  {candidateSubtitle(vehicle) ? (
                    <Text
                      className="mt-0.5 text-xs"
                      style={{ color: colors.inkMuted }}
                      numberOfLines={2}
                    >
                      {candidateSubtitle(vehicle)}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  onPress={() => handleAddToGarage(vehicle)}
                  disabled={added || savingGarage}
                  hitSlop={8}
                  className="items-center"
                >
                  {added ? (
                    <CheckCircle2 size={26} color={colors.success} />
                  ) : (
                    <CirclePlus size={26} color={colors.brand} />
                  )}
                  <Text
                    className="mt-0.5 text-[10px]"
                    style={{ color: added ? colors.success : colors.inkMuted }}
                  >
                    {added ? "В гараже" : "В гараж"}
                  </Text>
                </Pressable>
                <ChevronRight size={18} color={colors.inkFaint} />
              </Pressable>
            );
          })}
          {noCatalog.length > 0 ? (
            <Text className="mt-2 text-xs" style={{ color: colors.inkFaint }}>
              Ещё {noCatalog.length} вариант(а) без каталога запчастей — скрыты.
            </Text>
          ) : null}
          {manualAddButton}
        </>
      )}

      <Sheet
        visible={garageTarget != null}
        title="В гараж какого сервиса?"
        onClose={() => setGarageTarget(null)}
      >
        {orgList.map((o) => (
          <Pressable
            key={o.organization_id}
            onPress={() => {
              const target = garageTarget;
              if (target) void saveToGarage(target, o.organization_id);
            }}
            disabled={savingGarage}
            className="mb-1 flex-row items-center gap-3 px-4 py-3"
            style={{ backgroundColor: colors.surfaceSubtle, borderRadius: 14 }}
          >
            <Building2 size={18} color={colors.brand} />
            <Text
              className="min-w-0 flex-1 text-base"
              style={{ color: colors.ink }}
              numberOfLines={1}
            >
              {o.organization_name ?? o.organization_id}
            </Text>
            {savingGarage ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <ChevronRight size={16} color={colors.inkFaint} />
            )}
          </Pressable>
        ))}
      </Sheet>
    </Screen>
  );
}
