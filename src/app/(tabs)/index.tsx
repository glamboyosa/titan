import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';

import { Screen } from '@/components/screen';
import { DayCard } from '@/components/today/day-card';
import { RunsCard } from '@/components/today/runs-card';
import { WeekStrip } from '@/components/today/week-strip';
import { Rule } from '@/components/ui/rule';
import { listRuns } from '@/data/db';
import { runsLeft } from '@/data/runs';
import { addDays, dayPlan, formatDay, startOfWeek } from '@/data/schedule';
import type { LocalDate, RunTarget } from '@/data/types';
import { useTraining } from '@/hooks/use-training';

const TodayScreen = () => {
  const db = useSQLiteContext();
  const { training } = useTraining();
  const [selected, setSelected] = useState<LocalDate>();
  const [left, setLeft] = useState<RunTarget[]>();

  const block = training?.block;
  const today = training?.today;
  const day = selected ?? today;
  const weekStart = day && startOfWeek(day);
  // Runs are a weekly target, so the card always tracks the current week, whichever day is selected.
  const thisWeek = today && startOfWeek(today);

  useEffect(() => {
    if (!block || !thisWeek) return;
    listRuns(db, thisWeek, addDays(thisWeek, 6)).then((runs) => setLeft(runsLeft(block.runTargets, runs)));
  }, [db, block, thisWeek]);

  if (!training || !block || !today || !day || !weekStart) return <Screen title="Today" subtitle="" />;

  const todayPlan = dayPlan(block, today, training.away);
  const inBlock = todayPlan.kind !== 'outside';

  return (
    <Screen
      eyebrow={inBlock ? `${formatDay(today)} · Week ${todayPlan.week} of ${block.weeks}` : formatDay(today)}
      title="Today"
      subtitle={inBlock ? `${block.name} · ${todayPlan.phase.note}` : block.name}>
      <WeekStrip
        block={block}
        away={training.away}
        weekStart={weekStart}
        today={today}
        selected={day}
        onSelect={setSelected}
        onShiftWeek={(weeks) => setSelected(addDays(weekStart, weeks * 7))}
      />
      <DayCard
        key={day}
        plan={dayPlan(block, day, training.away)}
        dateLabel={day === today ? 'Today' : formatDay(day)}
        onStart={day <= today ? () => router.push({ pathname: '/session/[date]', params: { date: day } }) : undefined}
      />
      <Rule weight="heavy" />
      {left && <RunsCard left={left} />}
    </Screen>
  );
};

export default TodayScreen;
