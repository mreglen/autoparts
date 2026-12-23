import { useContext, type ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  View,
  type ScrollViewProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { HeaderHeightContext } from "@react-navigation/elements";

import { useTheme } from "../../theme/useTheme";
import { spacing } from "../../theme/tokens";
import { FieldNavProvider, useKeyboardReveal } from "./FieldNav";

// Экран по Penpot: фон #f4f7fa (background), контентные отступы 20px по краям.
// Карточки белые поверх фона.

interface ScreenProps extends ScrollViewProps {
  children: ReactNode;
  scroll?: boolean;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  /** Белый фон вместо фирменного #f4f7fa (редкие случаи). */
  plain?: boolean;
  /** Экран под нативной шапкой стека: верхний inset уже учтён ею,
   *  повторный отступ даёт большую пустую полосу над контентом. */
  underHeader?: boolean;
}

export function Screen({
  children,
  scroll = true,
  contentContainerStyle,
  onRefresh,
  refreshing = false,
  plain = false,
  underHeader = false,
  onScroll,
  ...rest
}: ScreenProps) {
  const { colors } = useTheme();
  const { scrollRef, onScroll: trackScroll, reveal } = useKeyboardReveal();
  // JS-стек предоставляет высоту шапки через контекст — тоже считаем,
  // что экран под шапкой (для native-stack проп передаётся явно).
  const headerHeight = useContext(HeaderHeightContext);
  const insetTop =
    !underHeader && !(typeof headerHeight === "number" && headerHeight > 0);
  const body = scroll ? (
    <ScrollView
      ref={scrollRef}
      className="flex-1"
      style={{ flex: 1 }}
      contentContainerStyle={[
        { padding: spacing.screenX, paddingBottom: 32 },
        contentContainerStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      // Android: inset даёт досроллить нижние поля над клавиатуру. На iOS не
      // включаем — viewport уже сжимает KeyboardAvoidingView, двойная
      // компенсация давала заметный скачок контента при открытии клавиатуры.
      automaticallyAdjustKeyboardInsets={Platform.OS === "android"}
      scrollEventThrottle={16}
      onScroll={(e) => {
        trackScroll(e);
        onScroll?.(e);
      }}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.brand}
          />
        ) : undefined
      }
      {...rest}
    >
      {children}
    </ScrollView>
  ) : (
    <View
      className="flex-1"
      style={[
        { flex: 1, padding: spacing.screenX },
        contentContainerStyle as object,
      ]}
    >
      {children}
    </View>
  );
  return (
    <SafeAreaView
      className="flex-1"
      style={{
        flex: 1,
        backgroundColor: plain ? colors.surface : colors.background,
      }}
      // underHeader-экраны — стековые, без таб-бара: нижний inset (домашний
      // индикатор) нужен, иначе зафиксированные кнопки уходят под край экрана.
      edges={insetTop ? ["top", "left", "right"] : ["left", "right", "bottom"]}
    >
      {/* iOS: при появлении клавиатуры сжимаем вьюпорт, поля не уходят под неё.
          На Android работает windowSoftInputMode=adjustResize.
          FieldNavProvider даёт панель «пред/след поле + свернуть» и досролл
          до поля, если клавиатура его перекрыла. */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <FieldNavProvider onReveal={scroll ? reveal : undefined}>
          {body}
        </FieldNavProvider>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
