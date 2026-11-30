import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, RefreshControl } from 'react-native';

import { Screen } from '@/components/screen';
import { DayCard } from '@/components/today/day-card';
import { RunsCard } from '@/components/today/runs-card';
import { WeekStrip } from '@/components/today/week-strip';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { listRuns, setRunType, tickRun } from '@/data/db';
import { runsLeft } from '@/data/runs';
import { addDays, dayPlan, formatDay, startOfWeek } from '@/data/schedule';
import type { LocalDate, LoggedRun, RunType } from '@/data/types';
import { useTraining } from '@/hooks/use-training';
import { syncActivities } from '@/integrations/sync';
import type { ActivitySource } from '@/integrations/types';

const sourceNames: Record<ActivitySource, string> = { strava: 'Strava', garmin: 'Garmin', gymmaster: 'GymMaster' };

const TodayScreen = () => {
  const db = useSQLiteContext();
  const { training } = useTraining();
  const [selected, setSelected] = useState<LocalDate>();
  const [runs, setRuns] = useState<LoggedRun[]>();
  const [syncFailed, setSyncFailed] = useState<ActivitySource[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const syncing = useRef<Promise<void> | null>(null);

  const block = training?.block;
  const today = training?.today;
  const day = selected ?? today;
  const weekStart = day && startOfWeek(day);
  // Runs are a weekly target, so the card always tracks the current week, whichever day is selected.
  const thisWeek = today && startOfWeek(today);

  const loadRuns = useCallback(async () => {
    if (thisWeek) setRuns(await listRuns(db, thisWeek, addDays(thisWeek, 6)));
  }, [db, thisWeek]);

  useEffect(() => {
    if (!thisWeek) return;
    listRuns(db, thisWeek, addDays(thisWeek, 6)).then(setRuns);
  }, [db, thisWeek]);

  // Opening the app and pulling to refresh can overlap; they share one sync rather than racing.
  const sync = useCallback(() => {
    syncing.current ??= syncActivities(db)
      .then(({ failed }) => setSyncFailed(failed))
      .finally(() => {
        syncing.current = null;
      });
    return syncing.current;
  }, [db]);

  const syncRuns = useCallback(() => sync().then(loadRuns), [sync, loadRuns]);

  useEffect(() => {
    if (!thisWeek) return;
    syncRuns();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncRuns();
    });
    return () => subscription.remove();
  }, [thisWeek, syncRuns]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await syncRuns();
    } finally {
      setRefreshing(false);
    }
  };

  const writeRuns = async (write: Promise<unknown>) => {
    await write;
    await loadRuns();
  };

  if (!training || !block || !today || !day || !weekStart) return <Screen title="Today" subtitle="" />;

  const todayPlan = dayPlan(block, today, training.away);
  // Blocks start on Mondays, so one block plans the whole week on screen.
  const weekBlock = training.blockFor(weekStart) ?? block;
  const inBlock = todayPlan.kind !== 'outside';

  return (
    <Screen
      eyebrow={inBlock ? `${formatDay(today)} · Week ${todayPlan.week} of ${block.weeks}` : formatDay(today)}
      title="Today"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      subtitle={inBlock ? `${block.name} · ${todayPlan.phase.note}` : block.name}>
      <WeekStrip
        block={weekBlock}
        away={training.away}
        weekStart={weekStart}
        today={today}
        selected={day}
        onSelect={setSelected}
        onShiftWeek={(weeks) => setSelected(addDays(weekStart, weeks * 7))}
      />
      <DayCard
        key={day}
        plan={dayPlan(weekBlock, day, training.away)}
        dateLabel={day === today ? 'Today' : formatDay(day)}
        onStart={day <= today ? () => router.push({ pathname: '/session/[date]', params: { date: day } }) : undefined}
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
