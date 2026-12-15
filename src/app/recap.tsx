import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { View } from 'react-native';

import { TitanMark } from '@/components/brand/titan-mark';
import { DayActivities, DaySets, DayStatus } from '@/components/recap/day-detail';
import { canShareImage, shareImage } from '@/components/recap/share-image';
import { VolumeBars } from '@/components/recap/volume-bars';
import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Marker } from '@/components/ui/marker';
import { PressScale } from '@/components/ui/press-scale';
import { Rule } from '@/components/ui/rule';
import { Segmented } from '@/components/ui/segmented';
import { Stat, StatGrid } from '@/components/ui/stat';
import { Text } from '@/components/ui/text';
import { firstRecordedDate } from '@/data/db';
import { formatCount, formatKg, formatWeight } from '@/data/format';
import { formatMonth, monthNames, periodContaining, shiftPeriod, type Period, type PeriodKind, type PeriodRecap } from '@/data/periods';
import { formatDay, formatRange, isLocalDate } from '@/data/schedule';
import type { Away, LocalDate } from '@/data/types';
import { usePeriodRecap, type LoadedRecap } from '@/hooks/use-period-recap';
import { onSynced } from '@/hooks/use-sync';
import { useTraining } from '@/hooks/use-training';
import { isGarminConnected } from '@/integrations/garmin';
import { importGarminStrength } from '@/integrations/history-import';
import { useTheme } from '@/theme/theme-provider';
import { border, minTouch, space } from '@/theme/tokens';

const kinds: { value: PeriodKind; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
];

const isKind = (value: unknown): value is PeriodKind => kinds.some((kind) => kind.value === value);

const runRows = [
  { key: 'long', label: 'Long' },
  { key: 'speed', label: 'Speed' },
  { key: 'easy', label: 'Easy' },
  { key: 'untyped', label: 'Untyped' },
] as const;

const nouns: Record<PeriodKind, string> = { day: 'day', week: 'week', month: 'month', year: 'year' };

const chartTitles: Record<PeriodKind, string> = { day: '', week: 'Volume by day', month: 'Volume by week', year: 'Volume by month' };

const periodTitle = (period: Period) => {
  switch (period.kind) {
    case 'day':
      return formatDay(period.start);
    case 'week':
      return formatRange(period.start, period.end);
    case 'month':
      return monthNames[Number(period.start.slice(5, 7)) - 1];
    case 'year':
      return period.start.slice(0, 4);
  }
};

/** The period with its year, for the shared image. */
const cardLabel = (period: Period) => {
  if (period.kind === 'year') return period.start.slice(0, 4);
  if (period.kind === 'month') return formatMonth(period.start);
  return `${periodTitle(period)} ${period.end.slice(0, 4)}`;
};

const periodEyebrow = (period: Period, today: LocalDate) => {
  if (period.start <= today && today <= period.end) return period.kind === 'day' ? 'Today' : `This ${nouns[period.kind]}`;
  return period.kind === 'year' ? 'Year in review' : period.start.slice(0, 4);
};

const signedKg = (change: number) => `${change >= 0 ? '+' : '−'}${formatKg(Math.abs(change))}`;

const Section = ({ title, empty, children }: { title: string; empty?: string; children?: ReactNode }) => (
  <View style={{ gap: space.sm }}>
    <Text variant="label" tone="ink">{title}</Text>
    {empty ? <Text tone="muted">{empty}</Text> : children}
  </View>
);

/** A ruled list row: a name with a detail under it, and a figure on the right. */
const Row = ({ lead, name, detail, value, unit }: { lead?: ReactNode; name: string; detail?: string; value: string; unit?: string }) => (
  <View>
    <Rule />
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.md, paddingVertical: space.sm }}>
      {lead}
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong">{name}</Text>
        {detail && (
          <Text variant="label" numeric>
            {detail}
          </Text>
        )}
      </View>
      <Text variant="display" size="sm" numeric>{value}</Text>
      {unit && <Text variant="label" tone="ink">{unit}</Text>}
    </View>
  </View>
);

const RunMinutes = ({ minutes }: { minutes: PeriodRecap['runMinutes'] }) => {
  const { colors } = useTheme();
  const most = Math.max(...Object.values(minutes));
  return (
    <View style={{ gap: space.sm }}>
      {runRows
        .filter((row) => row.key !== 'untyped' || minutes.untyped > 0)
        .map((row) => (
          <View key={row.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Text variant="label" style={{ width: 64 }}>{row.label}</Text>
            <View style={{ flex: 1, height: 12 }}>
              <View style={{ height: 12, width: `${most > 0 ? (minutes[row.key] / most) * 100 : 0}%`, backgroundColor: colors.run }} />
            </View>
            <Text variant="label" tone="ink" numeric style={{ minWidth: 64, textAlign: 'right' }}>
              {Math.round(minutes[row.key])} min
            </Text>
          </View>
        ))}
    </View>
  );
};

/** An empty period still holds its place: a panel saying what will fill it. */
const EmptyPanel = ({ children }: { children: string }) => {
  const { colors } = useTheme();
  return (
    <View
      style={{
        padding: space.lg,
        gap: space.xs,
        borderWidth: border.heavy,
        borderLeftWidth: space.sm,
        borderColor: colors.ink,
        backgroundColor: colors.surface,
      }}>
      <Text variant="label" tone="ink">Nothing recorded</Text>
      <Text tone="muted">{children}</Text>
    </View>
  );
};

const Arrow = ({ label, direction, disabled, onPress }: { label: string; direction: string; disabled: boolean; onPress: () => void }) => {
  const { colors } = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        width: minTouch + 4,
        height: minTouch + 4,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: border.heavy,
        borderColor: colors.ink,
        opacity: disabled ? 0.3 : 1,
      }}>
      <Text variant="display" size="sm">{direction}</Text>
    </PressScale>
  );
};

const PrRows = ({ prs }: { prs: PeriodRecap['prs'] }) => (
  <>
    {prs.map((pr) => (
      <Row
        key={pr.exercise}
        lead={
          <View style={{ alignSelf: 'center' }}>
            <Marker kind="strength" />
          </View>
        }
        name={pr.exercise}
        // The figure is the e1RM when that improved, else the heaviest weight; the detail names it.
        detail={
          pr.e1rm === null
            ? 'Heaviest'
            : pr.heaviestKg === null
              ? 'e1RM'
              : `e1RM · heaviest ${formatWeight(pr.heaviestKg)} kg`
        }
        value={formatWeight(pr.e1rm ?? pr.heaviestKg ?? 0)}
        unit="kg"
      />
    ))}
    {prs.length > 0 && <Rule />}
  </>
);

type DayCardProps = { loaded: LoadedRecap; period: Period; today: LocalDate; away: Away[]; sharing: boolean };

const DayCard = ({ loaded, period, today, away, sharing }: DayCardProps) => {
  const { recap, day, comparedDay } = loaded;
  return (
    <>
      <StatGrid>
        <Stat wide label="Volume" value={formatKg(recap.volume)} unit="kg" />
        <Stat label="Sets" value={String(recap.sets)} />
        <Stat
          label={comparedDay ? `vs ${formatDay(comparedDay)}` : 'vs last session'}
          value={recap.volume > 0 && recap.volumeChange !== null ? signedKg(recap.volumeChange) : '—'}
        />
      </StatGrid>
      {/* The shared image is the volume and the day's activities; the rest is for the screen. */}
      {day && <DayActivities evidence={day.evidence} />}
      {day && !sharing && <DayStatus date={period.start} today={today} blocks={loaded.blocks} away={away} sets={day.sets} evidence={day.evidence} />}
      {recap.empty && (
        <EmptyPanel>
          {period.start > today
            ? 'This day hasn’t happened yet.'
            : 'Sets you log, runs and strength sessions from Garmin and Strava, and gym check-ins show here.'}
        </EmptyPanel>
      )}
      {!sharing && recap.prs.length > 0 && (
        <Section title="New PRs">
          <PrRows prs={recap.prs} />
        </Section>
      )}
      {!sharing && recap.steps.days > 0 && (
        <Section title="Steps">
          <Row name="Total" value={formatCount(recap.steps.total)} />
          <Rule />
        </Section>
      )}
      {day && !sharing && <DaySets blocks={loaded.blocks} sets={day.sets} />}
    </>
  );
};

const PeriodCard = ({ loaded, period }: { loaded: LoadedRecap; period: Period }) => {
  const { recap, year } = loaded;
  const noun = nouns[period.kind];
  return (
    <>
      <StatGrid>
        <Stat wide label="Volume lifted" value={formatKg(recap.volume)} unit="kg" />
        <Stat
          label={recap.sessionsPlanned > 0 ? 'Sessions / plan' : 'Sessions'}
          value={recap.sessionsPlanned > 0 ? `${recap.sessionsDone}/${recap.sessionsPlanned}` : String(recap.sessionsDone)}
        />
        <Stat label={`vs last ${noun}`} value={recap.volumeChange === null ? '—' : signedKg(recap.volumeChange)} />
        <Stat label="Gym visits" value={String(recap.gymVisits)} />
        <Stat label="Runs" value={String(recap.runs)} />
      </StatGrid>

      {recap.empty ? (
        <EmptyPanel>{`Logged sets, synced runs and gym visits for this ${noun} add up here: volume by ${period.kind === 'week' ? 'day' : period.kind === 'month' ? 'week' : 'month'}, PRs and top exercises.`}</EmptyPanel>
      ) : (
        <>
          <Section title={chartTitles[period.kind]} empty={recap.volume === 0 ? `No sets logged this ${noun}.` : undefined}>
            <VolumeBars key={period.start} period={period} bars={recap.bars} />
          </Section>

          <Section title="New PRs" empty={recap.prs.length === 0 ? `None this ${noun}. An exercise’s first log sets its baseline.` : undefined}>
            <PrRows prs={recap.prs} />
          </Section>

          {recap.topExercises.length > 0 && (
            <Section title="Top exercises">
              {recap.topExercises.map((entry, index) => (
                <Row
                  key={entry.exercise}
                  lead={<Text variant="display" size="sm" numeric style={{ width: 20 }}>{index + 1}</Text>}
                  name={entry.exercise}
                  detail={`${entry.sets} ${entry.sets === 1 ? 'set' : 'sets'}`}
                  value={formatKg(entry.volume)}
                  unit="kg"
                />
              ))}
              <Rule />
            </Section>
          )}

          <Section title="Run minutes" empty={recap.runs === 0 ? 'Runs from Garmin, Strava and the daily tick show here by type.' : undefined}>
            <RunMinutes minutes={recap.runMinutes} />
          </Section>

          <Section title="Walks" empty={recap.walks.count === 0 ? 'Walks from Garmin and Strava show here.' : undefined}>
            <Row name="Walks" value={formatCount(recap.walks.count)} />
            <Row name="Time" value={formatCount(recap.walks.minutes)} unit="min" />
            {recap.walks.km > 0 && <Row name="Distance" value={formatWeight(recap.walks.km)} unit="km" />}
            <Rule />
          </Section>

          <Section title="Steps" empty={recap.steps.days === 0 ? 'Daily steps from Garmin show here.' : undefined}>
            <Row name="Daily average" detail={`${recap.steps.days} ${recap.steps.days === 1 ? 'day' : 'days'} recorded`} value={formatCount(recap.steps.total / recap.steps.days)} />
            <Row name="Total" value={formatCount(recap.steps.total)} />
            <Rule />
          </Section>
        </>
      )}

      {year && !recap.empty && (
        <>
          <Section
            title="Best lifts · e1RM"
            empty={year.bestLifts.length === 0 ? 'Your strongest lifts by estimated one-rep max show here once you log sets.' : undefined}>
            {year.bestLifts.map((lift, index) => (
              <Row
                key={lift.exercise}
                lead={<Text variant="display" size="sm" numeric style={{ width: 20 }}>{index + 1}</Text>}
                name={lift.exercise}
                detail={`${formatWeight(lift.e1rmSet.weightKg)} kg × ${lift.e1rmSet.reps}`}
                value={formatWeight(lift.e1rm)}
                unit="kg"
              />
            ))}
          </Section>
          <StatGrid>
            <Stat wide label="Most trained" value={year.topMuscle?.group ?? '—'} unit={year.topMuscle ? `${year.topMuscle.sets} sets` : undefined} />
            <Stat label="Best streak" value={String(year.longestStreak)} unit={year.longestStreak === 1 ? 'week' : 'weeks'} />
            <Stat
              label="Biggest month"
              value={year.topMonth ? monthNames[year.topMonth.month - 1].slice(0, 3) : '—'}
            />
          </StatGrid>
        </>
      )}
    </>
  );
};

const RecapScreen = () => {
  const params = useLocalSearchParams<{ period?: string; date?: string }>();
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const { training } = useTraining();
  const card = useRef<ComponentRef<typeof View>>(null);
  const [kind, setKind] = useState<PeriodKind>(isKind(params.period) ? params.period : 'week');
  // The day the periods are drawn around: switching tabs keeps it, so a week opens on its month.
  const [anchor, setAnchor] = useState<LocalDate | undefined>(isLocalDate(params.date) ? params.date : undefined);
  const [earliest, setEarliest] = useState<LocalDate | null>();
  const [garmin, setGarmin] = useState(false);
  const [importing, setImporting] = useState<{ done: number; total: number } | null>(null);
  const [importNote, setImportNote] = useState<string>();
  // While a day is being shared, its card drops to the volume and the day's activities.
  const [sharing, setSharing] = useState(false);

  const today = training?.today;
  const shownAnchor = anchor ?? today;
  const period = useMemo(() => (shownAnchor ? periodContaining(kind, shownAnchor) : undefined), [kind, shownAnchor]);
  const { recap: loaded, reload } = usePeriodRecap(period, today, training?.away);

  useEffect(() => {
    isGarminConnected().then(setGarmin);
  }, []);

  useEffect(() => {
    const loadEarliest = () => firstRecordedDate(db).then(setEarliest);
    loadEarliest();
    return onSynced(loadEarliest);
  }, [db]);

  const runImport = async () => {
    setImporting({ done: 0, total: 0 });
    setImportNote(undefined);
    try {
      const { days, sets } = await importGarminStrength(db, (done, total) => setImporting({ done, total }));
      setImportNote(
        days === 0
          ? 'Garmin has no strength sessions with sets to import.'
          : `Imported ${sets} sets from ${days} ${days === 1 ? 'day' : 'days'} of training.`,
      );
      await reload();
      setEarliest(await firstRecordedDate(db));
    } catch (error) {
      setImportNote(`Couldn’t import: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setImporting(null);
    }
  };

  const share = async () => {
    if (period?.kind !== 'day') return shareImage(card);
    setSharing(true);
    // Two frames: one for React to commit the trimmed card, one for it to be drawn.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    try {
      await shareImage(card, () => setSharing(false));
    } finally {
      setSharing(false);
    }
  };

  if (!training || !today || !period) return <Screen title="Recap" subtitle="" />;

  const previous = shiftPeriod(period, -1);
  const next = shiftPeriod(period, 1);
  // A shifted period opens on its last day, or today if it's still running.
  const goTo = (target: Period) => setAnchor(target.end > today ? today : target.end);

  return (
    <Screen eyebrow={periodEyebrow(period, today)} title={periodTitle(period)}>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Segmented label="Recap period" options={kinds} value={kind} onChange={setKind} />
        </View>
        <Arrow
          label={`Previous ${nouns[kind]}`}
          direction="←"
          disabled={!earliest || previous.end < earliest}
          onPress={() => goTo(previous)}
        />
        <Arrow label={`Next ${nouns[kind]}`} direction="→" disabled={next.start > today} onPress={() => goTo(next)} />
      </View>

      {/* The card is what gets shared, so it carries its own name and background. */}
      <View ref={card} collapsable={false} style={{ gap: space.xl, backgroundColor: colors.paper, paddingVertical: space.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <TitanMark cell={2} play delay={150} />
            <Text variant="display" size="sm">Titan</Text>
          </View>
          <Text variant="label">{cardLabel(period)}</Text>
        </View>

        {!loaded ? (
          <View style={{ minHeight: 240 }} />
        ) : period.kind === 'day' ? (
          <DayCard loaded={loaded} period={period} today={today} away={training.away} sharing={sharing} />
        ) : (
          <PeriodCard loaded={loaded} period={period} />
        )}
      </View>

      {canShareImage && loaded && !loaded.recap.empty && <Button label="Share as image" onPress={share} />}

      {kind === 'year' && (
        <Button label={`${period.start.slice(0, 4)} Wrapped`} variant="secondary" forward onPress={() => router.push({ pathname: '/wrapped', params: { year: period.start.slice(0, 4) } })} />
      )}

      {garmin && kind === 'year' && (
        <View style={{ gap: space.sm }}>
          <Button
            label={
              !importing
                ? 'Import Garmin history'
                : importing.total > 0
                  ? `Importing ${importing.done} of ${importing.total}…`
                  : 'Importing…'
            }
            variant="secondary"
            disabled={importing !== null}
            onPress={runImport}
          />
          {importNote && (
            <Text tone="muted" accessibilityLiveRegion="polite">
              {importNote}
            </Text>
          )}
        </View>
      )}

      <Button label="Back" variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/plan'))} />
    </Screen>
  );
};

export default RecapScreen;
