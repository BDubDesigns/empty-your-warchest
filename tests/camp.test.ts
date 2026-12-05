import { describe, expect, it } from 'vitest';
import { warchestRows } from '../src/camp3d/logic/warchestRows';
import { Inventory } from '../src/core';
import { GameDataError, layoutCamp } from '../src/data';
import { checkMechanics } from '../src/stations';
import { data, dataWith } from './helpers';

describe('camp stations', () => {
  it('adds a station to the camp when it is added to the data, with its building', () => {
    const withSawmill = dataWith((raw) => {
      raw.stations.push({
        id: 'sawmill',
        name: 'Sawmill',
        skill: 'woodcutting',
        mechanic: 'woodcutting3d',
        icon: '🪚',
        makes: 'Logs → planks',
      });
      // And its building in the castle camp, on the empty plot.
      raw.camp.buildings.push({
        id: 'sawmill',
        name: 'Sawmill',
        station: 'sawmill',
        kind: 'open',
        size: [4, 4, 2],
      });
      const plot = raw.camp.plots.find((entry) => entry.id === 'front_right');
      if (plot) plot.building = 'sawmill';
      // An inside station has its tiers, from the building on its plot.
      raw.stationTiers.push({ station: 'sawmill', tiers: [{ building: 'sawmill', slots: 1 }] });
    });
    checkMechanics(withSawmill);
    expect(layoutCamp(withSawmill.camp).taps.map((tap) => tap.station)).toContain('sawmill');
  });

  it('fails loudly when a station uses a mechanic with no module', () => {
    const broken = dataWith((raw) => {
      if (raw.stations[0]) raw.stations[0].mechanic = 'fishing';
    });
    expect(() => {
      checkMechanics(broken);
    }).toThrow(GameDataError);
    expect(() => {
      checkMechanics(broken);
    }).toThrow('tree_line → "fishing"');
  });
});

describe('warchest view', () => {
  it('lists every item with its count', () => {
    const inventory = new Inventory(data, [
      { item: 'log', count: 12 },
      { item: 'spear', count: 5 },
    ]);
    expect(warchestRows(data, inventory)).toEqual([
      { item: 'log', name: 'Log', detail: '12' },
      { item: 'stave', name: 'Stave', detail: '0' },
      { item: 'spear', name: 'Spear', detail: '5' },
      { item: 'sense_potion', name: 'Sense potion', detail: '0' },
      { item: 'moss', name: 'Moss', detail: '0' },
      { item: 'red_cap', name: 'Red cap', detail: '0' },
      { item: 'ash', name: 'Ash', detail: '0' },
      { item: 'woad', name: 'Woad', detail: '0' },
      { item: 'sunflower_seed', name: 'Sunflower seed', detail: '0' },
      { item: 'woad_seed', name: 'Woad seed', detail: '0' },
      { item: 'mushroom_spores', name: 'Mushroom spores', detail: '0' },
      { item: 'feather', name: 'Feather', detail: '0' },
      { item: 'fletched_arrow', name: 'Fletched arrow', detail: '0' },
      { item: 'bare_arrow', name: 'Bare arrow', detail: '0' },
      { item: 'duster_arrow', name: 'Duster arrow', detail: '0' },
      { item: 'sunflower_petals', name: 'Sunflower petals', detail: '0' },
    ]);
  });
});
