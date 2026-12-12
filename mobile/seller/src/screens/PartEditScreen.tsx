import { useState } from "react";
import { Pressable, View } from "react-native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { describeError } from "@sg/shared/api/errors";
import { Screen, SkeletonRows, useToast } from "@sg/shared/components/ui";
import { useTheme } from "@sg/shared/theme/useTheme";

import {
  fetchProduct,
  invalidateProducts,
  updateProduct,
  updateProductQuantity,
  type Product,
} from "../api/products";
import type { RootStackParamList } from "../navigation/types";
import { AppText as Text, AppTextInput as TextInput } from "@sg/shared/components/ui";

function PartEditForm({ id, product }: { id: number; product: Product }) {
  const { colors } = useTheme();
  const { show } = useToast();
  const queryClient = useQueryClient();

  const [name, setName] = useState(product.name ?? "");
  const [brand, setBrand] = useState(product.brand ?? "");
  const [article, setArticle] = useState(product.article ?? "");
  const [price, setPrice] = useState(
    product.price != null ? String(product.price) : "",
  );
  const [quantity, setQuantity] = useState(
    product.quantity != null ? String(product.quantity) : "",
  );
  const [description, setDescription] = useState(product.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const inputStyle = {
    backgroundColor: colors.surfaceSubtle,
    color: colors.ink,
  } as const;

  const submit = async () => {
    setError("");
    const priceNum = Number(price.replace(",", "."));
    const qtyNum = parseInt(quantity, 10);
    if (!name.trim() || Number.isNaN(priceNum) || priceNum < 0) {
      setError("Заполните название и корректную цену");
      return;
    }
    setBusy(true);
    try {
      await updateProduct(id, {
        name: name.trim(),
        brand: brand.trim() || null,
        article: article.trim() || null,
        price: priceNum,
        description: description.trim() || null,
      });
      if (!Number.isNaN(qtyNum)) {
        await updateProductQuantity(id, qtyNum);
      }
      await invalidateProducts();
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      show("Сохранено", "success");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="gap-3">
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
      <TextInput
        value={description}
        onChangeText={setDescription}
        placeholder="Описание"
        placeholderTextColor={colors.inkFaint}
        editable={!busy}
        multiline
        numberOfLines={4}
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
          {busy ? "Сохранение…" : "Сохранить"}
        </Text>
      </Pressable>
    </View>
  );
}

export function PartEditScreen() {
  const route = useRoute<RouteProp<RootStackParamList, "PartEdit">>();
  const id = route.params.id;

  const query = useQuery({
    queryKey: ["products", "detail", id],
    queryFn: () => fetchProduct(id),
  });

  if (query.isLoading || !query.data) {
    return (
      <Screen>
        <SkeletonRows count={6} />
      </Screen>
    );
  }

  return (
    <Screen>
      <PartEditForm key={id} id={id} product={query.data} />
    </Screen>
  );
}
