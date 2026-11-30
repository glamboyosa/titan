import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { Screen } from '@/components/screen';
import { DayCard } from '@/components/today/day-card';
import { RunsCard } from '@/components/today/runs-card';
import { WeekStrip } from '@/components/today/week-strip';
import { Button } from '@/components/ui/button';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { listRuns, setRunType, tickRun } from '@/data/db';
import { runsLeft } from '@/data/runs';
import { addDays, dayPlan, formatDay, startOfWeek } from '@/data/schedule';
import type { LocalDate, LoggedRun, RunType } from '@/data/types';
import { useProof } from '@/hooks/use-proof';
import { onSynced, useSync } from '@/hooks/use-sync';
import { useTraining } from '@/hooks/use-training';
import type { ActivitySource } from '@/integrations/types';

const sourceNames: Record<ActivitySource, string> = { strava: 'Strava', garmin: 'Garmin', gymmaster: 'GymMaster' };

const TodayScreen = () => {
  const db = useSQLiteContext();
  const { training } = useTraining();
  const [selected, setSelected] = useState<LocalDate>();
  const [runs, setRuns] = useState<LoggedRun[]>();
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

  // Runs reload after any sync, whichever screen started it; the week's marks do the same in useProof.
  useEffect(() => onSynced(() => loadRuns()), [loadRuns]);

  /** Pull-to-sync: reports whether every connected source synced. */
  const refresh = useCallback(() => sync().then((failed) => failed.length === 0), [sync]);

  // Sync when the app opens and each time it returns to the foreground, not when the user browses weeks.
  useEffect(() => {
    sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => subscription.remove();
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
        plan={dayPlan(weekBlock, day, training.away)}
        dateLabel={day === today ? 'Today' : formatDay(day)}
        onStart={day <= today ? () => router.push({ pathname: '/session/[date]', params: { date: day } }) : undefined}
        onSeeDay={day <= today ? () => router.push({ pathname: '/recap', params: { period: 'day', date: day } }) : undefined}
      />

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
