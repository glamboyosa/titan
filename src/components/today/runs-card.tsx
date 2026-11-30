import { View } from 'react-native';

import { Marker } from '@/components/ui/marker';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import type { RunTarget } from '@/data/types';
import { space } from '@/theme/tokens';

const runNames = { long: 'Long run', speed: 'Speed run', easy: 'Easy run' } as const;

/** The week's open run targets. Runs have no fixed day, so this sits under every day. */
export const RunsCard = ({ left }: { left: RunTarget[] }) => (
  <View style={{ gap: space.sm }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <Marker kind="run" />
      <Text variant="label" tone="ink">
        {left.length === 0 ? 'All runs done this week' : `${left.length} ${left.length === 1 ? 'run' : 'runs'} left this week`}
      </Text>
    </View>
    {left.map((target) => (
      <View key={target.type}>
        <Rule />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space.md }}>
          <Text>{runNames[target.type]}</Text>
          <Text variant="bodyStrong" numeric>
            {target.minMinutes}–{target.maxMinutes} min
          </Text>
        </View>
      </View>
    ))}
    {left.length > 0 && <Rule />}
  </View>
);
