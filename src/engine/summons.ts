import type { Summon } from './types.ts'
import { comboFromText, usesFromText } from './normalize.ts'

const STATES: [RegExp, string][] = [
  [/knock(ed)?\s*down/i, 'Knockdown'], [/low float/i, 'Low Float'], [/high float/i, 'High Float'], [/repulse/i, 'Repulse'],
  [/immobile/i, 'Immobile'], [/sleep/i, 'Sleep'], [/torture/i, 'Torture'], [/dream/i, 'Dream'],
  [/ignition/i, 'Ignition'], [/poison/i, 'Poison'], [/blind/i, 'Blind'], [/weakness/i, 'Weakness'], [/laceration/i, 'Laceration'], [/\btag\b/i, 'Tag'],
]
const statesIn = (s: string) => STATES.filter(([re]) => re.test(s)).map(([, name]) => name)

/** A fonte só traz o texto: o que vem antes de "causes" é gatilho; o que vem depois, efeito. */
export function toSummon(raw: any): Summon {
  const desc: string = raw.description
  // Frases seguintes trazem condições ("If ... is in your lineup") e não entram.
  const first = desc.split(/\.(?:\s|$)/)[0]
  const cut = first.search(/\bcaus(e|es|ing)\b/i)
  const isChase = /^(chas|triggered with)/i.test(first) && cut > 0
  const before = isChase ? first.slice(0, cut) : ''
  const threshold = before.match(/(\d+)\s*(?:or higher\s*)?combo/i)
  return {
    slug: raw.slug,
    name: raw.name,
    skill: {
      id: String(raw.id), name: raw.skillName, type: 'Chase', desc,
      chases: statesIn(before),
      comboTriggers: threshold ? [Number(threshold[1])] : [],
      causes: isChase ? statesIn(first.slice(cut)) : [],
      hits: comboFromText(desc), maxUses: usesFromText(desc), chance: /\bchances?\b/i.test(desc), effects: [],
    },
  }
}
/** Só ajuda na corrente quem tem algum gatilho que o motor entende. */
export const canChase = (s: Summon) => s.skill.chases.length + s.skill.comboTriggers.length > 0
