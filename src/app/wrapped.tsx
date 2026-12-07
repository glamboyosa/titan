import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { View } from 'react-native';

import { TitanMark } from '@/components/brand/titan-mark';
import { canShareImage, shareImage } from '@/components/recap/share-image';
import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Stat, StatGrid } from '@/components/ui/stat';
import { Text } from '@/components/ui/text';
import { formatCount, formatKg, formatWeight } from '@/data/format';
import { monthNames } from '@/data/periods';
import { formatDay, startOfWeek, weekdayNames, weekdayOf } from '@/data/schedule';
import { loadWrapped, type Wrapped, type WrappedDay } from '@/data/wrapped';
import { useTraining } from '@/hooks/use-training';
import { useTheme } from '@/theme/theme-provider';
import { border, space } from '@/theme/tokens';

const hours = (minutes: number) => formatCount(minutes / 60);
const km = (value: number) => formatCount(value);

/** One shareable card: the brand line and the year on top, so a shared image stands on its own. */
const Card = ({ year, title, children }: { year: string; title: string; children: ReactNode }) => {
  const { colors } = useTheme();
  const card = useRef<ComponentRef<typeof View>>(null);
  return (
    <View style={{ gap: space.md }}>
      <View ref={card} collapsable={false} style={{ gap: space.lg, backgroundColor: colors.paper, paddingVertical: space.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <TitanMark cell={2} />
            <Text variant="display" size="sm">Titan</Text>
          </View>
          <Text variant="label">{`${year} Wrapped`}</Text>
        </View>
        <Text variant="display" size="md" accessibilityRole="header">
          {title}
        </Text>
        {children}
      </View>
      {canShareImage && <Button label="Share" variant="secondary" onPress={() => shareImage(card)} />}
    </View>
  );
};

/** The headline figure of a card. */
const Big = ({ value, unit }: { value: string; unit: string }) => (
  <View accessible accessibilityLabel={`${value} ${unit}`} style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
    <Text variant="display" size="xl" numeric>
      {value}
    </Text>
    <Text variant="label" tone="ink">
      {unit}
    </Text>
  </View>
);

/** The year as a grid of weeks, one square a day: orange for strength, then green for a run, blue for a walk. */
const YearGrid = ({ days }: { days: WrappedDay[] }) => {
  const { colors } = useTheme();
  const weeks = new Map<string, (WrappedDay | null)[]>();
  for (const day of days) {
    const monday = startOfWeek(day.date);
    const week = weeks.get(monday) ?? Array.from({ length: 7 }, () => null);
    week[weekdayOf(day.date) - 1] = day;
    weeks.set(monday, week);
  }
  const fill = (day: WrappedDay | null) =>
    !day ? 'transparent' : day.strength ? colors.accent : day.run ? colors.run : day.walk ? colors.walk : colors.rule;
  return (
    <View accessible accessibilityLabel="Every day of the year, coloured by training" style={{ flexDirection: 'row', gap: 1 }}>
      {[...weeks.values()].map((week, index) => (
        <View key={index} style={{ flex: 1, gap: 1 }}>
          {week.map((day, weekday) => (
            <View key={weekday} style={{ aspectRatio: 1, backgroundColor: fill(day) }} />
          ))}
        </View>
      ))}
    </View>
  );
};

const Legend = () => {
  const { colors } = useTheme();
  const items = [
    { label: 'Strength', color: colors.accent },
    { label: 'Run', color: colors.run },
    { label: 'Walk', color: colors.walk },
  ];
  return (
    <View style={{ flexDirection: 'row', gap: space.lg }}>
      {items.map((item) => (
        <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
          <View style={{ width: 8, height: 8, backgroundColor: item.color }} />
          <Text variant="label">{item.label}</Text>
        </View>
      ))}
    </View>
  );
};

/** Labelled bars on one scale. A row with `highlight: false` is drawn in the rule colour. */
const Bars = ({ rows, color }: { rows: { label: string; value: number; detail: string; highlight?: boolean }[]; color: string }) => {
  const { colors } = useTheme();
  const most = Math.max(...rows.map((row) => row.value), 1);
  return (
    <View style={{ gap: space.sm }}>
      {rows.map((row) => (
        <View key={row.label} accessible accessibilityLabel={`${row.label}: ${row.detail}`} style={{ gap: space.xs }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text variant="label" tone={row.highlight ? 'ink' : 'muted'}>{row.label}</Text>
            <Text variant="label" tone="ink" numeric>{row.detail}</Text>
          </View>
          <View style={{ height: 12, width: `${(row.value / most) * 100}%`, backgroundColor: row.highlight === false ? colors.rule : color }} />
        </View>
      ))}
    </View>
  );
};

const Cards = ({ wrapped }: { wrapped: Wrapped }) => {
  const { colors } = useTheme();
  const { year, strength, lifting, lifts, runs, walks, steps, visits } = wrapped;
  const bestVisits = Math.max(...visits.byYear.map((entry) => entry.visits), 0);

  return (
    <>
      <Card year={year} title="Your year">
        <Big value={formatCount(wrapped.activeDays)} unit="active days" />
        <YearGrid days={wrapped.days} />
        <Legend />
        <StatGrid>
          <Stat label="Strength" value={formatCount(strength.days)} unit="days" />
          <Stat label="Runs" value={formatCount(runs.count)} />
          <Stat label="Walks" value={formatCount(walks.count)} />
          <Stat label="Gym visits" value={formatCount(visits.count)} />
        </StatGrid>
      </Card>

      {strength.days > 0 && (
        <Card year={year} title="Strength">
          <Big value={formatCount(strength.days)} unit="days" />
          <StatGrid>
            <Stat label="Hours" value={hours(strength.minutes)} />
            <Stat label="3+ a week" value={formatCount(strength.weeksAtThree)} unit={`of ${strength.weeks} weeks`} />
            {strength.bestMonth && (
              <Stat label="Best month" value={monthNames[strength.bestMonth.month - 1].slice(0, 3)} unit={`${strength.bestMonth.days} days`} />
            )}
            {strength.favouriteWeekday && <Stat label="Favourite day" value={weekdayNames[strength.favouriteWeekday - 1]} />}
            {lifting && <Stat label="Sets logged" value={formatCount(lifting.sets)} />}
            {lifting && <Stat label="Volume" value={formatKg(lifting.volume)} unit="kg" />}
          </StatGrid>
          {lifting && <Text tone="muted">{`Sets and volume count from ${formatDay(lifting.since)}, the first set logged this year.`}</Text>}
        </Card>
      )}

      {lifts.length > 0 && (
        <Card year={year} title="Heaviest lifts">
          <Big value={formatWeight(lifts[0].kg)} unit={`kg · ${lifts[0].exercise}${lifts[0].perHand ? ' · per hand' : ''}`} />
          {lifts.length > 1 && (
            <View style={{ borderTopWidth: border.heavy, borderColor: colors.ink }}>
              {/* The heaviest is the headline, so the list starts with the next one. */}
              {lifts.slice(1).map((lift) => (
                <View
                  key={lift.exercise}
                  accessible
                  accessibilityLabel={`${lift.exercise}: ${formatWeight(lift.kg)} kg${lift.perHand ? ' per hand' : ''} for ${lift.reps} reps`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: border.hairline, borderColor: colors.rule }}>
                  <View style={{ flex: 1, gap: space.xs }}>
                    <Text variant="bodyStrong">{lift.exercise}</Text>
                    <Text variant="label">{`× ${lift.reps}${lift.perHand ? ' · per hand' : ''}`}</Text>
                  </View>
                  <Text variant="display" size="md" numeric>
                    {`${formatWeight(lift.kg)} kg`}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </Card>
      )}

      {runs.count > 0 && (
        <Card year={year} title="Running">
          <Big value={km(runs.km)} unit="km" />
          <StatGrid>
            <Stat label="Runs" value={formatCount(runs.count)} />
            <Stat label="Hours" value={hours(runs.minutes)} />
            <Stat wide label="Longest run" value={runs.longestKm.toFixed(1)} unit="km" />
          </StatGrid>
          <Bars
            color={colors.run}
            rows={(['long', 'speed', 'easy'] as const)
              .filter((type) => runs.minutesByType[type] > 0)
              .map((type) => ({ label: type, value: runs.minutesByType[type], detail: `${hours(runs.minutesByType[type])} h` }))}
          />
        </Card>
      )}

      {(walks.count > 0 || steps.total > 0) && (
        <Card year={year} title="Walking">
          <Big value={formatCount(steps.total)} unit="steps" />
          <StatGrid>
            <Stat label="Walks" value={formatCount(walks.count)} />
            <Stat label="Hours" value={hours(walks.minutes)} />
            <Stat label="Daily average" value={formatCount(steps.days > 0 ? steps.total / steps.days : 0)} unit="steps" />
            <Stat label="Walked" value={km(walks.km)} unit="km" />
            {steps.best && <Stat wide label={`Best day · ${formatDay(steps.best.date)}`} value={formatCount(steps.best.steps)} unit="steps" />}
          </StatGrid>
        </Card>
      )}

      {visits.count > 0 && (
        <Card year={year} title="At the gym">
          <Big value={formatCount(visits.count)} unit="visits" />
          <Bars
            color={colors.accent}
            rows={visits.byYear.map((entry) => ({
              label: entry.year,
              value: entry.visits,
              detail: formatCount(entry.visits),
              highlight: entry.year === year,
            }))}
          />
          {visits.count === bestVisits && visits.byYear.length > 1 && <Text tone="muted">Your most gym visits in a year yet.</Text>}
        </Card>
      )}
    </>
  );
};

const WrappedScreen = () => {
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ year?: string }>();
  const today = useTraining().training?.today;
  const year = params.year && /^\d{4}$/.test(params.year) ? params.year : today?.slice(0, 4);
  const [wrapped, setWrapped] = useState<Wrapped>();
  const [failed, setFailed] = useState<string>();

  useEffect(() => {
    if (!today || !year) return;
    let current = true;
    loadWrapped(db, year, today)
      .then((next) => {
        if (current) setWrapped(next);
      })
      .catch((error: unknown) => {
        if (current) setFailed(error instanceof Error ? error.message : String(error));
      });
    return () => {
      current = false;
    };
  }, [db, year, today]);

  return (
    <Screen eyebrow="Wrapped" title={year ?? ''}>
      {failed ? (
        <Text tone="muted">{`Couldn’t load ${year}: ${failed}`}</Text>
      ) : !wrapped ? (
        <View style={{ minHeight: 240 }} />
      ) : wrapped.activeDays === 0 && wrapped.visits.count === 0 ? (
        <Text tone="muted">{`Nothing recorded in ${wrapped.year} yet. Workouts, runs, walks and gym visits add up here.`}</Text>
      ) : (
        <Cards wrapped={wrapped} />
      )}
      <Button label="Back" variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/plan'))} />
    </Screen>
  );
};

export default WrappedScreen;
