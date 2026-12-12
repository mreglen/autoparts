import { Package } from "lucide-react-native";

import { EmptyState, Screen, ScreenHeader } from "../components/ui";
import { useTheme } from "../theme/useTheme";

interface PlaceholderScreenProps {
  title: string;
  icon?: string;
  description?: string;
}

export function PlaceholderScreen({
  title,
  icon,
  description,
}: PlaceholderScreenProps) {
  const { colors } = useTheme();
  return (
    <Screen scroll={false}>
      <ScreenHeader title={title} />
      <EmptyState
        icon={<Package size={30} color={colors.brand} />}
        title={title}
        subtitle={
          description ?? "Раздел появится на следующих этапах каркаса."
        }
      />
    </Screen>
  );
}
