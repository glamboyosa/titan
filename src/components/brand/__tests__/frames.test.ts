import { burstFrames, burstSize, frameAt, markRects, markSize, repFrames, spriteDuration, type Frame } from '@/components/brand/frames';

const inside = (frames: Frame[], width: number, height: number) =>
  frames.every((frame) => frame.rects.every((r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= width && r.y + r.h <= height));

describe('sprite frames', () => {
  it('keeps every frame on its grid', () => {
    expect(inside(repFrames, markSize.width, markSize.height)).toBe(true);
    expect(inside(burstFrames, burstSize, burstSize)).toBe(true);
  });

  it('starts and ends the rep on the static mark, so the splash handoff has no jump', () => {
    expect(repFrames[0].rects).toEqual(markRects);
    expect(repFrames[repFrames.length - 1].rects).toEqual(markRects);
  });

  it('ends the burst empty, so it leaves nothing behind', () => {
    expect(burstFrames[burstFrames.length - 1].rects).toEqual([]);
  });

  it('keeps celebrations well under 1.2 s', () => {
    expect(spriteDuration(repFrames)).toBeLessThan(1200);
    expect(spriteDuration(burstFrames)).toBeLessThan(1200);
  });
});

describe('frameAt', () => {
  const frames: Frame[] = [
    { rects: [], ms: 100 },
    { rects: [], ms: 50 },
    { rects: [], ms: 0 },
  ];

  it('shows no frame before the sprite starts', () => {
    expect(frameAt(frames, -1)).toBe(-1);
  });

  it('steps through whole frames by elapsed time and holds the last', () => {
    expect(frameAt(frames, 0)).toBe(0);
    expect(frameAt(frames, 99)).toBe(0);
    expect(frameAt(frames, 100)).toBe(1);
    expect(frameAt(frames, 149)).toBe(1);
    expect(frameAt(frames, 150)).toBe(2);
    expect(frameAt(frames, 10_000)).toBe(2);
  });
});
