import { useState } from 'react';
import { Alert, Linking, View } from 'react-native';

import { Marker } from '@/components/ui/marker';
import { PressScale } from '@/components/ui/press-scale';
import { Rule } from '@/components/ui/rule';
import { Segmented } from '@/components/ui/segmented';
import { Text } from '@/components/ui/text';
import { nrcRunUrl, pickGuidedRun } from '@/data/nrc-runs';
import { formatDay } from '@/data/schedule';
import type { LocalDate, LoggedRun, RunTarget, RunType } from '@/data/types';
import { minTouch, space } from '@/theme/tokens';

const runNames = { long: 'Long run', speed: 'Speed run', easy: 'Easy run' } as const;

const typeOptions: { value: RunType; label: string }[] = [
  { value: 'long', label: 'Long' },
  { value: 'speed', label: 'Speed' },
  { value: 'easy', label: 'Easy' },
];

type Props = {
  left: RunTarget[];
  runs: LoggedRun[];
  today: LocalDate;
  onTick: (runType: RunType) => void;
  onChangeType: (date: LocalDate, runType: RunType) => void;
};

const LoggedRunRow = ({ run, today, onChangeType }: { run: LoggedRun; today: LocalDate; onChangeType: Props['onChangeType'] }) => {
  const [editing, setEditing] = useState(false);
  const day = run.date === today ? 'Today' : formatDay(run.date);
  const type = run.runType ? runNames[run.runType] : 'Untyped run';

  return (
    <View>
      <Rule />
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={`${day}, ${type}${run.durationMin ? `, ${run.durationMin} minutes` : ''}`}
        accessibilityHint="Changes the run type"
        accessibilityState={{ expanded: editing }}
        onPress={() => setEditing(!editing)}
        style={{ minHeight: minTouch + 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text>
          {day} · {type}
        </Text>
        <Text variant="label" tone={run.durationMin ? 'ink' : 'muted'} numeric>
          {run.durationMin ? `${run.durationMin} min` : 'Manual'}
        </Text>
      </PressScale>
      {editing && (
        <View style={{ paddingBottom: space.md }}>
          <Segmented
            label={`Run type for ${day}`}
            options={typeOptions}
            value={run.runType}
            onChange={(runType) => {
              onChangeType(run.date, runType);
              setEditing(false);
            }}
          />
        </View>
      )}
    </View>
  );
};

/**
 * The week's open run targets, the runs logged so far and a "Ran today?" tick for runs no watch
 * recorded. Runs have no fixed day, so this sits under every day.
 */
export const RunsCard = ({ left, runs, today, onTick, onChangeType }: Props) => {
  const ranToday = runs.some((run) => run.date === today);

  return (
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
          <PressScale
            accessibilityRole="link"
            accessibilityLabel={`${runNames[target.type]}, ${target.minMinutes} to ${target.maxMinutes} minutes`}
            accessibilityHint="Opens a random guided run of this length in Nike Run Club"
            onPress={() => Linking.openURL(nrcRunUrl(pickGuidedRun(target).id)).catch(() => Alert.alert('Couldn’t open Nike Run Club'))}
            style={{ minHeight: minTouch + 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text>{runNames[target.type]}</Text>
            <Text variant="bodyStrong" numeric>
              {target.minMinutes}–{target.maxMinutes} min →
            </Text>
          </PressScale>
        </View>
      ))}
      {runs.length > 0 && (
        <View style={{ marginTop: space.md }}>
          <Text variant="label" style={{ marginBottom: space.sm }}>
            Logged
          </Text>
          {runs.map((run) => (
            <LoggedRunRow key={run.date} run={run} today={today} onChangeType={onChangeType} />
          ))}
        </View>
      )}
      <Rule />
      {!ranToday && (
        <View style={{ gap: space.sm, marginTop: space.md }}>
          <Text variant="label">Ran today?</Text>
          <Segmented label="Log today’s run" options={typeOptions} onChange={onTick} />
        </View>
      )}
    </View>
  );
};
