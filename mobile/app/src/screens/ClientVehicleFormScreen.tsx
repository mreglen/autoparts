import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import {
  createGarageVehicle,
  decodeGarageVehicle,
  fetchMyClientOrgs,
  updateGarageVehicle,
  type GarageVehicle,
  type MyClientOrg,
  type VehicleDecodeCandidate,
  type VehicleDecodeResult,
} from "../api/clientAccount";
import { apiGet } from "../api/client";
import { describeError } from "../api/errors";
import {
  Button,
  Chip,
  ListRow,
  Screen,
  useToast,
} from "../components/ui";
import type { RootStackParamList } from "../navigation/types";
import { invalidateEntities } from "../offline";
import {
  VIN_INPUT_MAX_LENGTH,
  candidateLabel,
  detectVehicleLookupKind,
  mapCandidateToCreatePayload,
  mapCandidateToGarageForm,
  normalizeGarageVinOrNull,
  normalizePlate,
  normalizeVinForLookupOrNull,
  sanitizeVinInput,
  type GarageVehicleFormFields,
  type VehicleLookupKind,
} from "../utils/vehicleLookup";
import { useTheme } from "../theme/useTheme";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";

type Props = NativeStackScreenProps<RootStackParamList, "ClientVehicleForm">;

const EMPTY_FIELDS: GarageVehicleFormFields = {
  vin: "",
  make: "",
  model: "",
  year: "",
  color: "",
  plate: "",
  notes: "",
};

interface ManufacturerRow {
  id: number;
  description?: string | null;
  matchcode?: string | null;
}

interface ModelRow {
  id: number;
  description?: string | null;
  from_year?: string | null;
  to_year?: string | null;
}

function fieldsFromVehicle(v: GarageVehicle): GarageVehicleFormFields {
  return {
    vin: v.vin ?? "",
    make: v.make ?? "",
    model: v.model ?? "",
    year: v.year ? String(v.year) : "",
    color: v.color ?? "",
    plate: v.plate ?? "",
    notes: v.notes ?? "",
  };
}

function normalizedLookupInput(
  kind: VehicleLookupKind,
  raw: string,
): string | null {
  if (kind === "vin") return normalizeVinForLookupOrNull(raw);
  if (kind === "plate") {
    const plate = normalizePlate(raw);
    return plate || null;
  }
  const frame = raw.toUpperCase().replace(/\s+/g, "");
  return frame.length >= 6 ? frame : null;
}

function noticeFromDecode(result: VehicleDecodeResult): string {
  if (result.message) return result.message;
  if (result.reason === "not_found") {
    return "Авто не найдено в каталоге — заполните данные вручную.";
  }
  if (result.reason === "temporarily_unavailable") {
    return "Каталог временно недоступен — заполните данные вручную.";
  }
  return "Не удалось определить автомобиль — заполните данные вручную.";
}

export function ClientVehicleFormScreen({ route, navigation }: Props) {
  const { colors } = useTheme();
  const { show } = useToast();
  const editing = route.params?.vehicle;
  const isEdit = Boolean(editing);

  const [orgs, setOrgs] = useState<MyClientOrg[]>([]);
  const [orgId, setOrgId] = useState<string>(
    () => route.params?.organizationId ?? "",
  );
  const [fields, setFields] = useState<GarageVehicleFormFields>(() => {
    if (editing) return fieldsFromVehicle(editing);
    const prefillVin = sanitizeVinInput(route.params?.prefillVin);
    const prefillPlate = normalizePlate(route.params?.prefillPlate);
    if (!prefillVin && !prefillPlate) return EMPTY_FIELDS;
    return { ...EMPTY_FIELDS, vin: prefillVin, plate: prefillPlate };
  });

  const [lookupInput, setLookupInput] = useState(
    () => route.params?.prefillVin ?? route.params?.prefillPlate ?? "",
  );
  const [lookupKind, setLookupKind] = useState<VehicleLookupKind | null>(null);
  const [candidates, setCandidates] = useState<VehicleDecodeCandidate[]>([]);
  const [candidate, setCandidate] = useState<VehicleDecodeCandidate | null>(
    null,
  );
  const [lookupBusy, setLookupBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [makeOptions, setMakeOptions] = useState<ManufacturerRow[]>([]);
  const [manufacturerId, setManufacturerId] = useState<number | null>(null);
  const [modelOptions, setModelOptions] = useState<ModelRow[]>([]);
  const [modelPicked, setModelPicked] = useState(false);
  const makeSeq = useRef(0);

  // Подсказки марок из TecDoc-каталога (как на сайте).
  useEffect(() => {
    if (manufacturerId != null) {
      return undefined;
    }
    const term = fields.make.trim();
    if (!term) {
      const t = setTimeout(() => setMakeOptions([]), 0);
      return () => clearTimeout(t);
    }
    const seq = ++makeSeq.current;
    const timer = setTimeout(() => {
      apiGet<ManufacturerRow[]>(
        `/vehicle-catalog/manufacturers?q=${encodeURIComponent(term)}&limit=80`,
      )
        .then((rows) => {
          if (seq === makeSeq.current) {
            setMakeOptions(Array.isArray(rows) ? rows : []);
          }
        })
        .catch(() => {
          if (seq === makeSeq.current) setMakeOptions([]);
        });
    }, 320);
    return () => clearTimeout(timer);
  }, [fields.make, manufacturerId]);

  // Модели выбранного производителя.
  useEffect(() => {
    if (manufacturerId == null) {
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      apiGet<ModelRow[]>(
        `/vehicle-catalog/manufacturers/${manufacturerId}/models`,
      )
        .then((rows) => {
          if (!cancelled) setModelOptions(Array.isArray(rows) ? rows : []);
        })
        .catch(() => {
          if (!cancelled) setModelOptions([]);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [manufacturerId]);

  const pickManufacturer = (row: ManufacturerRow) => {
    setFields((prev) => ({
      ...prev,
      make: row.description || row.matchcode || prev.make,
    }));
    setManufacturerId(row.id);
    setMakeOptions([]);
    setModelPicked(false);
  };

  const handleMakeChange = (value: string) => {
    setFields((prev) => ({ ...prev, make: value }));
    setManufacturerId(null);
    setModelOptions([]);
    setModelPicked(false);
  };

  const handleModelChange = (value: string) => {
    setFields((prev) => ({ ...prev, model: value }));
    setModelPicked(false);
  };

  const normQ = (v: string) => v.trim().toLowerCase();
  const visibleMakes = makeOptions.filter(
    (m) =>
      !normQ(fields.make) ||
      (m.description || "").toLowerCase().includes(normQ(fields.make)) ||
      (m.matchcode || "").toLowerCase().includes(normQ(fields.make)),
  );
  const visibleModels = modelPicked
    ? []
    : modelOptions
        .filter(
          (m) =>
            !normQ(fields.model) ||
            (m.description || "").toLowerCase().includes(normQ(fields.model)),
        )
        .slice(0, 60);

  useEffect(() => {
    if (isEdit) return;
    let cancelled = false;
    void fetchMyClientOrgs()
      .then((r) => {
        if (cancelled) return;
        const list = r.data ?? [];
        setOrgs(list);
        setOrgId((prev) => prev || list[0]?.organization_id || "");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isEdit]);

  const setField = (key: keyof GarageVehicleFormFields) => (value: string) =>
    setFields((prev) => ({ ...prev, [key]: value }));

  const applyCandidate = (
    c: VehicleDecodeCandidate,
    ctx: { vin?: string | null; plate?: string | null },
  ) => {
    setCandidate(c);
    setFields(mapCandidateToGarageForm(c, ctx.vin ?? "", ctx.plate ?? ""));
    setCandidates([]);
    setNotice("");
  };

  const runLookup = async () => {
    setError("");
    setNotice("");
    setCandidates([]);
    setCandidate(null);
    const kind = detectVehicleLookupKind(lookupInput);
    if (!kind) {
      setNotice(
        "Введите VIN, госномер или frame-номер — определим марку и модель автоматически.",
      );
      return;
    }
    const input = normalizedLookupInput(kind, lookupInput);
    if (!input) {
      setNotice("Введённые данные похожи на номер, но неполные.");
      return;
    }
    const carryInputToFields = (vin?: string | null, plate?: string | null) =>
      setFields((prev) => ({
        ...prev,
        vin: vin || prev.vin,
        plate: plate || prev.plate,
      }));

    setLookupKind(kind);
    setLookupBusy(true);
    try {
      const result = await decodeGarageVehicle(kind, input);
      const list = result.candidates ?? [];
      const ctx = {
        vin:
          result.vin ?? (kind === "vin" ? sanitizeVinInput(lookupInput) : null),
        plate:
          result.plate ??
          (kind === "plate" ? normalizePlate(lookupInput) : null),
      };
      if (!result.ok || list.length === 0) {
        // Каталог не ответил/не нашёл — подставляем номер в форму и даём заполнить вручную.
        carryInputToFields(ctx.vin, ctx.plate);
        setNotice(noticeFromDecode(result));
        return;
      }
      carryInputToFields(ctx.vin, ctx.plate);
      if (list.length === 1) {
        applyCandidate(list[0], ctx);
      } else {
        setCandidates(list);
        setNotice("Найдено несколько вариантов — выберите свой.");
      }
    } catch (e) {
      carryInputToFields(
        kind === "vin" ? sanitizeVinInput(lookupInput) : null,
        kind === "plate" ? normalizePlate(lookupInput) : null,
      );
      setNotice(describeError(e));
    } finally {
      setLookupBusy(false);
    }
  };

  // Открытие с prefillVin/prefillPlate (например, из VIN-каталога) — сразу декодируем.
  const autoLookupDone = useRef(false);
  useEffect(() => {
    if (isEdit || autoLookupDone.current) return;
    autoLookupDone.current = true;
    if (route.params?.prefillVin || route.params?.prefillPlate) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- разовый автозапуск декода
      void runLookup();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- разовый автозапуск при монтировании
  }, [isEdit]);

  const submit = async () => {
    setError("");
    const make = fields.make.trim();
    if (!make) {
      setError("Укажите марку автомобиля");
      return;
    }
    const yearNum = fields.year.trim() ? Number(fields.year) : null;
    if (
      yearNum != null &&
      (yearNum < 1900 || yearNum > 2100 || Number.isNaN(yearNum))
    ) {
      setError("Год — от 1900 до 2100");
      return;
    }
    const vinNorm = fields.vin.trim()
      ? (normalizeGarageVinOrNull(fields.vin) ??
        fields.vin.trim().toUpperCase())
      : null;
    if (fields.vin.trim() && !vinNorm) {
      setError("VIN должен содержать 11–17 символов (буквы и цифры)");
      return;
    }

    setBusy(true);
    try {
      if (editing) {
        await updateGarageVehicle(editing.id, editing.organization_id, {
          vin: vinNorm,
          make,
          model: fields.model.trim() || null,
          year: yearNum,
          color: fields.color.trim() || null,
          plate: fields.plate.trim() || null,
          notes: fields.notes.trim() || null,
        });
      } else {
        if (!orgId) {
          setError("Не удалось определить автосервис");
          setBusy(false);
          return;
        }
        const payload = mapCandidateToCreatePayload(
          candidate,
          {
            ...fields,
            vin: vinNorm ?? "",
            make,
          },
          {
            fromPlate: lookupKind === "plate",
            fromFrame: lookupKind === "frame",
            frameQuery: lookupKind === "frame" ? lookupInput.trim() : "",
          },
        );
        await createGarageVehicle(orgId, payload);
      }
      await invalidateEntities(["garage-vehicles"]);
      show(editing ? "Автомобиль обновлён" : "Автомобиль добавлен", "success");
      navigation.goBack();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const suggestList = (
    items: { id: number; label: string }[],
    onPick: (id: number) => void,
  ) => (
    <View
      className="mt-1"
      style={{
        maxHeight: 176,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 12,
        overflow: "hidden",
      }}
    >
      {items.map((item, idx) => (
        <Pressable
          key={item.id}
          onPress={() => onPick(item.id)}
          className="px-3 py-2.5"
          style={{
            borderTopWidth: idx === 0 ? 0 : 1,
            borderTopColor: colors.line,
          }}
        >
          <Text className="text-sm" style={{ color: colors.ink }}>
            {item.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );

  const fieldLabel = (label: string): ReactNode => (
    <Text
      className="mb-1.5 text-xs font-medium"
      style={{ color: colors.inkMuted }}
    >
      {label}
    </Text>
  );

  const inputStyle = {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    color: colors.ink,
    minHeight: 48,
  } as const;

  const field = (
    key: keyof GarageVehicleFormFields,
    label: string,
    opts: {
      keyboardType?: "default" | "number-pad" | "numbers-and-punctuation";
      autoCapitalize?: "none" | "sentences" | "characters";
      maxLength?: number;
      multiline?: boolean;
    } = {},
  ) => (
    <View key={key}>
      {fieldLabel(label)}
      <TextInput
        value={fields[key]}
        onChangeText={setField(key)}
        placeholder={label}
        placeholderTextColor={colors.inkFaint}
        keyboardType={opts.keyboardType ?? "default"}
        autoCapitalize={opts.autoCapitalize ?? "sentences"}
        autoCorrect={false}
        maxLength={opts.maxLength}
        multiline={opts.multiline}
        className="px-3.5 text-sm"
        style={[
          inputStyle,
          opts.multiline ? { minHeight: 72, textAlignVertical: "top" } : null,
        ]}
      />
    </View>
  );

  return (
    <Screen underHeader contentContainerStyle={{ paddingTop: 8 }}>
      <View className="gap-4">
        {!isEdit ? (
          <>
            <View>
              <Text
                className="mb-1.5 text-xs font-medium"
                style={{ color: colors.inkMuted }}
              >
                Подбор по VIN, госномеру или frame
              </Text>
              <View className="flex-row gap-2">
                <TextInput
                  value={lookupInput}
                  onChangeText={(t) => {
                    setLookupInput(t);
                    setCandidates([]);
                    setNotice("");
                  }}
                  placeholder="Например: WBA… или А123БВ77"
                  placeholderTextColor={colors.inkFaint}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={VIN_INPUT_MAX_LENGTH}
                  returnKeyType="search"
                  onSubmitEditing={() => void runLookup()}
                  className="flex-1 px-3.5 text-sm"
                  style={inputStyle}
                />
                <Pressable
                  onPress={() => void runLookup()}
                  disabled={lookupBusy}
                  className="items-center justify-center px-4"
                  style={{
                    backgroundColor: colors.brand,
                    borderRadius: 14,
                    opacity: lookupBusy ? 0.6 : 1,
                  }}
                >
                  {lookupBusy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text className="text-sm font-semibold text-white">
                      Найти
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>

            {notice ? (
              <Text className="text-sm" style={{ color: colors.warning }}>
                {notice}
              </Text>
            ) : null}

            {candidates.length > 0 ? (
              <View className="gap-2">
                {candidates.map((c, i) => (
                  <ListRow
                    key={`${c.catalog ?? ""}-${c.vehicle_id ?? i}`}
                    title={candidateLabel(c)}
                    subtitle={
                      [c.body, c.transmission].filter(Boolean).join(" · ") ||
                      undefined
                    }
                    onPress={() =>
                      applyCandidate(c, {
                        vin:
                          lookupKind === "vin"
                            ? sanitizeVinInput(lookupInput)
                            : undefined,
                        plate:
                          lookupKind === "plate"
                            ? normalizePlate(lookupInput)
                            : undefined,
                      })
                    }
                  />
                ))}
                <Pressable
                  onPress={() => {
                    setCandidates([]);
                    setCandidate(null);
                  }}
                  className="items-center py-2.5"
                  style={{
                    borderWidth: 1,
                    borderColor: colors.line,
                    borderRadius: 14,
                    backgroundColor: colors.surface,
                  }}
                >
                  <Text className="text-sm font-medium" style={{ color: colors.ink }}>
                    Заполнить вручную
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {orgs.length > 1 ? (
              <View>
                <Text
                  className="mb-1.5 text-xs font-medium"
                  style={{ color: colors.inkMuted }}
                >
                  Автосервис
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {orgs.map((o) => {
                    const active = o.organization_id === orgId;
                    return (
                      <Chip
                        key={o.organization_id}
                        title={o.organization_name ?? o.organization_id}
                        active={active}
                        onPress={() => setOrgId(o.organization_id)}
                      />
                    );
                  })}
                </View>
              </View>
            ) : null}
          </>
        ) : null}

        <View>
          {fieldLabel("Марка *")}
          <TextInput
            value={fields.make}
            onChangeText={handleMakeChange}
            placeholder="Марка"
            placeholderTextColor={colors.inkFaint}
            autoCorrect={false}
            maxLength={80}
            className="px-3.5 text-sm"
            style={inputStyle}
          />
          {manufacturerId == null && visibleMakes.length > 0
            ? suggestList(
                visibleMakes.slice(0, 8).map((m) => ({
                  id: m.id,
                  label: m.description || m.matchcode || "",
                })),
                (id) => {
                  const row = visibleMakes.find((m) => m.id === id);
                  if (row) pickManufacturer(row);
                },
              )
            : null}
        </View>
        <View>
          {fieldLabel("Модель")}
          <TextInput
            value={fields.model}
            onChangeText={handleModelChange}
            placeholder="Модель"
            placeholderTextColor={colors.inkFaint}
            autoCorrect={false}
            maxLength={80}
            className="px-3.5 text-sm"
            style={inputStyle}
          />
          {visibleModels.length > 0
            ? suggestList(
                visibleModels.slice(0, 8).map((m) => ({
                  id: m.id,
                  label: m.description || "",
                })),
                (id) => {
                  const row = visibleModels.find((m) => m.id === id);
                  if (row) {
                    setFields((prev) => ({
                      ...prev,
                      model: row.description || prev.model,
                    }));
                    setModelPicked(true);
                  }
                },
              )
            : null}
        </View>
        <View className="flex-row gap-3">
          <View className="flex-1">
            {field("year", "Год", {
              keyboardType: "number-pad",
              maxLength: 4,
            })}
          </View>
          <View className="flex-[2]">
            {field("color", "Цвет", { maxLength: 40 })}
          </View>
        </View>
        {field("plate", "Госномер", {
          autoCapitalize: "characters",
          maxLength: 20,
        })}
        {field("vin", "VIN / frame", {
          autoCapitalize: "characters",
          maxLength: VIN_INPUT_MAX_LENGTH,
        })}
        {field("notes", "Заметки", { multiline: true })}

        {error ? (
          <Text className="text-sm" style={{ color: colors.danger }}>
            {error}
          </Text>
        ) : null}

        <Button
          title={editing ? "Сохранить изменения" : "Добавить автомобиль"}
          onPress={() => void submit()}
          loading={busy}
        />
      </View>
    </Screen>
  );
}
