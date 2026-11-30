import { burstFrames, burstSize, markSize, repFrames } from '@/components/brand/frames';
import { Sprite } from '@/components/brand/sprite';

type MarkProps = {
  /** Points per pixel of the 14 × 12 grid. */
  cell: number;
  /** Plays one overhead rep on mount. */
  play?: boolean;
  delay?: number;
  onDone?: () => void;
};

/** The Titan mark: a T whose crossbar is a loaded barbell. */
export const TitanMark = ({ cell, play = false, delay, onDone }: MarkProps) => (
  <Sprite frames={repFrames} width={markSize.width} height={markSize.height} cell={cell} play={play} delay={delay} onDone={onDone} />
);

/** A pixel starburst that pops and vanishes in under 300 ms. Draws nothing with reduced motion. */
export const Burst = ({ cell, delay }: { cell: number; delay?: number }) => (
  <Sprite frames={burstFrames} width={burstSize} height={burstSize} cell={cell} play delay={delay} hiddenUntilStart />
);
