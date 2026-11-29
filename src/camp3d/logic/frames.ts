// Frame times, summed up for the playtest logs: how smooth the camp ran.

export interface FrameSummary {
  frames: number;
  medianMs: number;
  /** The slowest 5% start here. */
  p95Ms: number;
  worstMs: number;
  /** Frames a second, from the median. */
  fps: number;
}

const round = (ms: number) => Math.round(ms * 10) / 10;

/** The median, the 95th percentile and the worst of some frame times (ms). */
export function summariseFrames(frames: readonly number[]): FrameSummary {
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (share: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
  const median = at(0.5);
  return {
    frames: sorted.length,
    medianMs: round(median),
    p95Ms: round(at(0.95)),
    worstMs: round(sorted[sorted.length - 1] ?? 0),
    fps: median > 0 ? Math.round(1000 / median) : 0,
  };
}
