import type { Evidence, EvidenceSource } from '@/data/types';

const kindNames: Record<Evidence['kind'], string> = { strength: 'Strength', run: 'Run', walk: 'Walk', visit: 'Gym' };

// Garmin, Strava and GymMaster often report the same activity, so each kind shows one source's
// rows: the first source here that has any.
const sourceOrder: EvidenceSource[] = ['strava', 'garmin', 'gymmaster', 'log', 'manual'];
const kindOrder: Evidence['kind'][] = ['strength', 'run', 'walk', 'visit'];

export type Activity = { kind: Evidence['kind']; label: string; value: string; unit?: string };

/**
 * One tile per kind of activity, with its minutes and distance added up. Walks logged by hand are
 * added to the synced source's walks, since no watch recorded them.
 */
export const summarizeActivities = (evidence: Omit<Evidence, 'date'>[]): Activity[] =>
  kindOrder.flatMap<Activity>((kind) => {
    const handLogged = kind === 'walk' ? evidence.filter((row) => row.kind === kind && row.source === 'manual') : [];
    const source = sourceOrder.find(
      (candidate) => !(kind === 'walk' && candidate === 'manual') && evidence.some((row) => row.kind === kind && row.source === candidate),
    );
    const rows = [...evidence.filter((row) => row.kind === kind && row.source === source), ...handLogged];
    if (rows.length === 0) return [];
    const runType = kind === 'run' && rows.length === 1 ? rows[0].runType : null;
    // Strava can split one gym session into several entries, so only runs are counted.
    const label = kind === 'run' && rows.length > 1 ? `${rows.length} runs` : runType ? `${runType} run` : kindNames[kind];
    if (kind === 'visit') return [{ kind, label, value: '✓' }];
    const minutes = rows.reduce((total, row) => total + (row.durationMin ?? 0), 0);
    const km = rows.reduce((total, row) => total + (row.distanceKm ?? 0), 0);
    if (minutes === 0) return [km > 0 ? { kind, label, value: String(Math.round(km * 10) / 10), unit: 'km' } : { kind, label, value: '✓' }];
    return [{ kind, label, value: String(Math.round(minutes)), unit: km > 0 ? `min · ${Math.round(km * 10) / 10} km` : 'min' }];
  });
