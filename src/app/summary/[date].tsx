import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { burstSize } from '@/components/brand/frames';
import { Burst, TitanMark } from '@/components/brand/titan-mark';
import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Marker } from '@/components/ui/marker';
import { Rule } from '@/components/ui/rule';
import { Stat, StatGrid } from '@/components/ui/stat';
import { Text } from '@/components/ui/text';
import { listBlocks, listSetsBetween, listTitanDatesBefore, listTitanSetsBefore } from '@/data/db';
import { formatKg, formatWeight } from '@/data/format';
import { plannedSets } from '@/data/progression';
import { dayPlan, formatDay, isLocalDate } from '@/data/schedule';
import { buildCatalog, summarizeSession, type SessionSummary } from '@/data/volume';
import { useTraining } from '@/hooks/use-training';
import { space } from '@/theme/tokens';

const formatChange = (summary: SessionSummary) => {
  if (summary.previousVolume === null) return '—';
  const change = summary.volume - summary.previousVolume;
  return `${change >= 0 ? '+' : '−'}${formatKg(Math.abs(change))}`;
};

const prBurstCell = 3;
const prBurst = burstSize * prBurstCell;

const backToToday = () => (router.canGoBack() ? router.back() : router.replace('/'));

const SummaryScreen = () => {
  const params = useLocalSearchParams<{ date: string }>();
  const date = isLocalDate(params.date) ? params.date : undefined;
  const db = useSQLiteContext();
  const { training } = useTraining();
  const [summary, setSummary] = useState<SessionSummary>();

  const block = training && date ? training.blockFor(date) : null;
  const plan = training && block && date ? dayPlan(block, date, training.away) : undefined;
  const session = plan?.kind === 'session' ? plan : undefined;

  useEffect(() => {
    if (!date || !training || !block) return;
    const { away } = training;
    const today = dayPlan(block, date, away);
    if (today.kind !== 'session') return;
    let cancelled = false;
    const load = async () => {
      const catalog = buildCatalog(await listBlocks(db));
      const sets = (await listSetsBetween(db, date, date)).filter((set) => set.source === 'titan');
      const earlier = await listTitanSetsBefore(db, date, [...new Set(sets.map((set) => set.exercise))]);
      // The last session of the same template: in Titan Build, last week's same weekday.
      const previousDate = (await listTitanDatesBefore(db, date)).find((day) => {
        const then = dayPlan(block, day, away);
        return then.kind === 'session' && then.session.title === today.session.title;
      });
      const previous = previousDate
        ? (await listSetsBetween(db, previousDate, previousDate)).filter((set) => set.source === 'titan')
        : null;
      if (cancelled) return;
      setSummary(
        summarizeSession({
          sets,
          completedAt: sets.map((set) => set.completedAt),
          previous,
          earlier,
          setsPlanned: today.session.exercises.reduce((sum, exercise) => sum + plannedSets(exercise, today.phase), 0),
          catalog,
        }),
      );
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [db, date, training, block]);

  if (!date) return <Screen title="Summary" subtitle="This link has no valid date." />;
  if (training && !session) return <Screen title="Summary" subtitle="No strength session planned for this day." />;
  if (!session || !summary) return <Screen title="Summary" subtitle="" />;

  const empty = summary.setsDone === 0;

  return (
    <Screen eyebrow={`${formatDay(date)} · Session done`} title={session.session.title}>
      {empty && <TitanMark cell={4} play />}
      {empty && <Text tone="muted">Nothing logged for this session. Volume, duration and PRs show here once you log sets.</Text>}
      <StatGrid>
        <Stat wide label="Volume" value={empty ? '—' : formatKg(summary.volume)} unit={empty ? undefined : 'kg'} />
        <Stat
          label="Duration"
          value={summary.durationMin === null ? '—' : String(summary.durationMin)}
          unit={summary.durationMin === null ? undefined : 'min'}
        />
        <Stat label="Sets" value={`${summary.setsDone}/${summary.setsPlanned}`} />
        <Stat wide label="vs last time" value={empty ? '—' : formatChange(summary)} unit={empty || summary.previousVolume === null ? undefined : 'kg'} />
      </StatGrid>

      {!empty && (
        <View style={{ gap: space.sm }}>
          <Text variant="label" tone="ink">New PRs</Text>
          {summary.prs.length === 0 && <Text tone="muted">None this time. An exercise’s first log sets its baseline.</Text>}
          {summary.prs.map((pr, index) => (
            <View key={pr.exercise}>
              <Rule />
              <View style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.sm }}>
                <View style={{ paddingTop: 6 }}>
                  <Marker kind="strength" />
                  {/* Centred on the 10 pt marker; rows pop one after another, capped so a big day still ends quickly. */}
                  <View pointerEvents="none" style={{ position: 'absolute', top: 6 + 5 - prBurst / 2, left: 5 - prBurst / 2 }}>
                    <Burst cell={prBurstCell} delay={200 + Math.min(index, 4) * 90} />
                  </View>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">{pr.exercise}</Text>
                  {pr.heaviestKg !== null && (
                    <Text variant="label" numeric>
                      Heaviest {formatWeight(pr.heaviestKg)} kg
                    </Text>
                  )}
                  {pr.e1rm && (
                    <Text variant="label" numeric>
                      e1RM {formatWeight(pr.e1rm.value)} kg · {formatWeight(pr.e1rm.weightKg)} × {pr.e1rm.reps}
                    </Text>
                  )}
                </View>
              </View>
            </View>
          ))}
          {summary.prs.length > 0 && <Rule />}
        </View>
      )}

      <Button label="Done" onPress={backToToday} />
    </Screen>
  );
};

export default SummaryScreen;
