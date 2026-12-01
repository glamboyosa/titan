import { View } from 'react-native';

import type { DayAttendance } from '@/data/attendance';
import { useTheme } from '@/theme/theme-provider';

type Props = { attendance: DayAttendance; size?: number; inverted?: boolean };

/**
 * The marks under a day number:
 * - strength: a filled orange square when trained, a filled grey square for a gym visit with
 *   no log, a struck-through hollow square when missed, and a hollow orange square when planned
 * - runs: a green dot beside it
 * - walks: a blue dot after that
 */
export const DayMarks = ({ attendance, size = 8, inverted }: Props) => {
  const { colors } = useTheme();
  // On a picked (ink-filled) cell every mark switches to paper, so none of them disappears.
  const accent = inverted ? colors.paper : colors.accent;
  const grey = inverted ? colors.paper : colors.muted;
  const square = { width: size, height: size, borderWidth: 1.5 };

  const strength = (() => {
    switch (attendance.strength) {
      case 'trained':
        return <View style={[square, { borderColor: accent, backgroundColor: accent }]} />;
      case 'visited':
        return <View style={[square, { borderColor: grey, backgroundColor: grey, opacity: inverted ? 0.6 : 1 }]} />;
      case 'missed':
        return (
          <View style={[square, { borderColor: grey, alignItems: 'center', justifyContent: 'center' }]}>
            <View style={{ width: size * 1.3, height: 1.5, backgroundColor: grey, transform: [{ rotate: '-45deg' }] }} />
          </View>
        );
      case 'planned':
        return <View style={[square, { borderColor: accent }]} />;
      case 'none':
        return null;
    }
  })();

  return (
    <View style={{ height: size, flexDirection: 'row', gap: 3 }}>
      {strength}
      {attendance.ran && <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: inverted ? colors.paper : colors.run }} />}
      {attendance.walked && <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: inverted ? colors.paper : colors.walk }} />}
    </View>
  );
};
