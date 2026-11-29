import { describe, expect, it } from 'vitest';
import type { Screen } from '../src/app/screen';
import { ScreenSwitcher } from '../src/app/screenSwitcher';

function fakeScreen(name: string, log: string[]): Screen {
  return {
    mount: () => {
      log.push(`${name}:mount`);
      return Promise.resolve();
    },
    enter: () => log.push(`${name}:enter`),
    leave: () => log.push(`${name}:leave`),
  };
}

describe('ScreenSwitcher', () => {
  it('mounts each screen once and swaps between them', async () => {
    const log: string[] = [];
    const changes: string[] = [];
    const switcher = new ScreenSwitcher(
      { a: fakeScreen('a', log), b: fakeScreen('b', log) },
      { onChange: (id) => changes.push(id) },
    );

    await switcher.show('a');
    await switcher.show('b');
    await switcher.show('a');
    await switcher.show('a');

    expect(log).toEqual([
      'a:mount',
      'a:enter',
      'b:mount',
      'b:enter',
      'a:leave',
      'a:enter',
      'b:leave',
    ]);
    expect(changes).toEqual(['a', 'b', 'a']);
    expect(switcher.current).toBe('a');
  });

  it('tells which screens have been mounted', async () => {
    const switcher = new ScreenSwitcher({ a: fakeScreen('a', []), b: fakeScreen('b', []) });

    await switcher.show('a');

    expect(switcher.isMounted('a')).toBe(true);
    expect(switcher.isMounted('b')).toBe(false);
  });

  it('keeps going after a screen fails to mount', async () => {
    const log: string[] = [];
    const broken: Screen = {
      ...fakeScreen('b', log),
      mount: () => Promise.reject(new Error('no WebGL')),
    };
    const switcher = new ScreenSwitcher({ a: fakeScreen('a', log), b: broken });

    await switcher.show('a');
    await expect(switcher.show('b')).rejects.toThrow('no WebGL');
    expect(switcher.current).toBe('a');
    expect(switcher.isMounted('b')).toBe(false);
  });

  // #64: back from a station, the 3D camp, its WebGL context given back while hidden, showed white
  // until it had drawn again. The station stays up until then; the two change places together.
  it('keeps the old screen up until the new one has drawn', async () => {
    const log: string[] = [];
    let drawn: (() => void) | undefined;
    const waking: Screen = {
      ...fakeScreen('b', log),
      wake: (timeoutMs) => {
        log.push(`b:wake ${String(timeoutMs)}`);
        return new Promise((resolve) => {
          drawn = () => {
            log.push('b:drawn');
            resolve({ canvases: 1, ms: 400, timedOut: false });
          };
        });
      },
    };
    const wakes: string[] = [];
    const switcher = new ScreenSwitcher(
      { a: fakeScreen('a', log), b: waking },
      { wakeTimeoutMs: 3000, onWake: (id, wake) => wakes.push(`${id} ${String(wake.ms)}`) },
    );
    await switcher.show('a');
    const showing = switcher.show('b');
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(['a:mount', 'a:enter', 'b:mount', 'b:enter', 'b:wake 3000']);
    expect(switcher.current).toBe('a');
    drawn?.();
    await showing;
    expect(log.slice(-2)).toEqual(['b:drawn', 'a:leave']);
    expect(switcher.current).toBe('b');
    expect(wakes).toEqual(['b 400']);
  });
});
