import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { Screen } from '@/components/screen';
import { RestTimer } from '@/components/session/rest-timer';
import { Button } from '@/components/ui/button';
import { PressScale } from '@/components/ui/press-scale';
import { Rule } from '@/components/ui/rule';
import { Stepper } from '@/components/ui/stepper';
import { Text } from '@/components/ui/text';
import { deleteSet, insertSet, lastSessionSets, listSetsOn, type SetLog } from '@/data/db';
import { plannedSets, repStep, suggestNext, weightStep, type LoggedSet } from '@/data/progression';
import { dayPlan, formatDay } from '@/data/schedule';
import type { ExerciseTemplate } from '@/data/types';
import { useTraining } from '@/hooks/use-training';
import { useTheme } from '@/theme/theme-provider';
import { minTouch, space } from '@/theme/tokens';

const isLocalDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

const unit = (exercise: ExerciseTemplate) => (exercise.measure === 'seconds' ? 's' : 'reps');

const SessionScreen = () => {
  useKeepAwake();
  const params = useLocalSearchParams<{ date: string }>();
  const date = isLocalDate(params.date) ? params.date : undefined;
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const { training } = useTraining();
  const [logged, setLogged] = useState<SetLog[]>([]);
  const [focus, setFocus] = useState(0);
  const [draft, setDraft] = useState<LoggedSet>({ weightKg: 0, reps: 0 });
  const [last, setLast] = useState<LoggedSet[]>([]);
  const [rest, setRest] = useState<{ setId: number; totalSec: number }>();
  const [saving, setSaving] = useState(false);

  const plan = training?.block && date ? dayPlan(training.block, date, training.away) : undefined;
  const session = plan?.kind === 'session' ? plan.session : undefined;
  const exercise = session?.exercises[focus];

  const reloadLogged = useCallback(async () => {
    if (date) setLogged(await listSetsOn(db, date));
  }, [db, date]);

  useEffect(() => {
    if (date) listSetsOn(db, date).then(setLogged);
  }, [db, date]);

  // Each time a new exercise comes into focus, start from today's last set, else last session's suggestion.
  const phase = plan?.kind === 'session' ? plan.phase : undefined;
  useEffect(() => {
    if (!exercise || !date || !phase) return;
    // A quick switch to another exercise cancels this load, so its values never land on the new one.
    let cancelled = false;
    const load = async () => {
      const previous = await lastSessionSets(db, exercise.name, date);
      const today = (await listSetsOn(db, date)).filter((set) => set.exercise === exercise.name);
      if (cancelled) return;
      setLast(previous);
      const start = today.at(-1) ?? suggestNext(exercise, previous, phase) ?? { weightKg: 0, reps: exercise.repMin };
      setDraft({ weightKg: start.weightKg, reps: start.reps });
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [db, date, exercise, phase]);

  const endRest = useCallback(() => setRest(undefined), []);

  if (!date) return <Screen title="Session" subtitle="This link has no valid date." />;
  if (training && date > training.today) return <Screen title="Session" subtitle="Sessions can be logged on the day or after it." />;
  if (plan?.kind !== 'session' || !session || !exercise) {
    return <Screen title="Session" subtitle={plan ? 'No strength session planned for this day.' : ''} />;
  }

  const done = (name: string) => logged.filter((set) => set.exercise === name);
  const target = plannedSets(exercise, plan.phase);
  const doneHere = done(exercise.name);
  const suggestion = suggestNext(exercise, last, plan.phase);

  const logSet = async () => {
    if (saving) return;
    setSaving(true);
    try {
      // Numbered past the highest existing set, so an undo in the middle never leaves two set 3s.
      const setIndex = Math.max(0, ...doneHere.map((set) => set.setIndex)) + 1;
      const { lastInsertRowId } = await insertSet(db, { date, exercise: exercise.name, setIndex, ...draft });
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await reloadLogged();
      setRest({ setId: lastInsertRowId, totalSec: exercise.restSec });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      eyebrow={`${formatDay(date)} · Week ${plan.week} · RIR ${plan.phase.rirMin}–${plan.phase.rirMax}${plan.phase.deload ? ' · Deload' : ''}`}
      title={session.title}
      subtitle={plan.phase.note}>
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text variant="label">
            Exercise {focus + 1} of {session.exercises.length}
          </Text>
          <Text variant="label">Rest {Math.floor(exercise.restSec / 60)}:{String(exercise.restSec % 60).padStart(2, '0')}</Text>
        </View>
        <Text variant="display" size="md">{exercise.name}</Text>
        <Text tone="muted">
          {target} × {exercise.repMin}–{exercise.repMax} {unit(exercise)}
          {last.length > 0 ? ` · Last: ${last[0].weightKg} kg × ${last.map((set) => set.reps).join(', ')}` : ''}
        </Text>
        {suggestion && (
          <Text variant="label" tone="ink">
            Try {suggestion.weightKg} kg × {suggestion.reps}
          </Text>
        )}
      </View>

      {doneHere.map((set) => (
        <View key={set.id}>
          <Rule />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Text variant="display" size="sm" style={{ width: 24 }}>{set.setIndex}</Text>
            <Text variant="bodyStrong" numeric style={{ flex: 1 }}>
              {set.weightKg} kg × {set.reps} {unit(exercise)}
            </Text>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={`Delete set ${set.setIndex}`}
              onPress={async () => {
                await deleteSet(db, set.id);
                setRest(undefined);
                await reloadLogged();
              }}
              style={{ width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center' }}>
              <Text variant="label" tone="ink">Undo</Text>
            </PressScale>
          </View>
        </View>
      ))}

      {rest ? (
        <RestTimer key={rest.setId} totalSec={rest.totalSec} onDone={endRest} />
      ) : (
        <View style={{ gap: space.lg }}>
          <Stepper label="Weight per hand or stack" value={draft.weightKg} step={weightStep(exercise)} unit="kg" onChange={(weightKg) => setDraft({ ...draft, weightKg })} />
          <Stepper label={exercise.measure === 'seconds' ? 'Seconds' : 'Reps'} value={draft.reps} step={repStep(exercise)} unit={unit(exercise)} onChange={(reps) => setDraft({ ...draft, reps })} />
          <Button
            label={doneHere.length >= target ? `Log extra set` : `Log set ${doneHere.length + 1} of ${target}`}
            disabled={saving}
            onPress={logSet}
          />
        </View>
      )}

      <Rule weight="heavy" />
      <View>
        {session.exercises.map((entry, index) => {
          const count = done(entry.name).length;
          const sets = plannedSets(entry, plan.phase);
          const active = index === focus;
          return (
            <PressScale
              key={entry.name}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${entry.name}, ${count} of ${sets} sets logged`}
              onPress={() => {
                setFocus(index);
                setRest(undefined);
              }}
              style={{
                minHeight: minTouch + 4,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                borderBottomWidth: 1,
                borderColor: colors.rule,
              }}>
              <View style={{ width: 4, alignSelf: 'stretch', backgroundColor: active ? colors.accent : 'transparent' }} />
              <Text variant={active ? 'bodyStrong' : 'body'} style={{ flex: 1 }}>
                {entry.name}
              </Text>
              <Text variant="label" tone={count >= sets ? 'run' : 'muted'} numeric>
                {count}/{sets}
              </Text>
            </PressScale>
          );
        })}
      </View>

      <Button
        label="Finish session"
        variant="secondary"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      />
    </Screen>
  );
};

export default SessionScreen;
