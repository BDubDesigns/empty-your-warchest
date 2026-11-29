/** Minutes left as "4:05" (or "0:12"): the farm's countdowns, at the farm and on its camp tile. */
export function clockText(minutes: number): string {
  const seconds = Math.max(Math.ceil(minutes * 60), 0);
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
}
