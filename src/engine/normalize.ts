import { effectsFrom } from './effects.ts'
import { addLevels } from './talents.ts'
import type { Skill, SkillType, Unit } from './types.ts'

const ACTIVE = new Set(['Mystery', 'Standard', 'Chase'])

/** Soma de combo declarada no texto. Sem número, conta 1 acerto; com várias opções, usa a menor. */
export function comboFromText(desc: string): number {
  const withoutTriggers = desc.replace(/at least\s+\d+\s*combo/gi, '')
  const found = [...withoutTriggers.matchAll(/(\d+)\s*combo/gi)].map(m => Number(m[1]))
  return found.length ? Math.max(1, Math.min(...found)) : 1
}

export function usesFromText(desc: string): number {
  const n = desc.match(/triggered\s+(?:up to\s+)?(\d+)\s+times/i)
  if (n) return Number(n[1])
  return /\btwice\b/i.test(desc) ? 2 : 1
}

const state = (s: string) => (s === 'Small Float' ? 'Low Float' : s)

function toSkill(raw: any): Skill {
  const v = raw.variants[raw.activeVariant ?? 'base']
  const chases: string[] = v.chasesList ?? []
  const type: SkillType = ACTIVE.has(raw.type) ? raw.type : 'Passive'
  const causes = (v.causesList ?? []).map(state).filter((c: string) => c !== 'High Combo')
  const threshold = (s: string) => s.match(/^(\d+) Combo$/)
  return {
    id: String(raw.id),
    name: raw.name,
    type,
    desc: v.description ?? '',
    chases: chases.filter(c => !threshold(c)).map(state),
    comboTriggers: chases.flatMap(c => { const m = threshold(c); return m ? [Number(m[1])] : [] }),
    causes,
    hits: comboFromText(v.description ?? ''),
    maxUses: raw.type === 'Chase' ? usesFromText(v.description ?? '') : 1,
    chance: /\bchances?\b/i.test(v.description ?? ''),
    chakra: v.chakraCost,
    cooldown: v.cooldown,
    initialCooldown: v.initialCooldown,
    effects: effectsFrom(v.description ?? '', causes, type),
    passiveSlot: raw.type === 'Passive 1' ? 1 : raw.type === 'Passive 2' ? 2 : undefined,
    icon: raw.icon?.match(/\/skill-icons\/(\d+)\.png$/)?.[1],
  }
}

/** Habilidades que o ninja tem com aquela quantidade de estrelas. */
function skillsAtStars(raw: any, stars: number): any[] {
  const stages: any[] = raw.kitStages ?? []
  if (!stages.length) return raw.skills
  const exact = stages.find(s => s.starRanks.includes(stars))
  if (exact) return exact.skills
  const lower = stages.filter(s => Math.min(...s.starRanks) <= stars)
  return (lower.at(-1) ?? stages[0]).skills
}

export function toUnit(raw: any, stars = 5): Unit {
  // "upgradeOf" são versões aprimoradas; sem saber se você as liberou, usamos a normal.
  const skills = skillsAtStars(raw, stars).filter(s => !s.upgradeOf)
  const power = Math.max(raw.baseStats?.bodyAttack ?? 0, raw.baseStats?.ninjaAttack ?? 0) / 1000
  /** Dano que a própria habilidade causa por rodada: força do ninja, dividida pela recarga na esotérica. */
  const withDamage = (s: Skill): Skill => {
    const kind = s.type === 'Mystery' ? 'mystery' : s.type === 'Standard' ? 'standard' : null
    if (!kind || !power || !/\bdamage\b|\battacks?\b/i.test(s.desc.replace(/damage reduc|(base|their|its|his|her) attack/gi, '')) || /^(heals|recovers|generates|summons|all units in)/i.test(s.desc)) return s
    const amount = kind === 'mystery' ? power / Math.max(1, s.cooldown ?? 1) : power
    return { ...s, effects: [...s.effects, { kind, amount, conditional: false, text: s.desc }] }
  }
  const unit: Unit = {
    slug: raw.slug,
    name: raw.name,
    character: raw.name.replace(/\s*\[.*\]\s*$/, ''),
    element: raw.element,
    isMain: !!raw.isMainCharacter,
    skills: skills.filter(s => ACTIVE.has(s.type)).map(toSkill).map(withDamage),
    tags: raw.tags ?? [],
    power,
    toughness: ((raw.baseStats?.life ?? 0) * ((raw.baseStats?.bodyDefense ?? 0) + (raw.baseStats?.ninjaDefense ?? 0))) / 1e6,
    passives: skills.filter(s => !ACTIVE.has(s.type)).map(toSkill),
  }
  return unit.isMain ? addLevels(unit) : unit
}
