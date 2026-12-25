import type { Skill, Step, Unit } from './types.ts'

interface Chaser { unit: Unit; skill: Skill; order: number; used: number; summon?: string }

/** Limiares que, segundo o guia, esperam as outras perseguições terminarem. */
const LATE = new Set([10, 20, 30])

/**
 * Corrente de um turno. `units` já vem em ordem de prioridade no campo
 * (coluna direita de cima para baixo, depois a do meio, depois a esquerda).
 *
 * Regras (guia do Naruto Online Nexus):
 * 1. só o estado deixado pelo passo anterior aciona a próxima perseguição;
 * 2. perseguição por estado vem antes de perseguição por combo;
 * 3. combos de 10, 20 e 30 ficam por último;
 * 4. empate: posição no campo;
 * 5. no mesmo ninja, a perseguição própria vem antes da invocação;
 * 6. cada perseguição tem um limite de usos por rodada.
 */
export function runChain(units: Unit[], starter: { unit: Unit; skill: Skill }): Step[] {
  const chasers: Chaser[] = []
  units.forEach((unit, order) => {
    for (const skill of unit.skills) if (skill.type === 'Chase') chasers.push({ unit, skill, order, used: 0 })
    if (unit.summon) chasers.push({ unit, skill: unit.summon.skill, order: order + 0.5, used: 0, summon: unit.summon.slug })
  })

  let combo = starter.skill.hits
  let causes = starter.skill.causes
  const steps: Step[] = [{ unit: starter.unit.slug, skill: starter.skill, trigger: null, comboAfter: combo }]

  for (;;) {
    let best: Chaser | null = null
    let bestRank = Infinity
    let trigger = ''
    for (const c of chasers) {
      if (c.used >= c.skill.maxUses) continue
      const state = c.skill.chases.find(s => causes.includes(s))
      const threshold = state ? undefined : c.skill.comboTriggers.find(n => combo >= n)
      if (!state && threshold === undefined) continue
      const rank = (state ? 0 : LATE.has(threshold!) ? 200 : 100) + c.order
      if (rank < bestRank) { best = c; bestRank = rank; trigger = state ?? `${threshold} Combo` }
    }
    if (!best) return steps
    best.used++
    combo += best.skill.hits
    causes = best.skill.causes
    steps.push({ unit: best.unit.slug, summon: best.summon, skill: best.skill, trigger, comboAfter: combo })
  }
}
