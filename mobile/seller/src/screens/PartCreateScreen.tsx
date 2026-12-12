import { useState } from "react";
import { FlatList, Image, Modal, Pressable, View } from "react-native";
import {
  useNavigation,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";

import { describeError } from "@sg/shared/api/errors";
import {
  ListRow,
  Screen,
  SkeletonRows,
  useToast,
} from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";

import {
  createPendingProduct,
  fetchPartTypes,
  fetchStorageLocations,
  invalidateProducts,
  uploadTempPhoto,
} from "../api/products";
import type { RootStackParamList } from "../navigation/types";
import {
  Camera,
  Images,
  Square,
  SquareCheck,
} from "lucide-react-native";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";

export function PartCreateScreen() {
  const { colors } = useTheme();
  const { show } = useToast();
  const queryClient = useQueryClient();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const locations = useQuery({
    queryKey: ["storage-locations"],
    queryFn: fetchStorageLocations,
  });
  const partTypes = useQuery({
    queryKey: ["part-types"],
    queryFn: fetchPartTypes,
  });

  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [article, setArticle] = useState("");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [description, setDescription] = useState("");
  const [isNew, setIsNew] = useState(false);
  const [locationId, setLocationId] = useState<number | null>(null);
  const [partTypeId, setPartTypeId] = useState<number | null>(null);
  const [picker, setPicker] = useState<"location" | "partType" | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const inputStyle = {
    backgroundColor: colors.surfaceSubtle,
    color: colors.ink,
  } as const;

  const pickPhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      quality: 0.8,
    });
    if (!result.canceled) {
      setPhotos((prev) => [...prev, ...result.assets.map((a) => a.uri)]);
    }
  };

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      show("Нет доступа к камере", "error");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    if (!result.canceled) {
      setPhotos((prev) => [...prev, ...result.assets.map((a) => a.uri)]);
    }
  };

  const submit = async () => {
    setError("");
    const priceNum = Number(price.replace(",", "."));
    const qtyNum = parseInt(quantity, 10) || 0;
    if (
      !name.trim() ||
      !brand.trim() ||
      !article.trim() ||
      Number.isNaN(priceNum) ||
      priceNum < 0
    ) {
      setError("Заполните название, бренд, артикул и корректную цену");
      return;
    }
    if (!locationId) {
      setError("Выберите место хранения");
      return;
    }
    if (!partTypeId) {
      setError("Выберите вид запчасти");
      return;
    }
    setBusy(true);
    try {
      const tempPhotos: string[] = [];
      for (const uri of photos) {
        const res = await uploadTempPhoto(uri);
        tempPhotos.push(res.temp_path);
      }
      await createPendingProduct({
        name: name.trim(),
        brand: brand.trim(),
        article: article.trim(),
        description: description.trim() || undefined,
        is_new: isNew,
        price: priceNum,
        quantity: qtyNum,
        storage_location_id: locationId,
        part_type_id: partTypeId,
        photos: tempPhotos.length ? tempPhotos : undefined,
      });
      await invalidateProducts();
      void queryClient.invalidateQueries({ queryKey: ["pending-products"] });
      show("Отправлено на модерацию", "success");
      navigation.replace("PendingParts");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const locationName =
    locations.data?.data?.find((l) => l.id === locationId)?.name ??
    locations.data?.data?.find((l) => l.id === locationId)?.address;
  const partTypeName = partTypes.data?.data?.find(
    (t) => t.id === partTypeId,
  )?.name;

  return (
    <Screen>
      <View className="gap-3">
        <View className="flex-row flex-wrap gap-2">
          {photos.map((uri) => (
            <Pressable
              key={uri}
              onPress={() =>
                setPhotos((prev) => prev.filter((u) => u !== uri))
              }
            >
              <Image source={{ uri }} className="h-20 w-20 rounded-xl" />
            </Pressable>
          ))}
          <Pressable
            onPress={takePhoto}
            className="h-20 w-20 items-center justify-center"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 17,
            }}
          >
            <Camera size={22} color={colors.inkMuted}  />
          </Pressable>
          <Pressable
            onPress={pickPhoto}
            className="h-20 w-20 items-center justify-center"
            style={{
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 17,
            }}
          >
            <Images size={22} color={colors.inkMuted}  />
          </Pressable>
        </View>
        <Text className="-mt-1 text-xs" style={{ color: colors.inkFaint }}>
          Фото: камера или галерея, нажатие удаляет
        </Text>

        {(
          [
            ["Название", name, setName],
            ["Бренд", brand, setBrand],
            ["Артикул", article, setArticle],
            ["Цена, ₽", price, setPrice],
            ["Количество, шт", quantity, setQuantity],
          ] as const
        ).map(([placeholder, value, setter]) => (
          <TextInput
            key={placeholder}
            value={value}
            onChangeText={setter}
            placeholder={placeholder}
            placeholderTextColor={colors.inkFaint}
            editable={!busy}
            keyboardType={
              placeholder.startsWith("Цена") || placeholder.startsWith("Колич")
                ? "numeric"
                : "default"
            }
            className="rounded-xl px-4 py-3 text-base"
            style={inputStyle}
          />
        ))}

        <ListRow
          title={locationName || "Место хранения"}
          subtitle={locationId ? "Выбрано" : "Обязательно"}
          onPress={() => setPicker("location")}
        />
        <ListRow
          title={partTypeName || "Тип запчасти"}
          subtitle={partTypeId ? "Выбрано" : "Обязательно"}
          onPress={() => setPicker("partType")}
        />

        <Pressable
          onPress={() => setIsNew((v) => !v)}
          className="flex-row items-center px-4 py-3"
          style={{
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 17,
          }}
        >
          {isNew ? (
              <SquareCheck
            size={20}
            color={colors.brand}
           />
            ) : (
              <Square
            size={20}
            color={colors.brand}
           />
            )}
          <Text className="ml-2 text-sm" style={{ color: colors.ink }}>
            Новая запчасть (не б/у)
          </Text>
        </Pressable>

        <TextInput
          value={description}
          onChangeText={setDescription}
          placeholder="Описание"
          placeholderTextColor={colors.inkFaint}
          editable={!busy}
          multiline
          numberOfLines={3}
          className="rounded-xl px-4 py-3 text-base"
          style={inputStyle}
        />

        {error ? (
          <Text className="text-sm" style={{ color: colors.danger }}>
            {error}
          </Text>
        ) : null}

        <Pressable
          onPress={submit}
          disabled={busy}
          className="items-center rounded-xl py-3.5"
          style={{ backgroundColor: colors.brand, opacity: busy ? 0.6 : 1 }}
        >
          <Text className="text-base font-semibold text-white">
            {busy ? "Отправка…" : "Отправить на модерацию"}
          </Text>
        </Pressable>
      </View>

      <Modal
        visible={picker !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPicker(null)}
      >
        <Pressable
          className="flex-1 items-center justify-center bg-black/40 p-6"
          onPress={() => setPicker(null)}
        >
          <Pressable
            className="w-full max-w-sm rounded-2xl p-2"
            style={{ backgroundColor: colors.surface }}
            onPress={(e) => e.stopPropagation()}
          >
            {(picker === "location" && locations.isLoading) ||
            (picker === "partType" && partTypes.isLoading) ? (
              <SkeletonRows count={4} />
            ) : (
              <FlatList
                data={
                  (picker === "location"
                    ? (locations.data?.data ?? [])
                    : (partTypes.data?.data ?? [])) as {
                    id: number;
                    name?: string | null;
                    address?: string | null;
                  }[]
                }
                keyExtractor={(item) => String(item.id)}
                style={{ maxHeight: 420 }}
                renderItem={({ item }) => (
                  <ListRow
                    title={item.name || item.address || `#${item.id}`}
                    onPress={() => {
                      if (picker === "location") setLocationId(item.id);
                      else setPartTypeId(item.id);
                      setPicker(null);
                    }}
                  />
                )}
                ListEmptyComponent={
                  <Text
                    className="py-6 text-center text-sm"
                    style={{ color: colors.inkMuted }}
                  >
                    Список пуст
                  </Text>
                }
              />
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}
