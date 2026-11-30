import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { View } from 'react-native';

import { canShareImage, shareImage } from '@/components/recap/share-image';
import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Rule } from '@/components/ui/rule';
import { Segmented } from '@/components/ui/segmented';
import { Stat, StatGrid } from '@/components/ui/stat';
import { Text } from '@/components/ui/text';
import { listBlocks, listEvidenceBetween, listRecapYears, listRuns, listSetsBetween } from '@/data/db';
import { formatKg, formatWeight } from '@/data/format';
import { buildRecap, type Recap } from '@/data/volume';
import { useTraining } from '@/hooks/use-training';
import { isGarminConnected } from '@/integrations/garmin';
import { importGarminStrength } from '@/integrations/history-import';
import { useTheme } from '@/theme/theme-provider';
import { space } from '@/theme/tokens';

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const runRows = [
  { key: 'long', label: 'Long' },
  { key: 'speed', label: 'Speed' },
  { key: 'easy', label: 'Easy' },
  { key: 'untyped', label: 'Untyped' },
] as const;

// GymMaster visits can reach back several years; the picker keeps to the latest few.
const maxYears = 5;

const Section = ({ title, empty, children }: { title: string; empty?: string; children?: ReactNode }) => (
  <View style={{ gap: space.sm }}>
    <Text variant="label" tone="ink">{title}</Text>
    {empty ? <Text tone="muted">{empty}</Text> : children}
  </View>
);

const RunMinutes = ({ recap }: { recap: Recap }) => {
  const { colors } = useTheme();
  const most = Math.max(...Object.values(recap.runMinutes));
  return (
    <View style={{ gap: space.sm }}>
      {runRows
        .filter((row) => row.key !== 'untyped' || recap.runMinutes.untyped > 0)
        .map((row) => (
          <View key={row.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Text variant="label" style={{ width: 64 }}>{row.label}</Text>
            <View style={{ flex: 1, height: 12 }}>
              <View style={{ height: 12, width: `${most > 0 ? (recap.runMinutes[row.key] / most) * 100 : 0}%`, backgroundColor: colors.run }} />
            </View>
            <Text variant="label" tone="ink" numeric style={{ minWidth: 64, textAlign: 'right' }}>
              {Math.round(recap.runMinutes[row.key])} min
            </Text>
          </View>
        ))}
    </View>
  );
};

const RecapScreen = () => {
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const { training } = useTraining();
  const card = useRef<ComponentRef<typeof View>>(null);
  const [years, setYears] = useState<string[]>([]);
  const [year, setYear] = useState<string>();
  const [recap, setRecap] = useState<Recap>();
  const [garmin, setGarmin] = useState(false);
  const [importing, setImporting] = useState<{ done: number; total: number } | null>(null);
  const [importNote, setImportNote] = useState<string>();

  const thisYear = training?.today.slice(0, 4);
  const shownYear = year ?? thisYear;

  useEffect(() => {
    isGarminConnected().then(setGarmin);
  }, []);

  const load = useCallback(async () => {
    if (!training || !thisYear || !shownYear) return null;
    const from = `${shownYear}-01-01`;
    const to = `${shownYear}-12-31`;
    const [found, sets, evidence, runs, blocks] = await Promise.all([
      listRecapYears(db),
      listSetsBetween(db, from, to),
      listEvidenceBetween(db, from, to),
      listRuns(db, from, to),
      listBlocks(db),
    ]);
    return {
      years: [...new Set([thisYear, ...found])].sort((a, b) => b.localeCompare(a)).slice(0, maxYears),
      recap: buildRecap({ year: shownYear, today: training.today, sets, evidence, runs, blocks, away: training.away }),
    };
  }, [db, training, thisYear, shownYear]);

  useEffect(() => {
    let cancelled = false;
    load().then((loaded) => {
      if (cancelled || !loaded) return;
      setYears(loaded.years);
      setRecap(loaded.recap);
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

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
      const loaded = await load();
      if (loaded) {
        setYears(loaded.years);
        setRecap(loaded.recap);
      }
    } catch (error) {
      setImportNote(`Couldn’t import: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setImporting(null);
    }
  };

  if (!recap || !shownYear) return <Screen title="Recap" subtitle="" />;

  const nothing = recap.volume === 0 && recap.sessions === 0 && recap.gymVisits === 0 && recap.runs === 0;

  return (
    <Screen eyebrow="Year in review" title={`${shownYear} recap`}>
      {years.length > 1 && (
        <Segmented label="Year" options={years.map((value) => ({ value, label: value }))} value={shownYear} onChange={setYear} />
      )}

      {/* The card is what gets shared, so it carries its own name and background. */}
      <View ref={card} collapsable={false} style={{ gap: space.xl, backgroundColor: colors.paper, paddingVertical: space.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Text variant="display" size="sm">Titan</Text>
          <Text variant="label">{shownYear}</Text>
        </View>

        {nothing && (
          <Text tone="muted">
            Nothing recorded in {shownYear} yet. Logged sets, synced runs and gym visits add up here over the year.
          </Text>
        )}

        <StatGrid>
          <Stat wide label="Volume lifted" value={formatKg(recap.volume)} unit="kg" />
          <Stat label="Sessions" value={String(recap.sessions)} />
          <Stat label="Gym visits" value={String(recap.gymVisits)} />
          <Stat label="Runs" value={String(recap.runs)} />
          <Stat label="Best streak" value={String(recap.longestStreak)} unit={recap.longestStreak === 1 ? 'week' : 'weeks'} />
        </StatGrid>

        <Section title="Run minutes" empty={recap.runs === 0 ? 'Runs from Garmin, Strava and the daily tick show here by type.' : undefined}>
          <RunMinutes recap={recap} />
        </Section>

        <Section
          title="Best lifts · e1RM"
          empty={recap.bestLifts.length === 0 ? 'Your strongest lifts by estimated one-rep max show here once you log sets.' : undefined}>
          {recap.bestLifts.map((lift, index) => (
            <View key={lift.exercise}>
              {index > 0 && <Rule />}
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.md, paddingVertical: space.sm }}>
                <Text variant="display" size="sm" numeric style={{ width: 20 }}>{index + 1}</Text>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">{lift.exercise}</Text>
                  <Text variant="label" numeric>
                    {formatWeight(lift.e1rmSet.weightKg)} kg × {lift.e1rmSet.reps}
                  </Text>
                </View>
                <Text variant="display" size="sm" numeric>{formatWeight(lift.e1rm)}</Text>
                <Text variant="label" tone="ink">kg</Text>
              </View>
            </View>
          ))}
        </Section>

        <StatGrid>
          <Stat wide label="Most trained" value={recap.topMuscle?.group ?? '—'} unit={recap.topMuscle ? `${recap.topMuscle.sets} sets` : undefined} />
          <Stat
            wide
            label="Biggest month"
            value={recap.topMonth ? monthNames[recap.topMonth.month - 1] : '—'}
            unit={recap.topMonth ? `${formatKg(recap.topMonth.volume)} kg` : undefined}
          />
        </StatGrid>
      </View>

      {canShareImage && !nothing && <Button label="Share as image" onPress={() => shareImage(card)} />}

      {garmin && (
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
