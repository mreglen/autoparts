/* eslint-disable react-hooks/refs, react-hooks/immutability -- реестр полей намеренно ref-based: порядок полей = порядок монтирования, панель читает его при смене фокуса */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import {
  Dimensions,
  InputAccessoryView,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Check, ChevronDown, ChevronUp } from "lucide-react-native";

import { useTheme } from "../../theme/useTheme";
import { AppText as Text } from "./AppText";

// Панель навигации по полям, как у iOS: стрелки «предыдущее/следующее поле»
// и галочка «свернуть клавиатуру». На iOS — нативный InputAccessoryView над
// клавиатурой (по одному на КАЖДОЕ поле: с RN 0.76 общий inputAccessoryViewID
// для нескольких инпутов работает только на первом — rn#47865). На Android
// нативного аналога нет — панель плавает у нижнего края окна (adjustResize
// сжимает его над клавиатурой); та же плавающая панель используется внутри
// RN Modal (окно диалога не сжимается и iOS-accessory там не показывается).

type TextInputInstance = ComponentRef<typeof TextInput>;
type InputRef = RefObject<TextInputInstance | null>;

interface FieldHandle {
  setFocusable(focusable: boolean): void;
  unregister(): void;
}

interface FieldNavCtx {
  register(input: InputRef, focusable: boolean): FieldHandle;
  notifyFocus(input: InputRef): void;
  notifyBlur(input: InputRef): void;
  /** iOS (вне модальных окон): JSX панели — поле рендерит его внутри своего
   *  InputAccessoryView. */
  barContent?: ReactNode;
}

export const FieldNavContext = createContext<FieldNavCtx | null>(null);

interface Field {
  id: number;
  ref: InputRef;
  focusable: boolean;
}

let nextFieldId = 0;

// Высота панели с отступами: столько места оставляем над клавиатурой при
// автоскролле, чтобы поле не пряталось под панелью.
export const BAR_HEIGHT = 56;
const REVEAL_GAP = 8;

const ICON_ON = "#ffffff";
const ICON_OFF = "rgba(255,255,255,0.35)";

export interface FieldNavProviderProps {
  children: ReactNode;
  /** Сдвинуть контент на dy, чтобы поле оказалось над клавиатурой (см. useKeyboardReveal). */
  onReveal?: (dy: number) => void;
  /** Панель внутри RN Modal (шторка): окно диалога не сжимается —
   *  бар поднимаем на высоту клавиатуры. На iOS в модалке нативный
   *  accessory не показывается — используем плавающую панель как на Android. */
  modal?: boolean;
}

export function FieldNavProvider({
  children,
  onReveal,
  modal = false,
}: FieldNavProviderProps) {
  const fieldsRef = useRef<Field[]>([]);
  const focusedRef = useRef<number | null>(null);
  const kbHeightRef = useRef(0);
  // Верх клавиатуры в координатах экрана (endCoordinates.screenY) — надёжнее,
  // чем высота: на Android с edge-to-edge окно не ресайзится и высота ≠ офсету.
  const kbScreenYRef = useRef(0);
  const lastKbRef = useRef({ height: 0, screenY: 0 });
  const [focusedId, setFocusedId] = useState<number | null>(null);
  const [kbHeight, setKbHeight] = useState(0);
  const [kbScreenY, setKbScreenY] = useState(0);
  // Панель показываем с момента фокуса поля, а не после keyboardDidShow —
  // иначе она всплывала с задержкой и заметно «дёргалась». DidHide
  // запоминаем: если клавиатуру закрыли жестом, а поле ещё сфокусировано,
  // панель не должна висеть над пустым местом.
  const [kbDismissed, setKbDismissed] = useState(false);
  const { height: windowHeight } = useWindowDimensions();
  const { isDark } = useTheme();

  const revealInput = useCallback(
    (input: TextInputInstance | null) => {
      if (!input || !onReveal) return;
      const kb = kbHeightRef.current;
      // Низ видимой области: при ресайзе окна (Android ≤14 / iOS) это низ окна,
      // при edge-to-edge оверлее — верх клавиатуры; iOS screenY уже включает
      // высоту нативного accessory-бара.
      const winH = Dimensions.get("window").height;
      const visibleBottom =
        kb > 0 ? Math.min(winH, kbScreenYRef.current || winH) : winH;
      // Плавающая панель (Android/Modal) висит над клавиатурой поверх контента —
      // поле не должно попадать под неё.
      const barInset = Platform.OS === "ios" && !modal ? 0 : BAR_HEIGHT;
      const occludedBottom = visibleBottom - (kb > 0 ? barInset : 0);
      input.measureInWindow((_x, y, _w, h) => {
        const over = y + h + REVEAL_GAP - occludedBottom;
        if (over > 0) onReveal(over);
      });
    },
    [onReveal, modal],
  );

  const revealFocused = useCallback(() => {
    const entry = fieldsRef.current.find((f) => f.id === focusedRef.current);
    requestAnimationFrame(() => revealInput(entry?.ref.current ?? null));
  }, [revealInput]);

  useEffect(() => {
    const onShow = (e: {
      endCoordinates: { height: number; screenY: number };
    }) => {
      kbHeightRef.current = e.endCoordinates.height;
      kbScreenYRef.current = e.endCoordinates.screenY;
      lastKbRef.current = {
        height: e.endCoordinates.height,
        screenY: e.endCoordinates.screenY,
      };
      setKbHeight(e.endCoordinates.height);
      setKbScreenY(e.endCoordinates.screenY);
      setKbDismissed(false);
    };
    const onHide = () => {
      kbHeightRef.current = 0;
      kbScreenYRef.current = 0;
      setKbHeight(0);
      setKbScreenY(0);
      setKbDismissed(true);
    };
    const subs = [
      Keyboard.addListener(
        Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
        onShow,
      ),
      // Финальный кадр: высота с учётом accessory и время доделать скролл.
      Keyboard.addListener("keyboardDidShow", (e) => {
        onShow(e);
        revealFocused();
      }),
      Keyboard.addListener(
        Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
        onHide,
      ),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [revealFocused]);

  const register = useCallback(
    (input: InputRef, focusable: boolean): FieldHandle => {
      const entry: Field = { id: ++nextFieldId, ref: input, focusable };
      fieldsRef.current.push(entry);
      return {
        // Обновление на месте, без перерегистрации: порядок полей в панели
        // остаётся стабильным при переключении editable.
        setFocusable: (f) => {
          entry.focusable = f;
        },
        unregister: () => {
          fieldsRef.current = fieldsRef.current.filter(
            (f) => f.id !== entry.id,
          );
          if (focusedRef.current === entry.id) focusedRef.current = null;
        },
      };
    },
    [],
  );

  const notifyFocus = useCallback(
    (input: InputRef) => {
      const entry = fieldsRef.current.find((f) => f.ref === input);
      if (!entry) return;
      focusedRef.current = entry.id;
      setFocusedId(entry.id);
      setKbDismissed(false);
      if (kbHeightRef.current > 0) {
        requestAnimationFrame(() => revealInput(input.current));
      }
    },
    [revealInput],
  );

  const notifyBlur = useCallback((input: InputRef) => {
    const entry = fieldsRef.current.find((f) => f.ref === input);
    if (entry && focusedRef.current === entry.id) {
      focusedRef.current = null;
      setFocusedId(null);
    }
  }, []);

  const step = useCallback((delta: 1 | -1) => {
    const fields = fieldsRef.current.filter((f) => f.focusable);
    if (!fields.length) return;
    const i = fields.findIndex((f) => f.id === focusedRef.current);
    const next =
      i < 0 ? fields[delta > 0 ? 0 : fields.length - 1] : fields[i + delta];
    next?.ref.current?.focus();
  }, []);

  const focusables = fieldsRef.current.filter((f) => f.focusable);
  const fi = focusables.findIndex((f) => f.id === focusedId);
  const canPrev = fi > 0;
  const canNext =
    focusables.length > 0 && (fi < 0 || fi < focusables.length - 1);

  const bar = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        marginHorizontal: 8,
        marginVertical: 6,
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 22,
        backgroundColor: "#232326",
      }}
    >
      <Pressable
        onPress={() => step(-1)}
        disabled={!canPrev}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Предыдущее поле"
        style={{ padding: 6 }}
      >
        <ChevronUp size={24} color={canPrev ? ICON_ON : ICON_OFF} />
      </Pressable>
      <Pressable
        onPress={() => step(1)}
        disabled={!canNext}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Следующее поле"
        style={{ padding: 6 }}
      >
        <ChevronDown size={24} color={canNext ? ICON_ON : ICON_OFF} />
      </Pressable>
      <View style={{ flex: 1 }} />
      <Pressable
        onPress={() => Keyboard.dismiss()}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Свернуть клавиатуру"
        style={{ padding: 6 }}
      >
        <Check size={24} color={ICON_ON} />
      </Pressable>
    </View>
  );

  // iOS: панель в стиле встроенной системной — полоса во всю ширину на
  // фоне accessory-хрома: стрелки ‹ › слева, «Готово» жирным справа.
  const iosLabel = isDark ? "#f5f5f7" : "#1c1c1e";
  const iosDisabled = isDark ? "rgba(245,245,247,0.3)" : "rgba(60,60,67,0.3)";
  const iosBar = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 8,
        height: 44,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Pressable
          onPress={() => step(-1)}
          disabled={!canPrev}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Предыдущее поле"
          style={{ padding: 8 }}
        >
          <ChevronUp size={22} color={canPrev ? iosLabel : iosDisabled} />
        </Pressable>
        <Pressable
          onPress={() => step(1)}
          disabled={!canNext}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Следующее поле"
          style={{ padding: 8 }}
        >
          <ChevronDown size={22} color={canNext ? iosLabel : iosDisabled} />
        </Pressable>
      </View>
      <View style={{ flex: 1 }} />
      <Pressable
        onPress={() => Keyboard.dismiss()}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Готово"
        style={{ paddingVertical: 8, paddingHorizontal: 10 }}
      >
        <Text style={{ fontSize: 16, fontWeight: "700", color: iosLabel }}>
          Готово
        </Text>
      </Pressable>
    </View>
  );

  const ctx = useMemo<FieldNavCtx>(
    () => ({
      register,
      notifyFocus,
      notifyBlur,
      // На iOS панель нативная — у каждого поля своя; в модалке она не
      // показывается — там плавающий бар, barContent полям не нужен.
      barContent: Platform.OS === "ios" && !modal ? iosBar : undefined,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- iosBar собирается из canPrev/canNext/iosLabel
    [register, notifyFocus, notifyBlur, modal, canPrev, canNext, iosLabel, iosDisabled],
  );

  // Плавающая панель: Android — всегда (нативного accessory нет), iOS — только
  // внутри Modal. Показываем и до keyboardDidShow (по факту фокуса, по последней
  // известной геометрии) — плавный подъём вместо внезапного появления.
  const showFloatingBar =
    focusables.length > 0 &&
    (kbHeight > 0 || (focusedId != null && !kbDismissed));
  // Отступ от низа окна до верха клавиатуры. При adjustResize окно уже сжато
  // до верха клавиатуры → офсет 0; при edge-to-edge оверлее и в Modal окно
  // полное → офсет = высоте перекрытия. До keyboardDidShow берём прошлую
  // геометрию клавиатуры.
  const kbTopY =
    kbHeight > 0
      ? kbScreenY
      : focusedId != null && !kbDismissed
        ? lastKbRef.current.screenY
        : 0;
  const barOffset = kbTopY > 0 ? Math.max(0, windowHeight - kbTopY) : 0;

  return (
    <FieldNavContext.Provider value={ctx}>
      {children}
      {(Platform.OS === "android" || modal) && showFloatingBar ? (
        // Панель висит ровно над клавиатурой и поверх контента — она может
        // накрывать прижатые к низу элементы, для них это компенсируется
        // своими средствами (KAV в чате, инсеты скролла в формах).
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: barOffset,
          }}
        >
          {bar}
        </View>
      ) : null}
    </FieldNavContext.Provider>
  );
}

/** Ссылка на ScrollView + текущий offset + сдвиг на dy — для Screen/Sheet,
 *  чтобы провайдер мог досроллить до поля, укрытого клавиатурой. */
export function useKeyboardReveal() {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollY = useRef(0);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
  }, []);
  const reveal = useCallback((dy: number) => {
    scrollRef.current?.scrollTo({
      y: scrollY.current + dy,
      animated: true,
    });
  }, []);
  return { scrollRef, onScroll, reveal };
}

/** Подключение поля к панели: регистрация в провайдере, собственный
 *  InputAccessoryView (iOS) и уведомления о фокусе. Без провайдера выше —
 *  пустые no-op. */
export function useFieldNavInput<T extends TextInputInstance>(
  forwardedRef: Ref<T> | undefined,
  focusable = true,
) {
  const ctx = useContext(FieldNavContext);
  const innerRef = useRef<T>(null);
  const accessoryId = `sg-fieldnav-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const handleRef = useRef<FieldHandle | null>(null);
  // ctx меняется при каждом фокусе (barContent) — регистрируемся только по
  // стабильному register, иначе поле перемонтировалось бы в конец очереди.
  const registerField = ctx?.register;
  useEffect(() => {
    handleRef.current = registerField?.(innerRef, focusable) ?? null;
    return () => {
      handleRef.current?.unregister();
      handleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- focusable обновляется через setFocusable ниже
  }, [registerField]);
  useEffect(() => {
    handleRef.current?.setFocusable(focusable);
  }, [focusable]);
  const ref = useCallback(
    (node: T | null) => {
      (innerRef as { current: T | null }).current = node;
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef) {
        (forwardedRef as { current: T | null }).current = node;
      }
    },
    [forwardedRef],
  );
  const showAccessory = Platform.OS === "ios" && ctx?.barContent != null;
  return {
    ref,
    inputAccessoryViewID: showAccessory ? accessoryId : undefined,
    accessoryView: showAccessory ? (
      <InputAccessoryView nativeID={accessoryId} backgroundColor="transparent">
        {ctx?.barContent}
      </InputAccessoryView>
    ) : null,
    onFocus: () => ctx?.notifyFocus(innerRef),
    onBlur: () => ctx?.notifyBlur(innerRef),
  };
}
