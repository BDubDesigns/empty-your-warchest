// Which building a tap is on, from each building's box as it shows on the screen (the view
// projects them). Pure, so it's tested without a renderer.

/** A box on the screen (CSS px): what a tap there opens. */
export interface ScreenBox {
  station: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function distanceTo(box: ScreenBox, x: number, y: number): number {
  const dx = Math.max(box.left - x, 0, x - box.right);
  const dy = Math.max(box.top - y, 0, y - box.bottom);
  return Math.hypot(dx, dy);
}

/**
 * The station a tap at (x, y) opens: the box it's in (the one whose middle is nearest, if it's in
 * more than one, as a building in front overlaps the one behind), or else the nearest box within
 * `snap` px (small buildings are hard to hit on a phone). None if it's further than that from all.
 */
export function pickStation(
  boxes: readonly ScreenBox[],
  x: number,
  y: number,
  snap: number,
): string | undefined {
  let best: { station: string; score: number } | undefined;
  for (const box of boxes) {
    const away = distanceTo(box, x, y);
    if (away > snap) continue;
    const middle = Math.hypot((box.left + box.right) / 2 - x, (box.top + box.bottom) / 2 - y);
    // Inside a box always beats near one; among those inside, the nearest middle wins.
    const score = away === 0 ? middle : 1e6 + away;
    if (!best || score < best.score) best = { station: box.station, score };
  }
  return best?.station;
}
