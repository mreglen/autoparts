import { useWindowDimensions } from "react-native";

// Планшет — по smallest width >= 600dp (стандартный Android breakpoint sw600dp):
// телефон в landscape (~800×390) не считается планшетом, а iPad в portrait
// (768×1024) и в landscape — считается.
export function useIsTablet(): boolean {
  const { width, height } = useWindowDimensions();
  return Math.min(width, height) >= 600;
}

// Ширина постоянной боковой навигации на планшете.
export const SIDEBAR_WIDTH = 232;
