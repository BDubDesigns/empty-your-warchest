import {
  localStorageStore,
  type Choice,
  type EventLogger,
  type Game,
  type LiveTuning,
  type LogEvent,
  type SaveStore,
  type WorkClock,
} from '../core';
import { skillUnlocks } from '../data';
import type { ClearingPicker } from '../stations/woodcutting';
import { debugButtonChoice } from './button';
import { watchCornerTaps } from './cornerTaps';
import { canShareFile, downloadFile, shareFile } from './exportFile';
import { sendLogs } from './sendLogs';
import { touchSlider } from './slider';

export interface DebugDeps {
  game: Game;
  logger: EventLogger;
  saves: SaveStore;
  /** Feel numbers the menu can change live with sliders. */
  tuning: readonly LiveTuning<Record<string, number>>[];
  /** Picks kept on this phone (e.g. the tree style), shown as buttons. */
  choices: readonly Choice[];
  /** Woodcutting's clearing picker, to replay a seed or the tutorial. */
  clearings: ClearingPicker;
  /** The workers' time: skipping ahead counts as time away. */
  work: WorkClock;
  buildLabel: string;
  /** Opens the graphics stress test (its own screen). */
  stressTest?: () => void;
  /** Opens Debug → Castle preview (the siege's castle on its own, to orbit and judge). */
  castlePreview?: () => void;
  /** Opens Debug → Character preview (the siege’s guards and captain, playing their clips). */
  characterPreview?: () => void;
  /** Debug → Preview level-up reveal: the cards for a skill's levels `from` to `to`. */
  levelRevealPreview?: (skill: string, from: number, to: number) => void;
}

const MINUTE = 60_000;
const TIME_SKIPS = [
  { label: '+10 min', ms: 10 * MINUTE },
  { label: '+30 min', ms: 30 * MINUTE },
  { label: '+2 h', ms: 120 * MINUTE },
];

type Props<K extends keyof HTMLElementTagNameMap> = Partial<HTMLElementTagNameMap[K]> & {
  dataset?: Record<string, string>;
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props<K> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  const { dataset, ...rest } = props;
  Object.assign(element, rest);
  if (dataset) Object.assign(element.dataset, dataset);
  element.append(...children);
  return element;
}

function section(title: string, ...children: (Node | string)[]): HTMLElement {
  return el('section', { className: 'debug-section' }, [
    el('h2', { textContent: title }),
    ...children,
  ]);
}

/**
 * `text` is the same JSON saved as .txt: Chrome on Android refuses to share .json files
 * (they're not on its Web Share allow list), but plain text is allowed.
 */
type LogFileType = 'json' | 'text';

function logFile(events: LogEvent[], buildLabel: string, type: LogFileType): File {
  const exportedAt = new Date();
  const stamp = exportedAt.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const body = JSON.stringify(
    { exportedAt: exportedAt.toISOString(), build: buildLabel, events },
    null,
    2,
  );
  return type === 'json'
    ? new File([body], `warchest-log-${stamp}.json`, { type: 'application/json' })
    : new File([body], `warchest-log-${stamp}.json.txt`, { type: 'text/plain' });
}

/**
 * Debug menu: export logs, add items, set skill levels, pick options, fake time passing, reset
 * the save.
 * Built from the data, so new items and skills show up here without code changes.
 */
export function mountDebugMenu(root: HTMLElement, deps: DebugDeps): void {
  const { game, logger, saves } = deps;
  const data = game.data;

  const status = el('p', { className: 'debug-status', role: 'status' });
  const say = (message: string): void => {
    status.textContent = message;
  };

  // Logs. Stored events are read when the menu opens, and new ones are added as
  // they're logged, so the file can be built and shared straight from the tap
  // (phones only allow sharing right after a user gesture).
  let events: LogEvent[] = [];
  let loaded = false;
  let loggedWhileLoading: LogEvent[] = [];
  const logCount = el('p', { textContent: 'Loading…' });
  const showLogCount = (): void => {
    const sessions = new Set(events.map((event) => event.session)).size;
    logCount.textContent = `${events.length} events from ${sessions} session${sessions === 1 ? '' : 's'}`;
  };
  logger.onLog((event) => {
    if (!loaded) {
      loggedWhileLoading.push(event);
      return;
    }
    events.push(event);
    showLogCount();
  });
  const exportFile = (type: LogFileType): File => {
    logger.log('debug.exportLogs', { events: events.length + 1, as: type });
    return logFile(events, deps.buildLabel, type);
  };
  const shareButton = el('button', { type: 'button', textContent: 'Share logs…', disabled: true });
  shareButton.addEventListener('click', () => {
    const file = exportFile('text');
    if (!canShareFile(file)) {
      say(`Sharing isn't available here; downloaded ${file.name} instead`);
      downloadFile(file);
      return;
    }
    shareFile(file).then(
      (result) => {
        say(result === 'shared' ? `Shared ${file.name}` : 'Share cancelled');
      },
      (error: unknown) => {
        say(`Share failed (${String(error)}); downloading instead`);
        downloadFile(file);
      },
    );
  });
  const downloadButton = el('button', {
    type: 'button',
    textContent: 'Download logs',
    disabled: true,
  });
  downloadButton.addEventListener('click', () => {
    const file = exportFile('json');
    downloadFile(file);
    say(`Downloaded ${file.name}`);
  });
  // Straight to us: no file to save and pass on.
  const sendButton = el('button', { type: 'button', textContent: 'Send logs', disabled: true });
  let sending = false;
  sendButton.addEventListener('click', () => {
    if (sending) return;
    sending = sendButton.disabled = true;
    say('Sending logs…');
    void sendLogs(events, deps.buildLabel).then((result) => {
      sending = false;
      sendButton.disabled = !loaded;
      logger.log('debug.sendLogs', { ...result, events: events.length });
      say(
        result.ok
          ? `Sent ✓ code ${result.code}`
          : `Couldn't send: ${result.error}. Share logs… still works`,
      );
    });
  });
  const refreshLogs = (): void => {
    loaded = false;
    loggedWhileLoading = [];
    logCount.textContent = 'Loading…';
    shareButton.disabled = downloadButton.disabled = sendButton.disabled = true;
    logger.readAll().then(
      (all) => {
        // An event logged during the read may or may not be in `all`; add the ones that aren't.
        const stored = new Set(all.map((event) => `${event.session}:${event.seq}`));
        events = [
          ...all,
          ...loggedWhileLoading.filter((event) => !stored.has(`${event.session}:${event.seq}`)),
        ];
        loaded = true;
        showLogCount();
        shareButton.disabled = downloadButton.disabled = false;
        sendButton.disabled = sending;
      },
      (error: unknown) => {
        logCount.textContent = `Couldn't read logs: ${String(error)}`;
      },
    );
  };

  // Warchest
  const itemSelect = el(
    'select',
    { ariaLabel: 'Item' },
    data.items.map((item) => el('option', { value: item.id, textContent: item.name })),
  );
  const countInput = el('input', {
    type: 'number',
    min: '1',
    value: '10',
    ariaLabel: 'Count',
    inputMode: 'numeric',
  });
  const addButton = el('button', { type: 'button', textContent: 'Add' });
  addButton.addEventListener('click', () => {
    const count = Number(countInput.value);
    try {
      game.addItems(itemSelect.value, count);
      logger.log('debug.addItems', { item: itemSelect.value, count });
      say(`Added ${count} ${itemSelect.selectedOptions[0]?.textContent ?? itemSelect.value}`);
    } catch (error) {
      say(String(error));
    }
  });
  const warchestList = el('ul', { className: 'debug-list' });

  // Skills
  const skillRows = data.skills.map((skill) => {
    const levelText = el('span', { className: 'debug-skill-level' });
    const input = el('input', {
      type: 'number',
      min: '1',
      max: String(game.xpCurve.maxLevel),
      ariaLabel: `${skill.name} level`,
      inputMode: 'numeric',
    });
    const set = el('button', { type: 'button', textContent: 'Set' });
    set.addEventListener('click', () => {
      const level = Number(input.value);
      try {
        game.setLevel(skill.id, level);
        logger.log('debug.setLevel', { skill: skill.id, level });
        say(`${skill.name} set to level ${level}`);
      } catch (error) {
        say(String(error));
      }
    });
    const row = el('div', { className: 'debug-row', dataset: { skill: skill.id } }, [
      el('span', { className: 'debug-skill-name', textContent: skill.name }),
      levelText,
      input,
      set,
    ]);
    return {
      row,
      update: () => {
        levelText.textContent = `Lv ${game.level(skill.id)} · ${game.xp(skill.id).toLocaleString()} XP`;
        input.value = String(game.level(skill.id));
      },
    };
  });

  // Station tiers (C2a): set one outright, for testing; nothing is paid.
  const tierRows = data.stationTiers.map((entry) => {
    const name = data.stations.find((station) => station.id === entry.station)?.name;
    const tierText = el('span', { className: 'debug-skill-level' });
    const select = el(
      'select',
      { ariaLabel: `${name ?? entry.station} tier` },
      entry.tiers.map((_, index) =>
        el('option', { value: String(index + 1), textContent: `Tier ${String(index + 1)}` }),
      ),
    );
    const set = el('button', { type: 'button', textContent: 'Set' });
    set.addEventListener('click', () => {
      const tier = Number(select.value);
      game.setTier(entry.station, tier);
      logger.log('debug.setTier', { station: entry.station, tier });
      say(`${name ?? entry.station} set to tier ${String(tier)}`);
    });
    const row = el('div', { className: 'debug-row', dataset: { tierStation: entry.station } }, [
      el('span', { className: 'debug-skill-name', textContent: name ?? entry.station }),
      tierText,
      select,
      set,
    ]);
    return {
      row,
      update: () => {
        const tier = game.tier(entry.station);
        tierText.textContent = `Tier ${String(tier)} · ${String(game.slots(entry.station))} slots`;
        select.value = String(tier);
      },
    };
  });

  // Time
  const lastSeen = el('p');
  const skipButtons = TIME_SKIPS.map((skip) => {
    const button = el('button', { type: 'button', textContent: skip.label });
    button.addEventListener('click', () => {
      logger.log('debug.skipTime', { ms: skip.ms });
      deps.work.skip(skip.ms);
      say(`Skipped ahead ${skip.label.slice(1)}: collect what the workers made at the camp`);
    });
    return button;
  });

  // Save
  let confirmReset = false;
  const resetButton = el('button', {
    type: 'button',
    className: 'debug-danger',
    textContent: 'Reset save',
  });
  resetButton.addEventListener('click', () => {
    if (!confirmReset) {
      confirmReset = true;
      resetButton.textContent = 'Tap again to wipe the save';
      return;
    }
    confirmReset = false;
    resetButton.textContent = 'Reset save';
    game.replaceState(saves.reset());
    logger.log('debug.resetSave');
    say('Save wiped. Logs are kept.');
  });

  // Options
  const choiceRows = deps.choices.map((choice) => {
    const buttons = choice.options.map((option) => {
      const button = el('button', { type: 'button', textContent: option.label });
      button.addEventListener('click', () => {
        choice.set(option.value);
        logger.log('debug.choice', { choice: choice.label, value: option.value });
      });
      return { button, value: option.value };
    });
    const detail = el('p', { className: 'debug-note' });
    const show = (): void => {
      for (const { button, value } of buttons) {
        button.setAttribute('aria-pressed', String(value === choice.value));
      }
      detail.textContent = choice.detail ?? '';
      detail.hidden = choice.detail === undefined;
    };
    choice.onChange(show);
    show();
    return el('div', { className: 'debug-choice' }, [
      el('p', { className: 'debug-choice-label', textContent: choice.label }),
      el(
        'div',
        { className: 'debug-row' },
        buttons.map(({ button }) => button),
      ),
      detail,
    ]);
  });

  // Woodcutting clearing: replay a layout by its seed, or a tutorial.
  const clearingNow = el('p');
  const showClearing = (): void => {
    const current = deps.clearings.current;
    const request = deps.clearings.request;
    const now = current
      ? `Now: ${current.tutorial?.name ?? `clearing #${String(current.seed)}`} · par ${String(current.par)}`
      : 'No round played yet';
    const next =
      request === undefined
        ? ''
        : ` · next round: ${request.kind === 'tutorial' ? request.tutorial : `#${String(request.seed)}`}`;
    clearingNow.textContent = now + next;
  };
  deps.clearings.onChange(showClearing);
  showClearing();
  const seedInput = el('input', {
    type: 'number',
    inputMode: 'numeric',
    placeholder: 'Seed',
    ariaLabel: 'Clearing seed',
  });
  const playSeed = el('button', { type: 'button', textContent: 'Play this seed next' });
  playSeed.addEventListener('click', () => {
    const seed = Number(seedInput.value);
    if (seedInput.value === '' || !Number.isInteger(seed) || seed < 0) {
      say('Type a clearing number (the # on the round summary)');
      return;
    }
    deps.clearings.requestNext({ kind: 'seed', seed: seed >>> 0 });
    logger.log('debug.clearing', { seed });
    say(`Next woodcutting round plays clearing #${String(seed >>> 0)}`);
  });
  // One button per tutorial, by its name: "Play tutorial: chains", and so on, in data order.
  const playTutorials = deps.game.data.woodcutting.tutorials.map((tutorial) => {
    const button = el('button', {
      type: 'button',
      textContent: `Play ${tutorial.name.charAt(0).toLowerCase()}${tutorial.name.slice(1)}`,
    });
    button.addEventListener('click', () => {
      deps.clearings.requestNext({ kind: 'tutorial', tutorial: tutorial.id });
      logger.log('debug.clearing', { tutorial: tutorial.id });
      say(`Next woodcutting round plays ${tutorial.name}`);
    });
    return button;
  });

  // Live tuning
  const tuningSections = deps.tuning.map((tuning) => {
    const sliders = tuning.tunables.map((tunable) => {
      const value = el('span', { className: 'debug-tune-value' });
      const input = el('input', {
        type: 'range',
        min: String(tunable.min),
        max: String(tunable.max),
        step: String(tunable.step),
        ariaLabel: tunable.label,
      });
      const show = (): void => {
        const current = tuning.values[tunable.key] ?? 0;
        input.value = String(current);
        value.textContent = `${current}${tuning.isOverridden(tunable.key) ? ' •' : ''}`;
      };
      input.addEventListener('input', () => {
        tuning.set(tunable.key, Number(input.value));
      });
      input.addEventListener('change', () => {
        logger.log('debug.tune', {
          group: tuning.name,
          key: tunable.key,
          value: Number(input.value),
        });
      });
      const row = el('label', { className: 'debug-tune' }, [
        el('span', { className: 'debug-tune-label' }, [tunable.label, value]),
        touchSlider(input, data.tuning.debugSliders),
      ]);
      return { row, show, more: tunable.more === true };
    });
    const showAll = (): void => {
      for (const slider of sliders) slider.show();
    };
    tuning.onChange(showAll);
    showAll();

    const copy = el('button', { type: 'button', textContent: 'Copy as data' });
    copy.addEventListener('click', () => {
      const json = JSON.stringify(tuning.values, null, 2);
      logger.log('debug.tuneCopy', { group: tuning.name });
      navigator.clipboard.writeText(json).then(
        () => {
          say(`Copied ${tuning.name} feel values; paste them into src/data`);
        },
        () => {
          say(`Couldn't copy. Values: ${JSON.stringify(tuning.values)}`);
        },
      );
    });
    const reset = el('button', { type: 'button', textContent: 'Reset to data' });
    reset.addEventListener('click', () => {
      tuning.reset();
      logger.log('debug.tuneReset', { group: tuning.name });
      say(`${tuning.name} feel reset to the values in data`);
    });
    return section(
      `Live tuning: ${tuning.name}`,
      el('p', {
        className: 'debug-note',
        textContent:
          'Changes apply instantly and stay on this phone until reset. • = changed from data.',
      }),
      ...sliders.filter((slider) => !slider.more).map((slider) => slider.row),
      // The juice and timing sliders, folded away so the ones that change how it plays stand out.
      ...(sliders.some((slider) => slider.more)
        ? [
            el('details', { className: 'debug-more' }, [
              el('summary', {
                textContent: `More: juice and timing (${String(
                  sliders.filter((slider) => slider.more).length,
                )})`,
              }),
              ...sliders.filter((slider) => slider.more).map((slider) => slider.row),
            ]),
          ]
        : []),
      el('div', { className: 'debug-row' }, [copy, reset]),
    );
  });

  const update = (): void => {
    warchestList.replaceChildren(
      ...(game.inventory.stacks().length === 0
        ? [el('li', { textContent: 'Empty' })]
        : game.inventory.stacks().map((stack) => {
            const item = data.items.find((candidate) => candidate.id === stack.item);
            return el('li', { textContent: `${item?.name ?? stack.item} × ${stack.count}` });
          })),
    );
    for (const skill of skillRows) skill.update();
    for (const tier of tierRows) tier.update();
    const owed = Math.round(deps.work.owed * 10) / 10;
    lastSeen.textContent = `Workers owed ${String(owed)} min, banked at the camp (${String(
      game.workers,
    )} workers, ${String(game.freeWorkers)} free)`;
  };

  const closeButton = el('button', {
    type: 'button',
    className: 'debug-close',
    textContent: 'Close',
  });
  const stressTest = deps.stressTest;
  const stressTestButton = stressTest
    ? el('button', { type: 'button', textContent: 'Stress test' })
    : undefined;
  stressTestButton?.addEventListener('click', () => {
    logger.log('debug.stressTest');
    closeButton.click();
    stressTest?.();
  });
  // Debug → UI kit: every kit component in every state, its code loaded only now.
  const kitButton = el('button', { type: 'button', textContent: 'UI kit' });
  kitButton.addEventListener('click', () => {
    logger.log('debug.uiKit');
    closeButton.click();
    void import('../app/ui/kitPage').then(({ openKitPage }) => openKitPage(root));
  });
  const castlePreview = deps.castlePreview;
  const castleButton = castlePreview
    ? el('button', { type: 'button', textContent: 'Castle preview' })
    : undefined;
  castleButton?.addEventListener('click', () => {
    logger.log('debug.castlePreview');
    closeButton.click();
    castlePreview?.();
  });
  const characterPreview = deps.characterPreview;
  const characterButton = characterPreview
    ? el('button', { type: 'button', textContent: 'Character preview' })
    : undefined;
  characterButton?.addEventListener('click', () => {
    logger.log('debug.characterPreview');
    closeButton.click();
    characterPreview?.();
  });
  // Level-up reveal: see a skill's reveal cards without grinding to them. From and To pick a
  // level each (the levels with unlocks); a To past From shows a card for each, as a big round would.
  const revealPreview = deps.levelRevealPreview;
  const revealSkills = data.skills.filter((skill) => skillUnlocks(data, skill.id).size > 0);
  const revealSkill = el(
    'select',
    { ariaLabel: 'Reveal skill' },
    revealSkills.map((skill) => el('option', { value: skill.id, textContent: skill.name })),
  );
  const revealFrom = el('select', { ariaLabel: 'Reveal from level' });
  const revealTo = el('select', { ariaLabel: 'Reveal to level' });
  const showRevealLevels = (): void => {
    const levels = [...skillUnlocks(data, revealSkill.value).keys()];
    const options = () =>
      levels.map((level) => el('option', { value: String(level), textContent: `Lv ${level}` }));
    revealFrom.replaceChildren(...options());
    revealTo.replaceChildren(...options());
  };
  revealSkill.addEventListener('change', showRevealLevels);
  revealFrom.addEventListener('change', () => {
    if (Number(revealTo.value) < Number(revealFrom.value)) revealTo.value = revealFrom.value;
  });
  showRevealLevels();
  const revealButton = el('button', { type: 'button', textContent: 'Preview level-up reveal' });
  revealButton.addEventListener('click', () => {
    const from = Number(revealFrom.value);
    const to = Math.max(Number(revealTo.value), from);
    logger.log('debug.levelReveal', { skill: revealSkill.value, from, to });
    closeButton.click();
    revealPreview?.(revealSkill.value, from, to);
  });

  const panel = el(
    'div',
    { className: 'debug-panel', hidden: true, role: 'dialog', ariaLabel: 'Debug menu' },
    [
      el('header', { className: 'debug-header' }, [
        el('div', {}, [
          el('h1', { textContent: 'Debug' }),
          el('p', { textContent: deps.buildLabel }),
        ]),
        closeButton,
      ]),
      status,
      section(
        'Playtest logs',
        logCount,
        el('div', { className: 'debug-row' }, [sendButton, shareButton, downloadButton]),
      ),
      section(
        'Warchest',
        el('div', { className: 'debug-row' }, [itemSelect, countInput, addButton]),
        warchestList,
      ),
      section('Skills', ...skillRows.map((skill) => skill.row)),
      section(
        'Station tiers',
        el('p', {
          className: 'debug-note',
          textContent: 'Sets a station straight to a tier, paying nothing; the camp builds it.',
        }),
        ...tierRows.map((tier) => tier.row),
      ),
      ...(revealPreview && revealSkills.length > 0
        ? [
            section(
              'Level-up reveal',
              el('p', {
                className: 'debug-note',
                textContent:
                  'The card a round shows for a level with unlocks. The save is not touched.',
              }),
              el('div', { className: 'debug-row' }, [revealSkill, revealFrom, revealTo]),
              revealButton,
            ),
          ]
        : []),
      ...(choiceRows.length > 0 ? [section('Options', ...choiceRows)] : []),
      section(
        'Woodcutting clearing',
        clearingNow,
        el('div', { className: 'debug-row' }, [seedInput, playSeed]),
        el('div', { className: 'debug-row' }, playTutorials),
      ),
      ...tuningSections,
      section('Time', lastSeen, el('div', { className: 'debug-row' }, skipButtons)),
      ...(stressTestButton
        ? [
            section(
              'Stress test',
              el('p', {
                className: 'debug-note',
                textContent:
                  'Flies through the same siege scene built from each art pack and measures the frame rate.',
              }),
              stressTestButton,
            ),
          ]
        : []),
      section(
        'UI kit',
        el('p', {
          className: 'debug-note',
          textContent:
            'Every button, chip, tray and HUD zone the screens are built from, in every state.',
        }),
        kitButton,
      ),
      ...(castleButton
        ? [
            section(
              'Castle',
              el('p', {
                className: 'debug-note',
                textContent:
                  'The castle the siege moves onto next, on its own: drag to look round it, or jump to the siege’s vantage points.',
              }),
              castleButton,
            ),
          ]
        : []),
      ...(characterButton
        ? [
            section(
              'Characters',
              el('p', {
                className: 'debug-note',
                textContent:
                  'The siege’s guards (each of their looks) and captain, side by side: play their clips, or a crowd of guards to see what it costs.',
              }),
              characterButton,
            ),
          ]
        : []),
      section('Save', resetButton),
    ],
  );
  const toggle = el('button', {
    type: 'button',
    className: 'debug-toggle',
    textContent: 'Debug',
    ariaLabel: 'Open debug menu',
  });

  // The button is hidden until five quick taps in the bottom-left corner (and again to hide it),
  // kept on this phone. While it's hidden the HUD gives its room back (body[data-debug-button]).
  const button = debugButtonChoice(localStorageStore());
  const gesture = data.tuning.debugGesture;
  const showButton = (shown: boolean, via: 'gesture' | 'url'): void => {
    if (shown === (button.value === 'shown')) return;
    button.set(shown ? 'shown' : 'hidden');
    logger.log('debug.button', { shown, via });
  };
  const applyButton = (): void => {
    toggle.hidden = button.value !== 'shown' || !panel.hidden;
    document.body.dataset.debugButton = button.value;
  };
  button.onChange(applyButton);
  if (new URLSearchParams(window.location.search).has(gesture.urlParam)) showButton(true, 'url');
  watchCornerTaps(root, gesture, () => {
    // Not while the menu is open: a quick run of taps on its buttons mustn't hide the way back in.
    if (panel.hidden) showButton(button.value !== 'shown', 'gesture');
  });

  let unsubscribe: (() => void) | undefined;
  toggle.addEventListener('click', () => {
    panel.hidden = false;
    applyButton();
    say('');
    update();
    refreshLogs();
    unsubscribe = game.onChange(update);
  });
  closeButton.addEventListener('click', () => {
    panel.hidden = true;
    applyButton();
    confirmReset = false;
    resetButton.textContent = 'Reset save';
    unsubscribe?.();
  });
  applyButton();

  root.append(toggle, panel);
}
