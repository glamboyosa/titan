import { useState } from 'react';
import { View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { formatKg } from '@/data/format';
import { addDays, formatDay, formatRange, startOfWeek } from '@/data/schedule';
import { barLabel, formatMonth, type Bar, type Period } from '@/data/periods';
import { useTheme } from '@/theme/theme-provider';
import { border, space } from '@/theme/tokens';

const plotHeight = 112;
const maxBarWidth = 24;

/** What one bar covers, in words: a day, a week inside the month, or a month. */
const barName = (period: Period, bar: Bar) => {
  if (period.kind === 'week') return formatDay(bar.start);
  if (period.kind === 'month') {
    const weekEnd = addDays(startOfWeek(bar.start), 6);
    return formatRange(bar.start, weekEnd < period.end ? weekEnd : period.end);
  }
  return formatMonth(bar.start);
};

/**
 * Volume over the period as columns on one baseline. Tapping a column reads out its volume; the
 * heaviest column is read out until then. A column with nothing lifted keeps a hairline stub so
 * the empty slot still reads as part of the run.
 */
export const VolumeBars = ({ period, bars }: { period: Period; bars: Bar[] }) => {
  const { colors } = useTheme();
  const most = Math.max(0, ...bars.map((bar) => bar.volume));
  const heaviest = bars.find((bar) => bar.volume === most && most > 0);
  const [picked, setPicked] = useState<string>();
  const shown = bars.find((bar) => bar.start === picked) ?? heaviest;

  return (
    <View style={{ gap: space.sm }}>
      <Text variant="label" tone="ink" numeric accessibilityLiveRegion="polite" style={{ minHeight: 16 }}>
        {shown ? `${barName(period, shown)} · ${formatKg(shown.volume)} kg` : 'Nothing lifted yet'}
      </Text>
      <View style={{ height: plotHeight, flexDirection: 'row', borderBottomWidth: border.heavy, borderColor: colors.ink }}>
        {bars.map((bar) => {
          const selected = bar === shown;
          return (
            <PressScale
              key={bar.start}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${barName(period, bar)}, ${formatKg(bar.volume)} kilograms`}
              onPress={() => setPicked(bar.start)}
              style={{ flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end' }}>
              <View
                style={{
                  width: '62%',
                  maxWidth: maxBarWidth,
                  height: most > 0 && bar.volume > 0 ? Math.max(border.heavy, (bar.volume / most) * plotHeight) : border.hairline,
                  backgroundColor: bar.volume === 0 ? colors.rule : selected ? colors.accent : colors.ink,
                }}
              />
            </PressScale>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {bars.map((bar) => (
          <Text key={bar.start} variant="label" tone={bar === shown ? 'ink' : 'muted'} style={{ flex: 1, textAlign: 'center' }}>
            {barLabel(period.kind, bar.start)}
          </Text>
        ))}
      </View>
    </View>
  );
};
