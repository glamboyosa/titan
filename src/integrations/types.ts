export type ActivitySource = 'strava' | 'garmin' | 'gymmaster';

export type ActivityKind = 'strength' | 'run' | 'walk' | 'ride' | 'visit' | 'other';

/** One activity from an outside service, normalized so attendance can merge sources. */
export type ExternalActivity = {
  source: ActivitySource;
  externalId: string;
  /** Local wall-clock time with no offset, e.g. `2026-11-27T16:08:21`. */
  startedAt: string;
  kind: ActivityKind;
  durationMin?: number;
  distanceKm?: number;
  /** Steps of a walk the watch didn't record, which the day's step total leaves out. */
  steps?: number;
};

/** Formats a date as `YYYY-MM-DD` in the device's time zone, as the date filters expect. */
export const toLocalDateString = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
