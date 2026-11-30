/** A sign's box on the screen (CSS px, post included) and which screen edges it's pushed against. */
export interface StackItem {
  left: number;
  top: number;
  width: number;
  height: number;
  edges: { left: boolean; right: boolean; top: boolean; bottom: boolean };
}

/** Whether two boxes overlap, or come within `gap` of each other along the axis a sign slides. */
const overlaps = (a: StackItem, b: StackItem, gap: number, vertical: boolean): boolean => {
  const tall = vertical ? gap : 0;
  const wide = vertical ? 0 : gap;
  return (
    a.left < b.left + b.width + wide &&
    b.left < a.left + a.width + wide &&
    a.top < b.top + b.height + tall &&
    b.top < a.top + a.height + tall
  );
};

/**
 * Keeps the signs pushed against a screen edge from overlapping any other sign: each slides along
 * its edge (down a left or right one, across a top or bottom one, within `edge` of the corners) to
 * just past what it overlaps, `gap` clear, so two on the same edge stack in their order. Moves
 * only those against an edge (the items are changed in place); the rest stay where they are.
 */
export function stackAlongEdges(
  items: readonly StackItem[],
  gap: number,
  edge: number,
  width: number,
  height: number,
): void {
  const movers = items.filter(
    (item) => item.edges.left || item.edges.right || item.edges.top || item.edges.bottom,
  );
  // A slide can bump into the next sign, so a few passes (stops as soon as none moved).
  for (let pass = 0; pass <= items.length; pass++) {
    let moved = false;
    for (const item of movers) {
      const vertical = item.edges.left || item.edges.right;
      const min = edge;
      const max = (vertical ? height : width) - edge - (vertical ? item.height : item.width);
      const size = vertical ? item.height : item.width;
      for (const other of items) {
        if (other === item || !overlaps(item, other, gap, vertical)) continue;
        const at = vertical ? item.top : item.left;
        const otherAt = vertical ? other.top : other.left;
        // Two that can both slide: the one further along makes way (if it has the room), the
        // earlier stays put.
        const room = (vertical ? height : width) - edge - (vertical ? other.height : other.width);
        const further =
          at < otherAt || (at === otherAt && items.indexOf(item) < items.indexOf(other));
        if (movers.includes(other) && further && at + size + gap <= room) continue;
        const otherSize = vertical ? other.height : other.width;
        const before = otherAt - gap - size;
        const after = otherAt + otherSize + gap;
        // Away from the other: the way it already leans, or the other way if that's off the screen.
        const lean = at < otherAt ? before : after;
        const to = Math.min(
          max,
          Math.max(min, lean >= min && lean <= max ? lean : at < otherAt ? after : before),
        );
        if (to === at) continue;
        if (vertical) item.top = to;
        else item.left = to;
        moved = true;
      }
    }
    if (!moved) break;
  }
}
