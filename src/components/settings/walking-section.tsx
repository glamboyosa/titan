import { View } from 'react-native';

import { Stepper } from '@/components/ui/stepper';
import { Text } from '@/components/ui/text';
import { space } from '@/theme/tokens';
import { saveWalkingPace, useWalkingPace } from '@/walks/settings';

/** The cadence and pace that turn a walk's length into steps and distance. */
export const WalkingSection = () => {
  const pace = useWalkingPace();
  if (!pace) return null;
  return (
    <View style={{ gap: space.md }}>
      <Text variant="label" accessibilityRole="header">
        Walking
      </Text>
      <Stepper
        label="Steps a minute"
        value={pace.stepsPerMinute}
        step={5}
        min={40}
        max={200}
        unit="steps/min"
        onChange={(stepsPerMinute) => saveWalkingPace({ ...pace, stepsPerMinute })}
      />
      <Stepper
        label="Minutes a mile"
        value={pace.minutesPerMile}
        step={1}
        min={8}
        max={60}
        unit="min/mi"
        onChange={(minutesPerMile) => saveWalkingPace({ ...pace, minutesPerMile })}
      />
    </View>
  );
};
