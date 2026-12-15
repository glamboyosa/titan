import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';

import { Screen } from '@/components/screen';
import { DayCard } from '@/components/today/day-card';
import { RunsCard } from '@/components/today/runs-card';
import { ShiftSession } from '@/components/today/shift-session';
import { WalkLog } from '@/components/today/walk-log';
import { WeekStrip } from '@/components/today/week-strip';
import { Button } from '@/components/ui/button';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { sessionDone } from '@/data/attendance';
import { countTitanSetsOn, listRuns, listStepsBetween, setRunType, tickRun } from '@/data/db';
import { formatCount } from '@/data/format';
import { runsLeft } from '@/data/runs';
import { addDays, dayPlan, formatDay, startOfWeek } from '@/data/schedule';
import type { DailySteps, LocalDate, LoggedRun, RunType } from '@/data/types';
import { useProof } from '@/hooks/use-proof';
import { onSynced, useSync } from '@/hooks/use-sync';
import { useTraining } from '@/hooks/use-training';
import type { ActivitySource } from '@/integrations/types';

const syncEveryMs = 5 * 60 * 1000;

const sourceNames: Record<ActivitySource, string> = { strava: 'Strava', garmin: 'Garmin', gymmaster: 'GymMaster' };

const TodayScreen = () => {
  const db = useSQLiteContext();
  const { training, reload } = useTraining();
  const [selected, setSelected] = useState<LocalDate>();
  const [runs, setRuns] = useState<LoggedRun[]>();
  const [steps, setSteps] = useState<DailySteps | null>(null);
  const [titanSets, setTitanSets] = useState<{ day: LocalDate; count: number }>();
  const { sync, failed: syncFailed } = useSync();

  const block = training?.block;
  const today = training?.today;
  const day = selected ?? today;
  const weekStart = day && startOfWeek(day);
  // Runs are a weekly target, so the card always tracks the current week, whichever day is selected.
  const thisWeek = today && startOfWeek(today);
  const { proof, reload: reloadProof } = useProof(weekStart, weekStart ? addDays(weekStart, 6) : undefined);

  const loadRuns = useCallback(
    () => (thisWeek ? listRuns(db, thisWeek, addDays(thisWeek, 6)).then(setRuns) : Promise.resolve()),
    [db, thisWeek],
  );

  useEffect(() => {
    if (!thisWeek) return;
    listRuns(db, thisWeek, addDays(thisWeek, 6)).then(setRuns);
  }, [db, thisWeek]);

  // Steps follow the selected day, like the day card.
  const loadSteps = useCallback(
    () => (day ? listStepsBetween(db, day, day).then((rows) => setSteps(rows[0] ?? null)) : Promise.resolve()),
    [db, day],
  );

  useEffect(() => {
    loadSteps();
  }, [loadSteps]);

  // Re-read on focus too: coming back from a session is when the count changes.
  useFocusEffect(
    useCallback(() => {
      if (day) countTitanSetsOn(db, day).then((count) => setTitanSets({ day, count }));
    }, [db, day]),
  );

  // Runs and steps reload after any sync, whichever screen started it; the week's marks do the same in useProof.
  useEffect(() => onSynced(() => loadRuns()), [loadRuns]);
  useEffect(() => onSynced(() => loadSteps()), [loadSteps]);

  /** Pull-to-sync: reports whether every connected source synced. */
  const refresh = useCallback(() => sync().then((failed) => failed.length === 0), [sync]);

  // Sync when the app opens, each time it returns to the foreground, and every few minutes while it's
  // open, so steps keep up during a walk. Not when the user browses weeks.
  useEffect(() => {
    sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') sync();
    }, syncEveryMs);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [sync]);

  const writeRuns = async (write: Promise<unknown>) => {
    await write;
    await Promise.all([loadRuns(), reloadProof()]);
  };

  if (!training || !block || !today || !day || !weekStart) return <Screen title="Today" subtitle="" onRefresh={refresh} />;

  const todayPlan = dayPlan(block, today, training.away);
  // Blocks start on Mondays, so one block plans the whole week on screen.
  const weekBlock = training.blockFor(weekStart) ?? block;
  const inBlock = todayPlan.kind !== 'outside';
  const selectedPlan = dayPlan(weekBlock, day, training.away);
  // A count still loading, or for another day, never shows a session as done.
  const dayDone = titanSets?.day === day && sessionDone(selectedPlan, titanSets.count);

  return (
    <Screen
      eyebrow={inBlock ? `${formatDay(today)} · Week ${todayPlan.week} of ${block.weeks}` : formatDay(today)}
      title="Today"
      onRefresh={refresh}
      subtitle={inBlock ? `${block.name} · ${todayPlan.phase.note}` : block.name}>
      <Button label="Check in" variant="secondary" forward onPress={() => router.push('/check-in')} />
      <WeekStrip
        block={weekBlock}
        away={training.away}
        weekStart={weekStart}
        today={today}
        selected={day}
        onSelect={setSelected}
        onShiftWeek={(weeks) => setSelected(addDays(weekStart, weeks * 7))}
        proof={proof}
      />
      <DayCard
        key={day}
        plan={selectedPlan}
        dateLabel={day === today ? 'Today' : formatDay(day)}
        onStart={day <= today ? () => router.push({ pathname: '/session/[date]', params: { date: day } }) : undefined}
        done={dayDone}
        onSeeDay={day <= today ? () => router.push({ pathname: '/recap', params: { period: 'day', date: day } }) : undefined}
      />
      {selectedPlan.kind === 'session' && (
        <ShiftSession
          key={`shift-${day}`}
          block={weekBlock}
          away={training.away}
          day={day}
          today={today}
          onShifted={(to) => {
            setSelected(to);
            reload();
            reloadProof();
          }}
        />
      )}

      {steps && (
        <View
          accessible
          accessibilityLabel={`${formatCount(steps.steps)}${steps.goal ? ` of ${formatCount(steps.goal)}` : ''} steps${day === today ? ' today' : ''}`}
          style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Text variant="label">Steps{day === today ? ' today' : ''}</Text>
          <Text variant="bodyStrong" numeric>
            {formatCount(steps.steps)}
            {steps.goal ? <Text tone="muted" numeric>{` / ${formatCount(steps.goal)}`}</Text> : null}
          </Text>
        </View>
      )}
      {day <= today && <WalkLog key={`walk-${day}`} day={day} />}
      <Rule weight="heavy" />
      {runs && (
        <RunsCard
          left={runsLeft(block.runTargets, runs)}
          runs={runs}
          today={today}
          onTick={(runType: RunType) => writeRuns(tickRun(db, today, runType))}
          onChangeType={(date, runType) => writeRuns(setRunType(db, date, runType))}
        />
      )}
      {syncFailed.length > 0 && (
        <Text variant="label">Couldn’t sync {syncFailed.map((source) => sourceNames[source]).join(', ')}</Text>
      )}
    </Screen>
  );
};

export default TodayScreen;
