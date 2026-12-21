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
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Check, ChevronDown, ChevronUp } from "lucide-react-native";

// Панель навигации по полям, как у iOS: стрелки «предыдущее/следующее поле»
// и галочка «свернуть клавиатуру». На iOS — нативный InputAccessoryView над
// клавиатурой; на Android нативного аналога нет — панель плавает у нижнего
// края окна (adjustResize сжимает его над клавиатурой), а внутри RN Modal —
// на высоте клавиатуры, т.к. окно диалога не сжимается.

type TextInputInstance = ComponentRef<typeof TextInput>;
type InputRef = RefObject<TextInputInstance | null>;

interface FieldNavCtx {
  /** iOS: nativeID для связки TextInput ↔ InputAccessoryView. */
  accessoryId?: string;
  register(input: InputRef, focusable: boolean): () => void;
  notifyFocus(input: InputRef): void;
  notifyBlur(input: InputRef): void;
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
const BAR_HEIGHT = 56;
const REVEAL_GAP = 8;

const ICON_ON = "#ffffff";
const ICON_OFF = "rgba(255,255,255,0.35)";

export interface FieldNavProviderProps {
  children: ReactNode;
  /** Сдвинуть контент на dy, чтобы поле оказалось над клавиатурой (см. useKeyboardReveal). */
  onReveal?: (dy: number) => void;
  /** Панель внутри RN Modal (шторка): окно диалога на Android не сжимается —
   *  бар поднимаем на высоту клавиатуры. */
  modal?: boolean;
}

export function FieldNavProvider({
  children,
  onReveal,
  modal = false,
}: FieldNavProviderProps) {
  const accessoryId = `sg-fieldnav-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const fieldsRef = useRef<Field[]>([]);
  const focusedRef = useRef<number | null>(null);
  const kbHeightRef = useRef(0);
  const [focusedId, setFocusedId] = useState<number | null>(null);
  const [kbHeight, setKbHeight] = useState(0);

  const revealInput = useCallback(
    (input: TextInputInstance | null) => {
      if (!input || !onReveal) return;
      const kb = kbHeightRef.current;
      // iOS окно не сжимается — верх клавиатуры = низ окна минус её высота;
      // Android окно уже сжато — клавиатура начинается у его нижнего края
      // (внутри Modal окно тоже не сжато — вычитаем высоту как на iOS).
      const shrunk = Platform.OS === "android" && !modal;
      const occludedBottom =
        Dimensions.get("window").height - (shrunk ? 0 : kb) - BAR_HEIGHT;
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
    const onShow = (e: { endCoordinates: { height: number } }) => {
      kbHeightRef.current = e.endCoordinates.height;
      setKbHeight(e.endCoordinates.height);
    };
    const onHide = () => {
      kbHeightRef.current = 0;
      setKbHeight(0);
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

  const register = useCallback((ref: InputRef, focusable: boolean) => {
    const entry: Field = { id: ++nextFieldId, ref, focusable };
    fieldsRef.current.push(entry);
    return () => {
      fieldsRef.current = fieldsRef.current.filter((f) => f.id !== entry.id);
      if (focusedRef.current === entry.id) focusedRef.current = null;
    };
  }, []);

  const notifyFocus = useCallback(
    (input: InputRef) => {
      const entry = fieldsRef.current.find((f) => f.ref === input);
      if (!entry) return;
      focusedRef.current = entry.id;
      setFocusedId(entry.id);
      if (kbHeightRef.current > 0) {
        requestAnimationFrame(() => revealInput(input.current));
      }
    },
    [revealInput],
  );

  const notifyBlur = useCallback((input: InputRef) => {
    const entry = fieldsRef.current.find((f) => f.ref === input);
    if (entry && focusedRef.current === entry.id) focusedRef.current = null;
  }, []);

  const step = useCallback((delta: 1 | -1) => {
    const fields = fieldsRef.current.filter((f) => f.focusable);
    if (!fields.length) return;
    const i = fields.findIndex((f) => f.id === focusedRef.current);
    const next =
      i < 0 ? fields[delta > 0 ? 0 : fields.length - 1] : fields[i + delta];
    next?.ref.current?.focus();
  }, []);

  const ctx = useMemo<FieldNavCtx>(
    () => ({
      accessoryId: Platform.OS === "ios" ? accessoryId : undefined,
      register,
      notifyFocus,
      notifyBlur,
    }),
    [accessoryId, register, notifyFocus, notifyBlur],
  );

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

  return (
    <FieldNavContext.Provider value={ctx}>
      {children}
      {Platform.OS === "ios" ? (
        <InputAccessoryView
          nativeID={accessoryId}
          backgroundColor="transparent"
        >
          {bar}
        </InputAccessoryView>
      ) : kbHeight > 0 && focusables.length > 0 ? (
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: modal ? kbHeight : 0,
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

/** Подключение поля к панели: регистрация в провайдере, accessory id (iOS)
 *  и уведомления о фокусе. Без провайдера выше — пустые no-op. */
export function useFieldNavInput<T extends TextInputInstance>(
  forwardedRef: Ref<T> | undefined,
  focusable = true,
) {
  const ctx = useContext(FieldNavContext);
  const innerRef = useRef<T>(null);
  useEffect(() => ctx?.register(innerRef, focusable), [ctx, focusable]);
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
  return {
    ref,
    inputAccessoryViewID: ctx?.accessoryId,
    onFocus: () => ctx?.notifyFocus(innerRef),
    onBlur: () => ctx?.notifyBlur(innerRef),
  };
}
