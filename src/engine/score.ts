import type { Metric, Step, Unit, Weights } from './types.ts'

export const CONTROLS = new Set([
  'Interruption', 'Immobile', 'Sleep', 'Paralysis', 'Level 2 - Paralysis', 'Chaos', 'Extreme Chaos', 'Blind',
  'Level 2 - Blindness', 'Acupuncture', 'Level 2 - Acupuncture', 'Fear',
])

/**
 * Fração das escalações dos melhores jogadores em que o ninja está naquela posição (0 a 1).
 * Com poucos exemplos, aproxima-se de 0,25, que é não ter preferência.
 */
export function positionFit(u: Unit, index: number): number {
  const n = u.usage?.positions ?? [0, 0, 0, 0]
  return (n[index] + 1) / (n[0] + n[1] + n[2] + n[3] + 4)
}
/** Uso entre os melhores, em escala logarítmica: 0 = ninguém usa, 1 = cerca de 3 mil escalações ou mais. */
export const popularity = (u: Unit) => Math.min(1, Math.log10(1 + (u.usage?.total ?? 0)) / 3.5)

/** Medidas que saem da corrente. A invocação não soma força: a fonte não informa o ataque dela. */
export function chainAmounts(steps: Step[], units: Unit[]): Partial<Record<Metric, number>> {
  const controls = new Set<string>(), who = new Set<string>()
  let chance = 0, power = 0
  for (const s of steps) {
    who.add(s.unit)
    if (s.skill.chance) chance++
    for (const c of s.skill.causes) if (CONTROLS.has(c)) controls.add(c)
    if (!s.summon) for (const u of units) if (u.slug === s.unit) power += u.power
  }
  let position = 0, popular = 0
  units.forEach((u, i) => { position += positionFit(u, i); if (!u.isMain) popular += popularity(u) })
  return { position, popular, chase: steps.length - 1, hit: steps[steps.length - 1].comboAfter, participant: who.size, control: controls.size, chance, power }
}

export function total(amounts: Partial<Record<Metric, number>>, w: Weights): number {
  let sum = 0
  for (const k in amounts) sum += amounts[k as Metric]! * w[k as Metric]
  return sum
}
