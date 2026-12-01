import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Stepper } from '@/components/ui/stepper';
import { Text } from '@/components/ui/text';
import { logWalk } from '@/data/db';
import { formatCount } from '@/data/format';
import type { LocalDate } from '@/data/types';
import { notifyHistoryChanged } from '@/hooks/use-sync';
import { isGarminConnected } from '@/integrations/garmin';
import { sendWalksToGarmin } from '@/integrations/garmin/send';
import { logSync } from '@/integrations/sync-log';
import { toLocalDateString } from '@/integrations/types';
import { space } from '@/theme/tokens';
import { estimateWalk, kmPerMile } from '@/walks/estimate';
import { useWalkingPace } from '@/walks/settings';

type Props = { day: LocalDate };

/**
 * When a walk logged on `day` started: it ends now on the current day, at 6 pm on an earlier one,
 * and never starts before the day's midnight, since Garmin files an activity on the day it starts.
 */
const walkStart = (day: LocalDate, minutes: number) => {
  const [year, month, date] = day.split('-').map(Number);
  const midnight = new Date(year, month - 1, date);
  const end = day === toLocalDateString(new Date()) ? new Date() : new Date(year, month - 1, date, 18);
  return new Date(Math.max(end.getTime() - minutes * 60000, midnight.getTime()));
};

/**
 * Logs a walk done without the watch: its length, with steps and distance worked out from the
 * pace in Settings. With Garmin connected the walk goes straight to Garmin Connect, and a failed
 * send waits for "Sync with Garmin". Once logged, the form gives way to the result, so a second
 * tap can't log the walk twice.
 */
export const WalkLog = ({ day }: Props) => {
  const db = useSQLiteContext();
  const pace = useWalkingPace();
  const [minutes, setMinutes] = useState(30);
  const [logged, setLogged] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!pace) return null;
  const { steps, km } = estimateWalk(minutes, pace);
  const miles = (km / kmPerMile).toFixed(1);

  const log = async () => {
    setBusy(true);
    setError(null);
    try {
      await logWalk(db, { date: day, startedAt: walkStart(day, minutes).toISOString(), minutes, km, steps });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
      return;
    }
    setLogged(`Logged a ${minutes} min walk, ${formatCount(steps)} steps`);
    notifyHistoryChanged();
    if (await isGarminConnected()) {
      sendWalksToGarmin(db).catch((caught: unknown) => logSync('garmin', `walk send failed: ${String(caught)}`));
    }
  };

  if (logged) return <Text accessibilityLiveRegion="polite">{logged}</Text>;

  return (
    <View style={{ gap: space.sm }}>
      <Text variant="label">Walked without the watch?</Text>
      <Stepper label="Walk length" value={minutes} step={5} min={5} max={300} unit="min" onChange={setMinutes} />
      <Text tone="muted" numeric>
        {formatCount(steps)} steps · {miles} mi
      </Text>
      <Button label="Log walk" variant="secondary" disabled={busy} onPress={log} />
      {error && <Text accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  );
};
