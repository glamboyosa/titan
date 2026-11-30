import { View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';

/** Legend mark: an orange square for strength, a green dot for runs. */
export const Marker = ({ kind }: { kind: 'strength' | 'run' }) => {
  const { colors } = useTheme();
  const run = kind === 'run';
  return <View style={{ width: 10, height: 10, borderRadius: run ? 5 : 0, backgroundColor: run ? colors.run : colors.accent }} />;
};
