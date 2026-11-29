import { byId, type GameData } from '../../data';

/** What a station's camp sign says. */
export interface CampSignText {
  icon: string;
  name: string;
  /** Its level and what it makes: only zoomed in to `signs.detail` (none further out). */
  detail?: string;
}

/** Whether the camp's signs say more than the name at `zoom` (1 the farthest). */
export function signsNear(data: Pick<GameData, 'camp'>, zoom: number): boolean {
  return zoom <= data.camp.signs.detail;
}

/** A station's sign: its icon and name from data, and near, its skill's level and what it makes. */
export function campSignText(
  data: Pick<GameData, 'stations'>,
  stationId: string,
  level: number,
  near: boolean,
): CampSignText {
  const station = byId(data.stations, stationId);
  const text: CampSignText = { icon: station.icon, name: station.name };
  if (near) text.detail = `Lv ${String(level)} · ${station.makes}`;
  return text;
}
