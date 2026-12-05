import { setHold, uiButton, type ButtonOptions } from './button';
import { cardRow, fillCardStars, uiCard } from './card';
import { chipCount, uiChip } from './chip';
import { setCost, uiCost } from './cost';
import { el } from './dom';
import { Flashes, type FlashTone } from './flash';
import { HintFold, type HintSource } from './hintFold';
import { hudLayout } from './hud';
import { setMeterStar, uiHint, uiPill, uiStarMeter } from './panel';
import { setBubble, uiBubble } from './bubble';
import { aimPost, aimSign, setSign, uiSign } from './sign';
import { compact, compactQuery, tokens } from './tokens';
import { scrollTray } from './tray';
import './kitPage.css';

/**
 * A hint that fades, for the demo: in full, tucked behind its ?, or brought back with it. A
 * stand-in for the rules (no rounds are counted or logged).
 */
function demoFold(state: 'full' | 'tucked' | 'open'): HTMLElement {
  const hints: HintSource = {
    setting: {
      label: 'Hints',
      options: [],
      value: 'fade',
      set: () => undefined,
      onChange: () => () => undefined,
    },
    startRound: () => (state === 'full' ? 0 : 1),
    rounds: () => 0,
    tucked: (rounds) => rounds > 0,
    shown: () => undefined,
    hidden: () => undefined,
  };
  const fold = new HintFold({
    key: 'kit',
    hints,
    className: 'kit-fold-hint',
    boxClass: 'kit-fold',
    text: 'Drag the log to turn the cuts · pick a head · then Strike',
  });
  fold.newRound();
  if (state === 'open') fold.ask.click();
  return fold.root;
}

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

/** A button shown turned off. */
function disabled(button: HTMLButtonElement): HTMLButtonElement {
  button.disabled = true;
  return button;
}

/** A row of one button variant: plain, pressed (a toggle on), disabled, small, and large. */
function variantRow(label: string, options: ButtonOptions): HTMLElement {
  const pressed = uiButton(label, options);
  pressed.setAttribute('aria-pressed', 'true');
  return row(
    uiButton(label, options),
    pressed,
    disabled(uiButton(label, options)),
    uiButton(label, { ...options, size: 'sm' }),
    uiButton(label, { ...options, size: 'lg' }),
  );
}

/** A bubble (the camp's pile to collect), its tail pointing `aim` from its foot. */
function demoBubble(count: string, aim: [number, number] = [0, 1]): HTMLElement {
  const bubble = uiBubble();
  setBubble(bubble, '🧺', count);
  aimPost(bubble.root, ...aim);
  return bubble.root;
}

/** A sheet's card (the camp's, for a building tapped), shown in place rather than docked. */
function demoSheetCard(): HTMLElement {
  const card = uiCard('', { place: 'plain', stars: false, title: '🪵 Chopping block' });
  card.text.textContent = 'Lv 12 · Logs → staves';
  card.buttons.append(uiButton('🧺 8', { variant: 'secondary' }), uiButton('Go in'));
  return card.root;
}

/** The camp's card with its next tier's cost: one it can pay, or one still short. */
function demoUpgradeCard(can: boolean): HTMLElement {
  const card = uiCard('', { place: 'plain', stars: false, title: '🪵 Chopping block' });
  card.text.textContent = 'Lv 12 · Logs → staves';
  const cost = uiCost();
  setCost(cost, {
    heading: 'Upgrade to tier 2',
    parts: [
      { text: '✓ Splitting 10', short: false },
      { text: can ? '✓ 30 logs' : '12/30 logs', short: !can },
      { text: can ? '✓ 6 fletched arrows' : '0/6 fletched arrows', short: !can },
    ],
    ...(!can && { note: 'Short of logs and fletched arrows' }),
  });
  const upgrade = uiButton('Upgrade', { variant: 'secondary' });
  upgrade.disabled = !can;
  card.root.insertBefore(cost.root, card.buttons);
  card.buttons.append(upgrade, uiButton('Go in'));
  return card.root;
}

/** A sign, its post pointing `aim` (across, down) from its foot: straight down by default. */
function demoSign(detail?: string, locked = false, aim: [number, number] = [0, 1]): HTMLElement {
  const sign = uiSign(locked ? 'ui-sign-locked' : '');
  setSign(sign, { icon: '🪚', name: 'Workbench', ...(detail !== undefined && { detail }) });
  aimSign(sign, ...aim);
  return sign.root;
}

function demoMeter(lit: number, options: { bar?: boolean; danger?: boolean } = {}): HTMLElement {
  const meter = uiStarMeter('kit-meter', { bar: options.bar ?? false });
  meter.icons.forEach((icon, index) => setMeterStar(icon, index < lit));
  if (meter.fill) meter.fill.style.width = '60%';
  meter.text.textContent =
    lit >= 3 ? 'Done!' : `${String(18 + lit * 6)} logs: ★${'★'.repeat(lit)} at 30`;
  if (options.danger) meter.root.dataset.tone = 'danger';
  return meter.root;
}

/** An end-of-round card, laid out as the stations' are (its stars, title, text, buttons). */
function demoCard(stars: number, title: string, text: string, second = 'Next log'): HTMLElement {
  const card = uiCard('kit-card', { place: 'plain' });
  fillCardStars(card.stars, stars);
  card.title.textContent = title;
  card.text.textContent = text;
  card.buttons.append(uiButton('Back to camp', { variant: 'secondary' }), uiButton(second));
  return card.root;
}

/** A lane of flashes on a stand-in scene, with a button to play each tone again. */
function demoFlashes(): HTMLElement {
  const scene = el('div', 'kit-flash-scene');
  const flashes = new Flashes('kit-flashes', { stack: true });
  const callouts = new Flashes('kit-callouts');
  scene.append(callouts.element, flashes.element);
  const tones: [string, FlashTone][] = [
    ['Perfect!', 'gold'],
    ['+4 red cap', 'good'],
    ['Cabin hit!', 'bad'],
    ['Glancing', 'muted'],
    ['Try again', 'plain'],
  ];
  const row = el('div', 'kit-row');
  for (const [text, tone] of tones) {
    row.append(
      uiButton(tone, {
        variant: 'secondary',
        size: 'sm',
        onTap: () => flashes.show(text, tone),
      }),
    );
  }
  row.append(
    uiButton('Callout', {
      variant: 'secondary',
      size: 'sm',
      onTap: () =>
        callouts.callout('Woodcutting level 10!', 'gold', { sub: 'Something new opens' }),
    }),
    uiButton('Shout', {
      variant: 'secondary',
      size: 'sm',
      onTap: () => flashes.show('Wall broken!', 'plain', { size: 'xl' }),
    }),
  );
  // One up to start with, mid-flight, so a screenshot catches it.
  flashes.show('+4 red cap', 'good');
  callouts.callout('Woodcutting level 10!', 'gold', { sub: 'Something new opens' });
  const box = el('div', 'kit-stack');
  box.append(scene, row);
  return box;
}

type Density = 'auto' | 'compact' | 'regular';

/**
 * Which density the whole game uses (`data-density` on the page's root; see tokens.css): the
 * screen's own (auto), or compact or regular forced, so compact can be judged on a big phone. It
 * lasts until the page reloads.
 */
function densityPicker(): HTMLElement {
  const root = document.documentElement;
  const now = el('p', 'kit-text');
  const buttons = new Map<Density, HTMLButtonElement>();
  const show = () => {
    const picked = (root.dataset.density as Density | undefined) ?? 'auto';
    for (const [density, button] of buttons) {
      button.setAttribute('aria-pressed', String(density === picked));
    }
    const small = window.matchMedia(compactQuery()).matches;
    const used = picked === 'auto' ? (small ? 'compact' : 'regular') : picked;
    now.textContent =
      `Now ${used}. Auto is compact under ${String(compact.below.height)} px tall or ` +
      `${String(compact.below.width)} px wide; this screen is ` +
      `${String(window.innerWidth)} × ${String(window.innerHeight)}.`;
  };
  const labels: [Density, string][] = [
    ['auto', 'Auto'],
    ['compact', 'Compact'],
    ['regular', 'Regular'],
  ];
  for (const [density, label] of labels) {
    buttons.set(
      density,
      uiButton(label, {
        variant: 'secondary',
        size: 'sm',
        onTap: () => {
          if (density === 'auto') delete root.dataset.density;
          else root.dataset.density = density;
          show();
        },
      }),
    );
  }
  show();
  const box = el('div', 'kit-stack');
  box.append(row(...buttons.values()), now);
  return box;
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
    const pill = uiPill('', { text: '6 staves ×½ ×2 = 3' });
    hud.top.append(uiPill('', { text: 'Top zone' }), demoMeter(2));
    hud.hint.append(uiHint('', 'Drag the log to turn the cuts'));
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
      section(
        'Density: the screen picks it, or force one (the whole game, until a reload)',
        densityPicker(),
      ),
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
      section(
        'Hints: plain, a lesson (bold), a warning, the one thing to do (breathes), big',
        uiHint('', 'Tap a fuel spot to drop in a log'),
        uiHint('ui-hint-strong', 'Swipe through the trunk to chop'),
        uiHint('ui-hint-warn', 'Careful: the cabin and rocks cost you the round'),
        uiHint('ui-hint-pulse', 'Drag back to draw the bow · let go to shoot'),
        uiHint('ui-hint-lg', 'Touch and slide to steer'),
      ),
      section(
        'Hints that fade: in full with a × (tap it, or the hint), tucked behind the ?, brought back',
        demoFold('full'),
        demoFold('tucked'),
        demoFold('open'),
      ),
      section(
        'Pills: status, quiet, big readout, streak, countdown, ready',
        row(
          uiPill('', { text: '🏹 Making 12' }),
          uiPill('', { size: 'sm', text: '24 staves · 30 🪶' }),
          uiPill('', { size: 'lg', text: '135°' }),
        ),
        row(
          uiPill('', { tone: 'hot', text: '🔥 ×3 streak' }),
          uiPill('', { tone: 'danger', text: '0:42' }),
          uiPill('', { tone: 'good', text: 'Woad · ripe' }),
        ),
      ),
      section(
        'Signs: just a name, with a second line, not built yet',
        row(demoSign(), demoSign('Lv 12 · Logs → staves'), demoSign('Lv 1 · Logs', true)),
      ),
      section(
        "Bubbles (the camp's piles to collect): over it, kept on screen pointing left and right",
        row(demoBubble('8'), demoBubble('22', [-40, 30]), demoBubble('140', [60, 20])),
      ),
      section(
        "A sheet's card (the camp's, for the building tapped; docked at the bottom on a screen)",
        row(demoSheetCard()),
      ),
      section(
        "Costs on a card (the camp's Upgrade): one it can pay, one still short",
        row(demoUpgradeCard(true), demoUpgradeCard(false)),
      ),
      section(
        'Signs kept on screen away from what they name: the post points at it (left, right)',
        row(demoSign(undefined, false, [-40, 30]), demoSign(undefined, false, [60, 20])),
      ),
      section(
        'Star meters: none, one, two, three lit; with a bar; after a cabin hit',
        row(demoMeter(0), demoMeter(1), demoMeter(2), demoMeter(3)),
        row(demoMeter(1, { bar: true }), demoMeter(2, { bar: true, danger: true })),
      ),
      section(
        'Tag buttons (on a thing in the scene), beside the small size; − / + glyphs, one off',
        row(
          uiButton('⏩ Skip', { variant: 'secondary', size: 'tag' }),
          uiButton('💧 +2', { variant: 'secondary', size: 'tag' }),
          uiButton('⏩ Skip', { variant: 'secondary', size: 'sm' }),
        ),
        row(
          disabled(
            uiButton('−', { variant: 'secondary', size: 'tag', glyph: true, ariaLabel: 'Fewer' }),
          ),
          uiButton('+', { variant: 'secondary', size: 'tag', glyph: true, ariaLabel: 'More' }),
          uiButton('−', { variant: 'icon', size: 'sm', glyph: true, ariaLabel: 'One off' }),
          disabled(
            uiButton('+', { variant: 'icon', size: 'sm', glyph: true, ariaLabel: 'One on' }),
          ),
        ),
      ),
      section(
        'Cards: three stars, one, none; an ask; rows',
        demoCard(3, '12 staves', 'Best split!\n★★★ bonus +4 staves'),
        demoCard(1, '5 staves', 'The best was 12 with the 5-way'),
        demoCard(0, 'No logs', 'The warchest has no logs to split. Fell some at the tree line.'),
        (() => {
          const ask = uiCard('kit-card', { place: 'plain', stars: false });
          ask.title.textContent = 'Leave this round?';
          ask.text.textContent = "You'll go back to the camp.";
          ask.buttons.append(uiButton('Keep playing'), uiButton('Leave', { variant: 'secondary' }));
          return ask.root;
        })(),
        (() => {
          const list = uiCard('kit-card', { place: 'plain', stars: false, title: 'Warchest' });
          list.text.replaceWith(
            cardRow('', '🪵 Log · 400'),
            cardRow('kit-row-here', '🪓 Stave · 24'),
            cardRow('', '🌱 Woad seed · 3'),
          );
          list.buttons.append(uiButton('Close', { variant: 'secondary' }));
          return list.root;
        })(),
      ),
      section('Flashes: one up now; tap a tone to play it', demoFlashes()),
      section('Station HUD zones', scene),
    );
    page.append(header, body);
    parent.append(page);
    close.focus({ preventScroll: true });
  });
}
