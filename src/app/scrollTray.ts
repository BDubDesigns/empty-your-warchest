/**
 * A rounded, see-through tray around a row that scrolls sideways (style it with `.hud-tray`, in
 * style.css), with a thin scroll bar of our own along its bottom edge so it looks the same on every
 * phone. The thumb is the share in view and follows the scroll; the bar only shows when the row is
 * wider than the tray.
 *
 * `row` is the scrolling element (`overflow-x: auto`, class `.hud-tray-row`). Append `tray` where
 * the row should sit, and call `sync()` after changing the row's contents (resizes and scrolls are
 * followed by itself).
 */
export function scrollTray(row: HTMLElement): { tray: HTMLElement; sync: () => void } {
  const tray = document.createElement('div');
  tray.className = 'hud-tray';
  const track = document.createElement('div');
  track.className = 'hud-tray-track';
  const thumb = document.createElement('div');
  thumb.className = 'hud-tray-thumb';
  track.append(thumb);
  row.classList.add('hud-tray-row');
  tray.append(row, track);
  const sync = () => {
    const { scrollWidth, clientWidth, scrollLeft } = row;
    const over = scrollWidth > clientWidth + 1;
    tray.dataset.overflow = over ? 'true' : 'false';
    if (!over) return;
    thumb.style.width = `${String((clientWidth / scrollWidth) * 100)}%`;
    // A translate in % is of the thumb's own width, so this is scrollLeft / scrollWidth of the track.
    thumb.style.transform = `translateX(${String((scrollLeft / clientWidth) * 100)}%)`;
  };
  row.addEventListener('scroll', sync, { passive: true });
  new ResizeObserver(sync).observe(row);
  return { tray, sync };
}
