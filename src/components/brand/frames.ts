/**
 * Pixel geometry for the Titan mark and the celebration sprites, in grid cells. The app draws
 * these as Views and `scripts/generate-icons.mjs` rasterises the same data into the app icons,
 * so this file stays free of imports and path aliases that Node can't resolve.
 */

/** `bar` is the barbell and the T's stem (ink); `plate` is the weight plates (accent in the app). */
export type Tone = 'bar' | 'plate';

export type Rect = { x: number; y: number; w: number; h: number; tone: Tone };

/** One sprite frame, shown for `ms` before the next. The last frame holds. */
export type Frame = { rects: Rect[]; ms: number };

export const markSize = { width: 14, height: 12 } as const;

/**
 * The mark is a T whose crossbar is a loaded barbell. `barTop` lowers the bar into a dip; `plateLag`
 * drops the plates below the bar, as they trail it on a fast drive up.
 */
const markPose = (barTop: number, plateLag = 0): Rect[] => {
  const plateTop = barTop + plateLag;
  return [
    { x: 0, y: plateTop, w: 2, h: 6, tone: 'plate' },
    { x: 12, y: plateTop, w: 2, h: 6, tone: 'plate' },
    { x: 2, y: barTop + 2, w: 10, h: 2, tone: 'bar' },
    { x: 5, y: barTop + 4, w: 4, h: markSize.height - barTop - 4, tone: 'bar' },
  ];
};

export const markRects = markPose(0);

/** One overhead rep: dip, drive, lockout, and the plates settling. Starts and ends on the static mark. */
export const repFrames: Frame[] = [
  { rects: markRects, ms: 120 },
  { rects: markPose(1), ms: 70 },
  { rects: markPose(2), ms: 120 },
  { rects: markPose(1, 1), ms: 60 },
  { rects: markPose(0, 1), ms: 70 },
  { rects: markRects, ms: 0 },
];

export const burstSize = 9;

const dot = (x: number, y: number): Rect => ({ x, y, w: 1, h: 1, tone: 'plate' });

/** A pixel starburst that pops out from its centre and vanishes: the last frame is empty. */
export const burstFrames: Frame[] = [
  { rects: [dot(4, 4)], ms: 50 },
  {
    rects: [
      { x: 3, y: 4, w: 3, h: 1, tone: 'plate' },
      { x: 4, y: 3, w: 1, h: 3, tone: 'plate' },
    ],
    ms: 60,
  },
  {
    rects: [
      { x: 4, y: 1, w: 1, h: 2, tone: 'plate' },
      { x: 4, y: 6, w: 1, h: 2, tone: 'plate' },
      { x: 1, y: 4, w: 2, h: 1, tone: 'plate' },
      { x: 6, y: 4, w: 2, h: 1, tone: 'plate' },
      dot(2, 2),
      dot(6, 2),
      dot(2, 6),
      dot(6, 6),
    ],
    ms: 80,
  },
  { rects: [dot(4, 0), dot(4, 8), dot(0, 4), dot(8, 4), dot(1, 1), dot(7, 1), dot(1, 7), dot(7, 7)], ms: 90 },
  { rects: [], ms: 0 },
];

/** Total running time of a sprite, up to the moment its last frame starts. */
export const spriteDuration = (frames: Frame[]) => frames.reduce((sum, frame) => sum + frame.ms, 0);

/**
 * Which frame shows `elapsed` ms in; -1, so nothing shows, before the sprite starts. Runs on the UI
 * thread, hence the worklet directive.
 */
export const frameAt = (frames: Frame[], elapsed: number) => {
  'worklet';
  if (elapsed < 0) return -1;
  let start = 0;
  for (let index = 0; index < frames.length - 1; index++) {
    start += frames[index].ms;
    if (elapsed < start) return index;
  }
  return frames.length - 1;
};
