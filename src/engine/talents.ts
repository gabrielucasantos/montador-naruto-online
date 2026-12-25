import type { Collection, Skill, Unit } from './types.ts'

/**
 * Nível em que o Main libera a 1ª, 2ª, 3ª e 4ª habilidade de cada linha; igual para os 5 Mains.
 * Fontes: narutoonline.fandom.com (tabela por linha) e narutoguides.com (nome por nome).
 * O NarutoGuides traz 15 e 68 na última linha de Azure Fang e Breeze Dancer; nos outros três, e na wiki inteira, é 55 e 76.
 */
const LEVELS: Record<string, number[]> = {
  Mystery: [1, 25, 45, 72], Standard: [1, 35, 50, 64], Chase: [7, 7, 7, 60], 'Passive 1': [15, 15, 15, 68], 'Passive 2': [55, 55, 55, 76],
}
export const ROWS = Object.keys(LEVELS)
export const rowOf = (s: Skill) => s.type + (s.passiveSlot ? ` ${s.passiveSlot}` : '')
export const inRow = (main: Unit, row: string) => [...main.skills, ...main.passives].filter(s => rowOf(s) === row)

/** Preenche o nível de cada habilidade. Se a fonte mudar o tamanho da linha, deixa sem nível em vez de adivinhar. */
export function addLevels(main: Unit): Unit {
  const add = (s: Skill): Skill => {
    const row = inRow(main, rowOf(s))
    return row.length === 4 ? { ...s, unlockLevel: LEVELS[rowOf(s)]?.[row.indexOf(s)] } : s
  }
  return { ...main, skills: main.skills.map(add), passives: main.passives.map(add) }
}

type Progress = Pick<Collection, 'mainLevel' | 'mainSkills'>
export const byLevel = (s: Skill, level: number | null) => level === null || (s.unlockLevel ?? 0) <= level
/** O que você marcou à mão vale mais que o nível. */
export const hasSkill = (s: Skill, p: Progress) => p.mainSkills[s.id] ?? byLevel(s, p.mainLevel)
export const onlyUnlocked = (main: Unit, p: Progress): Unit =>
  ({ ...main, skills: main.skills.filter(s => hasSkill(s, p)), passives: main.passives.filter(s => hasSkill(s, p)) })
