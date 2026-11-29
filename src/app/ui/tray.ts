/**
 * The kit's tray (tray.css): a wood board with gold trim round a row of chips that hugs them,
 * centres, and scrolls sideways when they don't fit, with a thin scroll bar of our own along its
 * bottom edge so it looks the same on every phone. The thumb is the share in view and follows the scroll; the bar only shows when the row is
 * wider than the tray.
 *
 * `row` is the scrolling element (it gets the class `.hud-tray-row`, which lays it out). Append `tray` where
 * the row should sit, and call `sync()` after changing the row's contents (resizes, scrolls and
 * added or removed children are followed by itself).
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
  // A row whose chips are swapped (a picker that re-lists itself) re-checks by itself, and brings
  // the picked chip into view, so a long row never opens with the pick off the edge.
  new MutationObserver(() => {
    const picked = row.querySelector<HTMLElement>(':scope > [aria-checked="true"]');
    if (picked && row.scrollWidth > row.clientWidth + 1) {
      const chip = picked.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      row.scrollLeft += chip.left + chip.width / 2 - (box.left + box.width / 2);
    }
    sync();
  }).observe(row, { childList: true });
  return { tray, sync };
}

/**
 * The same tray, docked on the scene (centred across), for a picker outside the HUD zones: the
 * station's own `dockClass` sets only how far from the top or bottom it sits. For a picker that sits on the scene: the row shows
 * and hides with `row.hidden`, and the tray follows. Append the returned tray where the row was.
 */
export function fitTray(row: HTMLElement, dockClass: string): HTMLElement {
  const { tray } = scrollTray(row);
  tray.classList.add('hud-tray-fit', dockClass);
  return tray;
}
