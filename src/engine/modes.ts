import type { Metric, ModeId, Weights } from './types.ts'

/** Critérios da nota, na ordem em que aparecem na tela. */
export const METRICS: [Metric, string][] = [
  ['chase', 'Perseguições'], ['hit', 'Combo final'], ['participant', 'Ninjas que participam'], ['control', 'Controles diferentes na corrente'],
  ['chance', 'Passos com texto de chance'], ['power', 'Força dos golpes (atributo base)'],
  ['position', 'Posição usada pelos melhores jogadores'], ['popular', 'Ninjas usados pelos melhores jogadores'],
  ['buff', 'Bônus ofensivo (10% em 1 ninja)'], ['weaken', 'Enfraquecer a defesa do alvo'], ['extra', 'Ataques extras'],
  ['area', 'Dano em área'], ['dot', 'Veneno, Ignição e similares'],
  ['lock', 'Travar o adversário'], ['dispel', 'Remover bônus e escudos'], ['chakraDrain', 'Tirar chakra'], ['chakraGain', 'Gerar 20 de chakra'],
  ['mystery', 'Dano de esotérica por rodada'], ['standard', 'Dano de ataque comum'], ['cooldownCut', 'Reduzir a recarga da esotérica'],
  ['heal', 'Cura'], ['shield', 'Escudo e defesa'], ['immune', 'Imunidade e limpeza'], ['evade', 'Esquiva'], ['revive', 'Reviver'],
  ['noRevive', 'Impedir que o alvo reviva'], ['noKill', 'Ninja que não consegue matar'],
]

const NONE = Object.fromEntries(METRICS.map(([m]) => [m, 0])) as Weights

export interface Mode {
  id: ModeId
  name: string
  /** Só nas Ilusões: o nome do teste no jogo. */
  trial?: string
  goal: string
  /** Só conta o que age no próprio turno: passivas sem condição e habilidades usadas na corrente. */
  instant: boolean
  weights: Weights
}

/**
 * Os pesos são uma proposta, não números oficiais do jogo.
 * Ilusão Infinita (guia do fórum em português): três testes, cada um com +1000% em um tipo de dano. Os inimigos são imunes
 * a estados e reduções, por isso controle, veneno e enfraquecimento não contam nesses modos.
 */
export const MODES: Mode[] = [
  {
    id: 'pve', name: 'PvE', instant: false,
    goal: 'Aguentar várias ondas: cura, bônus de time, dano em área e dano contínuo.',
    weights: { ...NONE, position: 10, popular: 4, chase: 4, participant: 3, chance: -3, power: 3, buff: 1.5, weaken: 3, extra: 4, area: 6, dot: 4, lock: 1,
      chakraGain: 4, heal: 7, shield: 4, immune: 2, revive: 4 },
  },
  {
    id: 'pvp', name: 'PvP', instant: false,
    goal: 'Travar o adversário e resistir ao controle dele, sem perder a corrente.',
    weights: { ...NONE, position: 12, popular: 8, chase: 5, hit: 0.5, participant: 3, control: 3, chance: -5, power: 2, buff: 1, weaken: 3, extra: 2, area: 1, dot: 2,
      lock: 4, dispel: 5, chakraDrain: 5, chakraGain: 3, heal: 3, shield: 3, immune: 4, evade: 3, revive: 4, noRevive: 3 },
  },
  {
    id: 'perseguicao', name: 'Perseguição', trial: 'Teste de Força', instant: false,
    goal: 'Perseguições causam +1000% de dano: a corrente mais longa e forte possível.',
    weights: { ...NONE, chase: 10, hit: 1, participant: 5, chance: -8, power: 2, buff: 0.5, position: 10, popular: 4 },
  },
  {
    id: 'mente', name: 'Esotérica', trial: 'Teste da Mente', instant: false,
    goal: 'Esotéricas causam +1000% de dano: usar esotéricas fortes o maior número de vezes.',
    weights: { ...NONE, mystery: 50, cooldownCut: 10, chakraGain: 4, area: 3, buff: 1, chase: 1, heal: 2, shield: 1, position: 10, popular: 4 },
  },
  {
    id: 'vontade', name: 'Ataque comum', trial: 'Teste de Vontade', instant: false,
    goal: 'Ataques comuns causam +1000% de dano: ataques extras, bônus e cura, porque os inimigos batem forte.',
    weights: { ...NONE, standard: 25, extra: 25, buff: 1, chase: 1, heal: 4, shield: 3, position: 10, popular: 4 },
  },
  {
    id: 'hitkill', name: 'Hit kill', instant: true,
    goal: 'Concentrar o máximo de golpes e bônus em um alvo no mesmo turno.',
    weights: { ...NONE, position: 10, popular: 4, chase: 3, hit: 1, chance: -10, power: 12, buff: 3, weaken: 6, extra: 8, dispel: 5, noRevive: 6, noKill: -40 },
  },
]
export const modeById = (id: ModeId) => MODES.find(m => m.id === id)!
