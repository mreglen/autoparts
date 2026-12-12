import { useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { CarFront, Wrench } from "lucide-react-native";

import { deleteGarageVehicle } from "../api/clientAccount";
import { describeError } from "../api/errors";
import {
  Button,
  ConfirmDialog,
  DetailHeader,
  IconBubble,
  Screen,
  useToast,
} from "../components/ui";
import { invalidateEntities } from "../offline";
import type { RootStackParamList } from "../navigation/types";
import { normalizeVinForLookupOrNull } from "../utils/vehicleLookup";
import { useTheme } from "../theme/useTheme";
import { AppText as Text } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "ClientVehicle">;

function Field({ label, value }: { label: string; value?: string | null }) {
  const { colors } = useTheme();
  if (!value) return null;
  return (
    <View className="flex-row justify-between py-2.5">
      <Text className="text-sm" style={{ color: colors.inkMuted }}>
        {label}
      </Text>
      <Text
        className="ml-4 flex-1 text-right text-sm font-medium"
        style={{ color: colors.ink }}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

export function ClientVehicleScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const { vehicle, orgName } = route.params;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const title =
    [vehicle.make, vehicle.model].filter(Boolean).join(" ") || "Авто";
  const lookupVin = normalizeVinForLookupOrNull(vehicle.vin);

  const doDelete = async () => {
    setDeleting(true);
    try {
      await deleteGarageVehicle(vehicle.id, vehicle.organization_id);
      await invalidateEntities(["garage-vehicles"]);
      show("Автомобиль удалён", "success");
      navigation.goBack();
    } catch (e) {
      show(describeError(e), "error");
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Screen>
      <DetailHeader
        title={title}
        subtitle={orgName ?? undefined}
        onBack={() => navigation.goBack()}
      />
      <View
        className="mb-4 mt-4 flex-row items-center px-4 py-4"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 20,
        }}
      >
        <IconBubble size={52}>
          <CarFront size={26} color={colors.brand} />
        </IconBubble>
        <View className="ml-3 min-w-0 flex-1">
          <Text
            className="text-base font-bold"
            style={{ color: colors.ink }}
          >
            {title}
          </Text>
          {vehicle.plate ? (
            <Text className="mt-0.5 text-xs" style={{ color: colors.inkMuted }}>
              {vehicle.plate}
            </Text>
          ) : null}
        </View>
      </View>

      <View
        className="px-4"
        style={{
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 20,
        }}
      >
        <Field label="VIN" value={vehicle.vin} />
        <Field label="Госномер" value={vehicle.plate} />
        <Field label="Год" value={vehicle.year ? String(vehicle.year) : null} />
        <Field label="Цвет" value={vehicle.color} />
        <Field
          label="Пробег"
          value={vehicle.mileage_km != null ? `${vehicle.mileage_km} км` : null}
        />
        <Field label="Заметки" value={vehicle.notes} />
      </View>

      <View className="mt-6 gap-2">
        {lookupVin ? (
          <Button
            title="Подобрать запчасти по VIN"
            onPress={() =>
              navigation.navigate("ClientVin", { vin: lookupVin })
            }
            icon={<Wrench size={18} color="#fff" />}
          />
        ) : null}
        <Button
          title="Редактировать"
          variant="secondary"
          onPress={() =>
            navigation.navigate("ClientVehicleForm", {
              vehicle,
              organizationId: vehicle.organization_id,
            })
          }
        />
        <Button
          title="Удалить автомобиль"
          variant="danger"
          loading={deleting}
          onPress={() => setConfirmDelete(true)}
        />
      </View>

      <ConfirmDialog
        visible={confirmDelete}
        title="Удалить автомобиль?"
        message="Если к авто привязаны заказ-наряды или записи, удаление будет отклонено."
        confirmLabel="Удалить"
        destructive
        onConfirm={() => void doDelete()}
        onCancel={() => setConfirmDelete(false)}
      />
    </Screen>
  );
}
