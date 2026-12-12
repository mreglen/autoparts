import { View } from "react-native";
import { Search, X } from "lucide-react-native";

import { useTheme } from "../../theme/useTheme";
import { AppTextInput } from "./AppText";

// Поле поиска по Penpot «input / Поиск»: h=48, radius=14, белое,
// border 1px #dce4ec, иконка search слева, placeholder 14/400 #64748b.

export function SearchField({
  value,
  onChangeText,
  placeholder,
  className = "mb-3",
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      className={`flex-row items-center gap-2 px-3.5 ${className}`}
      style={{
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 14,
        height: 48,
      }}
    >
      <Search size={18} color={colors.inkMuted} />
      <AppTextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.inkMuted}
        className="flex-1"
        style={{ color: colors.ink, fontSize: 14, lineHeight: 18 }}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
      />
      {value ? (
        <X
          size={18}
          color={colors.inkMuted}
          onPress={() => onChangeText("")}
        />
      ) : null}
    </View>
  );
}
