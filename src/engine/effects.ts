import type { Effect, Unit } from './types.ts'

const ELEMENTS = ['Fire', 'Water', 'Wind', 'Lightning', 'Earth']
/** Grupos que aparecem nos textos como alvo de bônus ("all Konoha units"). */
const TAGS = ['Female', 'Male', 'Konoha', 'Akatsuki', 'Hidden Sound', 'Hidden Rain', 'Hidden Sand', 'Hidden Mist', 'Hidden Cloud',
  'Hidden Stone', 'Hidden Waterfall', 'Curse Mark', 'Rinnegan', 'Senjutsu', 'Sword-User', 'Jinchuriki', 'Kage', 'Anbu', 'Edo Tensei',
  'Secret Jutsu', 'Bloodline Limit', 'Uchiha', 'Hyuga', 'Uzumaki', 'Senju', 'Allied Shinobi']
const DOTS = /poison|ignition|amaterasu|laceration|corrosion|inferno/i

/** O que cada controle impede (guia de estados do Nexus): 3 = quase tudo, 2 = esotérica ou perseguição, 1 = ataque comum. */
const LOCK: Record<string, number> = {
  Immobile: 3, Sleep: 3, Slumber: 3, Chaos: 3, 'Extreme Chaos': 3,
  Interruption: 2, Acupuncture: 2, 'Level 2 - Acupuncture': 2, Paralysis: 2, 'Level 2 - Paralysis': 2, 'Ninjutsu Seal': 2, Fear: 2,
  Blind: 1, 'Level 2 - Blindness': 1, Slowness: 1,
}

/** Efeito que depende de algo acontecer na luta, e não do início da batalha ou da rodada. */
const CONDITIONAL = /\b(when|whenever|every time|each time|for every|if|is defeated)\b|^the (lower|least)\b/i

/**
 * Lê efeitos do texto em inglês. São regras automáticas e simples: o que não casar
 * com nenhuma continua listado na tela como não interpretado.
 */
export function effectsFrom(desc: string, causes: string[], type: string): Effect[] {
  const out: Effect[] = []
  /** Cada tipo conta uma vez por habilidade (o maior valor); bônus diferentes somam. */
  const put = (e: Effect) => {
    const worth = (x: Effect) => x.amount * (x.conditional ? 0.5 : 1)
    const i = e.kind === 'buff' ? -1 : out.findIndex(x => x.kind === e.kind)
    if (i < 0) out.push(e)
    else if (worth(e) > worth(out[i])) out[i] = e
  }
  const passive = type === 'Passive'
  for (const s of desc.split(/(?<=[.!?)])\s+(?=[A-Z(])/)) {
    // "Para cada ninja X no seu time" já se sabe ao montar o time.
    const perMember = /for every [^,%]*(ninja|unit) in your lineup/i.test(s)
    const conditional = CONDITIONAL.test(s) && !perMember
    const add = (e: Omit<Effect, 'text' | 'conditional'>) => put({ ...e, text: s, conditional: conditional && e.kind !== 'noRevive' })
    const enemy = /opponent|enem(y|ies)/i.test(s)
    const team = /\b(your|ally)( own| entire)*( \w+)? ?(lineup|team|field|units)\b|both fields|2 (units|ninjas)/i.test(s)
    const scope = team ? 2 : 1

    const pct = s.match(/increas\w*[^%.]*?(\d+(?:\.\d+)?)%/i)
    const attack = /(?<!Standard |Taijutsu |Mystery |Chase )\bAttack\b(?! evasion)|Ninjutsu\b(?! (stat|base|damage))|Critical (Hit )?Rate|Critical Hit Rate|Combo Rate|(Mystery|Chase) damage|damage caused/i
    // Bônus contra o adversário ou só de defesa não entram aqui.
    if (pct && attack.test(s.slice(s.search(/increas/i) - 90 < 0 ? 0 : s.search(/increas/i) - 90)) && !/increas\w*[^.%]*cooldown/i.test(s) && !(enemy && !team)) {
      const elements = ELEMENTS.filter(e => new RegExp(`\\b${e}\\b`).test(s))
      const tags = TAGS.filter(t => new RegExp(`\\b${t}\\b`).test(s.replace('Secret Techniques', 'Secret Jutsu')))
      const group = elements.length + tags.length > 0 && /\b(units|ninjas)\b/i.test(s)
      if (Number(pct[1]) > 0) add({ kind: 'buff', amount: Number(pct[1]) / 10, team: team || group, max: Number(s.match(/up to (\d+)/i)?.[1] ?? 99), elements, tags })
    }
    if (enemy && !/\bthe lower\b/i.test(s) && /(lower|reduc|decreas)\w*[^.]*(Defense|Resistance)/i.test(s) || /\blower (its|target) Resistance/i.test(s))
      add({ kind: 'weaken', amount: 1 })
    if (/\bheal(s|ed)?\b(?!ing)|recover\w*[^.]*\b(life|hp)\b/i.test(s) && !/cannot|is healed|opponent.{0,30}(heal|recover)/i.test(s)) add({ kind: 'heal', amount: scope })
    if (/(generat|receiv|gain|give|provid)\w*[^.]*\bshield/i.test(s) || (!enemy && /(Defense|Resistance)[^.]*increas|increas\w*[^.]*(Defense|Resistance)/i.test(s)))
      add({ kind: 'shield', amount: scope })
    if (/\breviv(e|es|ed|ing)\b|not be defeated/i.test(s) && !/cannot be revived/i.test(s)) add({ kind: 'revive', amount: 1 })
    if (/cannot be revived|(not|cannot) resurrect/i.test(s)) add({ kind: 'noRevive', amount: 1 })
    if (/immune to/i.test(s) || /(cancel|dispers|dispel)\w*[^.]*debuff/i.test(s)) add({ kind: 'immune', amount: scope })
    if (/\bevad|\bevasion|\bavoid/i.test(s) && !enemy || /avoid\w*[^.]*from the opponent|avoiding[^.]*opponent/i.test(s)) add({ kind: 'evade', amount: 1 })
    const chakra = s.match(/(?:recover|increas|receiv|gain)\w*(?: \w+){0,3}? (\d+) (?:points of )?chakra/i)
    if (chakra && !/cost|usage/i.test(s)) add({ kind: 'chakraGain', amount: Number(chakra[1]) / 20 })
    else if (/chakra to 100|chakra limit to 100/i.test(s) && !enemy) add({ kind: 'chakraGain', amount: 3 })
    if (/(absorb|draw)\w*[^.]*chakra|chakra usage increased/i.test(s)) add({ kind: 'chakraDrain', amount: 1 })
    if (/(cancel|dispel)\w*[^.]*(\bbuffs|shields)|(\bbuffs|shields)[^.]*cancel/i.test(s)) add({ kind: 'dispel', amount: 1 })
    if (/extra (standard )?attack|2 Standard Attacks|Standard Attack 2 times|extra action/i.test(s)) add({ kind: 'extra', amount: 1 })
    if (/(reduc\w*|become)[^.]*(Mystery|skill)('s)?( Mystery)?( Skill)? cooldown|Mystery( Skill)? cooldown[^.]*(reduced|become 0)|not enter cooldown/i.test(s) && !/lock|cooldown increased/i.test(s))
      add({ kind: 'cooldownCut', amount: team && /all (units|ninjas)/i.test(s) ? 3 : 1 })
    if (/cannot kill/i.test(s)) add({ kind: 'noKill', amount: 1 })
    if (type === 'Mystery' && /damage/i.test(s)) {
      const n = Number(s.match(/up to (\d+)/i)?.[1] ?? 0)
      const all = /(entire|all units in the( selected)? opponent)/i.test(s)
      const targets = all ? 4 : /up to four/i.test(s) ? 4 : Math.min(n, 12)
      if (targets > 1) add({ kind: 'area', amount: targets / 4 })
    }
  }
  const caused = (kind: Effect['kind'], amount: number) =>
    put({ kind, amount, text: desc, conditional: passive && (CONDITIONAL.test(desc) || /critical/i.test(desc)) })
  // Imunidade cita estados que o ninja não causa.
  if (!/^(immune|all debuffs)/i.test(desc)) {
    const lock = Math.max(0, ...causes.map(c => LOCK[c] ?? 0))
    if (lock) caused('lock', lock)
    if (causes.some(c => DOTS.test(c))) caused('dot', 1)
    if (causes.some(c => c === 'Tag' || c === 'Defense Shatter')) caused('weaken', 2)
  }
  return out
}

/** Quanto o efeito vale neste time. Bônus contam os ninjas que de fato o recebem. */
export function amountIn(e: Effect, team: Unit[]): number {
  if (e.kind !== 'buff' || !e.team) return e.amount
  const limited = e.elements!.length + e.tags!.length > 0
  const who = limited ? team.filter(u => e.elements!.includes(u.element) || e.tags!.some(t => u.tags.some(x => x.startsWith(t)))).length : team.length
  return e.amount * Math.min(who, e.max!)
}
