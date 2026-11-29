import { setHold, uiButton, type ButtonOptions } from './button';
import { chipCount, uiChip } from './chip';
import { el } from './dom';
import { hudLayout } from './hud';
import { tokens } from './tokens';
import { scrollTray } from './tray';
import './kitPage.css';

/** A head-like chip for the demos: a glyph over its label, optionally locked or with a count. */
function demoChip(
  glyph: string,
  label: string,
  extra: { on?: boolean; locked?: boolean; count?: number } = {},
) {
  const chip = uiChip({ role: 'radio', ariaLabel: label });
  chip.setAttribute('aria-checked', String(extra.on ?? false));
  if (extra.locked) chip.classList.add('ui-chip-locked');
  chip.append(el('span', 'kit-glyph', glyph), el('span', 'ui-chip-label', label));
  if (extra.count !== undefined) chip.append(chipCount(extra.count));
  // Tapping picks it, like a real tray.
  chip.addEventListener('click', () => {
    if (extra.locked) return;
    for (const other of chip.parentElement?.children ?? [])
      other.setAttribute('aria-checked', 'false');
    chip.setAttribute('aria-checked', 'true');
  });
  return chip;
}

function demoTray(count: number): HTMLElement {
  const glyphs = ['⊕', '✳', '✻', '❋', '✺', '✹', '❂', '✷', '✶', '✵'];
  const row = el('div', 'kit-heads');
  row.setAttribute('role', 'radiogroup');
  for (let index = 0; index < count; index++) {
    const locked = index === count - 1 && count > 1;
    row.append(
      demoChip(glyphs[index % glyphs.length] ?? '✳', locked ? 'Lv 9' : String(index + 2), {
        on: index === 1,
        locked,
      }),
    );
  }
  const { tray } = scrollTray(row);
  return tray;
}

function section(title: string, ...children: Node[]): HTMLElement {
  const box = el('section', 'kit-section');
  box.append(el('h2', 'kit-heading', title), ...children);
  return box;
}

function row(...children: Node[]): HTMLElement {
  const element = el('div', 'kit-row');
  element.append(...children);
  return element;
}

/** A row of one button variant: plain, pressed (a toggle on), disabled, small, and large. */
function variantRow(label: string, options: ButtonOptions): HTMLElement {
  const pressed = uiButton(label, options);
  pressed.setAttribute('aria-pressed', 'true');
  const disabled = uiButton(label, options);
  disabled.disabled = true;
  return row(
    uiButton(label, options),
    pressed,
    disabled,
    uiButton(label, { ...options, size: 'sm' }),
    uiButton(label, { ...options, size: 'lg' }),
  );
}

/**
 * Debug → UI kit: every kit component in every state on one scrolling page, to judge the look
 * and screenshot it. Resolves once it's closed.
 */
export function openKitPage(parent: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const page = el('div', 'kit-page');
    page.setAttribute('role', 'dialog');
    page.setAttribute('aria-label', 'UI kit');
    const close = uiButton('Close', {
      variant: 'secondary',
      size: 'sm',
      className: 'kit-close',
      onTap: () => {
        page.remove();
        resolve();
      },
    });
    const header = el('header', 'kit-header');
    header.append(el('h1', 'kit-title', 'UI kit'), close);

    const swatches = el('div', 'kit-swatches');
    for (const [name, value] of Object.entries(tokens.color)) {
      const swatch = el('div', 'kit-swatch');
      swatch.style.setProperty('--kit-swatch', value);
      swatch.append(el('span', 'kit-swatch-name', name));
      swatches.append(swatch);
    }

    const hold = uiButton('Splendid!', { variant: 'hold', className: 'kit-hold' });
    const holdFull = uiButton('Splendid!', { variant: 'hold' });
    setHold(holdFull, 'ready');
    const holdAgain = uiButton('Fill again', {
      variant: 'secondary',
      size: 'sm',
      onTap: () => {
        setHold(hold, 'filling', 1500);
        window.setTimeout(() => {
          if (hold.dataset.hold === 'filling') setHold(hold, 'ready');
        }, 1500);
      },
    });
    setHold(hold, 'filling', 1500);
    window.setTimeout(() => {
      setHold(hold, 'ready');
    }, 1500);

    const chips = row(
      demoChip('✳', '4'),
      demoChip('✻', '6', { on: true }),
      demoChip('❋', 'Lv 3', { locked: true }),
      demoChip('🍄', 'Cap', { count: 7 }),
      demoChip('🌿', 'Herb', { count: 0, locked: true }),
    );

    // A station HUD in its zones, on a stand-in scene.
    const hud = hudLayout('kit-hud');
    const pill = el('div', 'kit-pill', '6 staves ×½ ×2 = 3');
    hud.top.append(el('div', 'kit-pill', 'Top zone'));
    hud.hint.append(el('div', 'hud-text-panel kit-hint', 'Drag the log to turn the cuts'));
    hud.readout.append(pill);
    const picker = el('div', 'kit-picker');
    picker.append(
      uiButton('💡', { variant: 'icon', ariaLabel: 'Show the best' }),
      demoTray(4),
      el('div', 'kit-picker-pad'),
    );
    hud.selector.append(picker);
    hud.actions.append(
      uiButton('↺', { variant: 'icon', size: 'lg', ariaLabel: 'Turn left' }),
      uiButton('Strike', { wide: true, size: 'lg' }),
      uiButton('↻', { variant: 'icon', size: 'lg', ariaLabel: 'Turn right' }),
    );
    const scene = el('div', 'kit-scene');
    scene.append(hud.root);

    const body = el('div', 'kit-body');
    body.append(
      section('Colours', swatches),
      section(
        'Type',
        el('p', 'kit-display', 'Cinzel: Back to camp · Strike · Level 10'),
        el('p', 'kit-text', 'System sans for numbers and small text: 1 234 567 · ×½ ×2 = 3'),
      ),
      section(
        'Buttons: plain, toggled on, disabled, small, large',
        variantRow('Strike', { variant: 'primary' }),
        variantRow('Back to camp', { variant: 'secondary' }),
        variantRow('↻', { variant: 'icon', ariaLabel: 'Turn' }),
        variantRow('Fire', { variant: 'danger' }),
        row(
          uiButton('Next log', { wide: true }),
          uiButton('Sense', { variant: 'secondary', size: 'sm' }),
        ),
      ),
      section('Hold to fill (the level-up card)', row(hold, holdFull, holdAgain)),
      section('Chips: plain, picked, locked, count, empty', chips),
      section('Trays: few chips, then too many (scrolls)', row(demoTray(2)), row(demoTray(12))),
      section('Station HUD zones', scene),
    );
    page.append(header, body);
    parent.append(page);
    close.focus({ preventScroll: true });
  });
}
