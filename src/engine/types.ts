export type SkillType = 'Mystery' | 'Standard' | 'Chase' | 'Passive'

export type ModeId = 'pve' | 'pvp' | 'perseguicao' | 'mente' | 'vontade' | 'hitkill'
export type Metric = 'chase' | 'hit' | 'participant' | 'control' | 'chance' | 'power' | 'position' | 'popular' | EffectKind
export type EffectKind = 'buff' | 'weaken' | 'extra' | 'area' | 'dot' | 'lock' | 'dispel' | 'chakraDrain' | 'chakraGain'
  | 'mystery' | 'standard' | 'cooldownCut' | 'heal' | 'shield' | 'immune' | 'evade' | 'revive' | 'noRevive' | 'noKill'

/** Regra lida automaticamente de um trecho do texto. */
export interface Effect {
  kind: EffectKind
  amount: number
  text: string
  conditional: boolean
  /** Só para bônus: quem recebe. */
  team?: boolean
  max?: number
  elements?: string[]
  tags?: string[]
}

export interface Skill {
  id: string
  name: string
  type: SkillType
  desc: string
  /** Estados que acionam a perseguição (ex.: "Knockdown"). */
  chases: string[]
  /** Combos mínimos que acionam a perseguição (ex.: 20). */
  comboTriggers: number[]
  /** Estados deixados no alvo. */
  causes: string[]
  /** Quanto soma ao contador de combo. */
  hits: number
  maxUses: number
  /** O texto fala em chance: o efeito pode falhar. */
  chance: boolean
  chakra?: number
  cooldown?: number
  initialCooldown?: number
  effects: Effect[]
  /** Main: a qual dos dois espaços de passiva pertence. */
  passiveSlot?: number
  /** Número do ícone na fonte. */
  icon?: string
  /** Main: nível em que é liberada. */
  unlockLevel?: number
}

export interface Summon { slug: string; name: string; skill: Skill }

/** Como os melhores jogadores escalam um ninja. Só contagens, sem dados de jogadores. */
export interface Usage {
  /** Escalações com o ninja entre os 10 melhores de cada servidor. */
  total: number
  /** Dessas, quantas a fonte detalha (até 50, as de maior poder), por posição de 1 a 4. */
  positions: number[]
  /** As mesmas escalações, só com os ninjas, em ordem de ação. Falta nos arquivos baixados por versões antigas. */
  teams?: string[][]
}
/** Escalação do topo e quantas vezes ela aparece (0 = a fonte não disse). */
export interface TopTeam { units: string[]; uses: number }
export interface TopPick { slug: string; name: string; isMain: boolean; count: number; rate: number }
export interface Ranking { date: string; players: number; positions: TopPick[][] }

export interface Unit {
  slug: string
  name: string
  /** Nome sem a versão entre colchetes. */
  character: string
  element: string
  isMain: boolean
  skills: Skill[]
  summon?: Summon
  tags: string[]
  /** Maior entre Ataque e Ninjutsu de base, em milhares. */
  power: number
  /** Vida x defesas de base; desempata quem fica na frente. */
  toughness: number
  usage?: Usage
  passives: Skill[]
}

export interface Step {
  unit: string
  /** Preenchido quando quem perseguiu foi a invocação do ninja. */
  summon?: string
  skill: Skill
  /** O que acionou este passo; null no iniciador. */
  trigger: string | null
  comboAfter: number
}

export type Weights = Record<Metric, number>

export interface ScorePart { label: string; amount: number; weight: number; total: number }

/** `cells[i]` é a célula do i-ésimo ninja da ordem (linha * 3 + coluna, frente à direita). */
export interface Formation { name: string; why: string; cells: number[]; notes: string[] }

export interface Result {
  /** Em ordem de ação. */
  units: { slug: string; name: string; isMain: boolean; summon: string | null }[]
  /** A primeira é a recomendada. */
  formations: Formation[]
  /** O que equipar no Main. */
  loadout: { type: string; skill: Skill }[]
  /** Efeitos lidos que pesaram na nota. */
  reasons: { unit: string; skill: string; kind: EffectKind; total: number; text: string; conditional: boolean }[]
  unread: { unit: string; skill: string; text: string }[]
  steps: Step[]
  score: number
  parts: ScorePart[]
}

export interface IndexEntry {
  slug: string; name: string; element: string; role: string; isMain: boolean; stars: number[]; image: string
}

export interface Collection {
  main: string | null
  /** null: não informado, então todas as habilidades do Main contam como liberadas. */
  mainLevel: number | null
  /** Correções feitas à mão, pelo id da habilidade. */
  mainSkills: Record<string, boolean>
  owned: Record<string, number>
  summons: string[]
}
