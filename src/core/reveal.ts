/**
 * What a round pays out when its best solution was shown ("Show me"): the base reward stands
 * (the staves, the fuel, whatever the round makes), but there's no XP and no star bonus. Shared by
 * every mini game with a "show the best" help, so the rule is written once.
 */
export function afterReveal<T extends { xp: number; bonus: number }>(revealed: boolean, pay: T): T {
  return revealed ? { ...pay, xp: 0, bonus: 0 } : pay;
}
