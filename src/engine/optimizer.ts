import { runChain } from './chain.ts'
import { amountIn } from './effects.ts'
import { formations, needsFront } from './formation.ts'
import { METRICS, modeById } from './modes.ts'
import { chainAmounts, positionFit, total } from './score.ts'
import { canChase } from './summons.ts'
import type { Metric, ModeId, Result, Skill, Step, Summon, Unit, Weights } from './types.ts'

export interface Request {
  main: Unit
  ninjas: Unit[]
  required: string[]
  forbidden: string[]
  allowSameCharacter: boolean
  /** Só as que o jogador possui. */
  summons: Summon[]
  mode: ModeId
  weights: Weights
  limit?: number
}

const PERMS: number[][] = (() => {
  const out: number[][] = []
  const go = (left: number[], acc: number[]) => {
    if (!left.length) out.push(acc)
    left.forEach((x, i) => go(left.filter((_, j) => j !== i), [...acc, x]))
  }
  go([0, 1, 2, 3], [])
  return out
})()
/** Habilidades que só invocam clones não acertam ninguém na hora, então não iniciam corrente. */
const canStart = (s: Skill) => s.type !== 'Chase' && !/^summons\b/i.test(s.desc)

/** Triagem: o Main (índice 0) passa uma vez por cada posição. */
const QUICK = [[0, 1, 2, 3], [3, 0, 2, 1], [2, 1, 0, 3], [3, 2, 1, 0]]
const EXACT_TEAMS = 10_000
const REFINE = 400
/** Quantos inícios por time recebem invocações. */
const SUMMON_CONFIGS = 6

type Slots = Record<'Mystery' | 'Standard' | 'Passive 1' | 'Passive 2', Skill | undefined>

/** Tudo que é fixo para um trio: quanto vale cada habilidade e o melhor conjunto do Main. */
interface Context { req: Request; instant: boolean; team: Unit[]; main: Unit; value: Map<Skill, number>; fixed: number; best: Slots }

const isOn = (instant: boolean, e: { conditional: boolean }) => !(instant && e.conditional)
/** Efeito condicional pode não acontecer: vale metade. */
const share = (e: { conditional: boolean }) => (e.conditional ? 0.5 : 1)

function context(team: Unit[], req: Request): Context {
  const all = [req.main, ...team]
  const { instant } = modeById(req.mode)
  const value = new Map<Skill, number>()
  for (const u of all) for (const s of [...u.skills, ...u.passives]) {
    let v = 0
    for (const e of s.effects) if (isOn(instant, e) && req.weights[e.kind]) v += amountIn(e, all) * share(e) * req.weights[e.kind]
    value.set(s, v)
  }
  const pick = (list: Skill[]) => list.reduce<Skill | undefined>((a, b) => (!a || value.get(b)! > value.get(a)! ? b : a), undefined)
  const { main } = req
  const best: Slots = {
    Mystery: pick(main.skills.filter(s => s.type === 'Mystery')), Standard: pick(main.skills.filter(s => s.type === 'Standard')),
    'Passive 1': pick(main.passives.filter(s => s.passiveSlot === 1)), 'Passive 2': pick(main.passives.filter(s => s.passiveSlot === 2)),
  }
  const always = [...team.flatMap(u => [...u.passives, ...(instant ? [] : u.skills)]), best['Passive 1'], best['Passive 2']]
  return { req, instant, team, main, value, best, fixed: always.reduce((t, s) => t + (s ? value.get(s)! : 0), 0) }
}

interface Config { ctx: Context; units: Unit[]; starter: string; skill: Skill; mainChase?: Skill; steps: Step[]; score: number }

/** Esotérica e ataque comum do Main: o iniciador, se for dele; senão, o que mais soma. */
function mainActives(c: Pick<Config, 'ctx' | 'starter' | 'skill'>): (Skill | undefined)[] {
  return (['Mystery', 'Standard'] as const).map(type => (c.starter === c.ctx.main.slug && c.skill.type === type ? c.skill : c.ctx.best[type]))
}

function evaluate(ctx: Context, units: Unit[], starter: string, skill: Skill, mainChase?: Skill): Config {
  const steps = runChain(units, { unit: units.find(u => u.slug === starter)!, skill })
  let score = total(chainAmounts(steps, units), ctx.req.weights) + ctx.fixed
  if (ctx.instant) {
    const seen = new Set<Skill>()
    for (const s of steps) if (!seen.has(s.skill)) { seen.add(s.skill); score += ctx.value.get(s.skill) ?? 0 }
  } else for (const s of [...mainActives({ ctx, starter, skill }), mainChase]) if (s) score += ctx.value.get(s)!
  return { ctx, units, starter, skill, mainChase, steps, score }
}

/** O quanto uma ordem se parece com a dos melhores jogadores. */
const fit = (four: Unit[], perm: number[]) => perm.reduce((t, who, i) => t + positionFit(four[who], i), 0)

/** Maior quando os mais resistentes agem primeiro, porque as primeiras posições ficam na frente. */
const placement = (units: Unit[]) => units.reduce((t, u, i) => t + u.toughness * (units.length - i), 0)
/** Nota maior vence; em empate, a formação mais resistente. O Main não tem preferência. */
const better = (a: Config, b: Config) =>
  a.score > b.score + 1e-9 || (a.score > b.score - 1e-9 && placement(a.units) > placement(b.units) + 1e-9)

/** Melhor ordem para cada combinação de iniciador e perseguição do Main, da maior nota para a menor. */
function configs(team: Unit[], req: Request, perms: number[][]): Config[] {
  const ctx = context(team, req)
  const out: Config[] = []
  const { main } = req
  const chases = main.skills.filter(s => s.type === 'Chase')
  const four = [main, ...team]
  // A triagem não testa as 24 ordens, mas sempre inclui a mais comum entre os melhores jogadores.
  const usual = PERMS.reduce((a, b) => (fit(four, b) > fit(four, a) ? b : a))
  const orders = perms.includes(usual) ? perms : [usual, ...perms]
  for (const chase of chases.length ? chases : [undefined]) {
    // O Main equipa uma única perseguição por vez.
    const all = [{ ...main, skills: main.skills.filter(s => s.type !== 'Chase' || s === chase) }, ...team]
    for (const unit of all) for (const skill of unit.skills) {
      if (!canStart(skill)) continue
      let best: Config | null = null
      for (const perm of orders) {
        const c = evaluate(ctx, perm.map(i => all[i]), unit.slug, skill, chase)
        if (!best || better(c, best)) best = c
      }
      out.push(best!)
    }
  }
  return out.sort((a, b) => b.score - a.score)
}

/** Uma invocação por time, sempre com o Main: escolhe qual e confere as ordens de novo. */
function addSummon(start: Config, summons: Summon[]): Config {
  let best = start
  for (const s of summons) {
    const c = evaluate(start.ctx, start.units.map(u => (u.isMain ? { ...u, summon: s } : u)), start.starter, start.skill, start.mainChase)
    if (c.score > best.score) best = c
  }
  if (best === start) return start
  const { units } = best
  for (const perm of PERMS) {
    const c = evaluate(best.ctx, perm.map(i => units[i]), best.starter, best.skill, best.mainChase)
    if (better(c, best)) best = c
  }
  return best
}

const round = (n: number) => Math.round(n * 10) / 10

function toResult(c: Config): Result {
  const { ctx } = c
  const all = [ctx.main, ...ctx.team]
  const { weights } = ctx.req
  const [mystery, standard] = mainActives(c)
  const equipped = [mystery, standard, c.mainChase, ctx.best['Passive 1'], ctx.best['Passive 2']].filter(s => s !== undefined)
  const used = new Set(c.steps.map(s => s.skill))
  const amounts: Partial<Record<Metric, number>> = chainAmounts(c.steps, c.units)
  const reasons: Result['reasons'] = [], unread: Result['unread'] = []
  for (const u of all) for (const s of u.isMain ? equipped : [...u.skills, ...u.passives]) {
    if (s.type === 'Passive' && !s.effects.length) unread.push({ unit: u.slug, skill: s.name, text: s.desc })
    if (ctx.instant && s.type !== 'Passive' && !used.has(s)) continue
    for (const e of s.effects) {
      if (!isOn(ctx.instant, e) || !weights[e.kind]) continue
      const amount = amountIn(e, all) * share(e)
      if (!amount) continue
      amounts[e.kind] = (amounts[e.kind] ?? 0) + amount
      reasons.push({ unit: u.slug, skill: s.name, kind: e.kind, total: round(amount * weights[e.kind]), text: e.text, conditional: e.conditional })
    }
  }
  // Arredonda cada linha antes de somar, para a nota ser exatamente a soma do que aparece.
  const parts = METRICS.filter(([m]) => weights[m] && amounts[m]).map(([m, label]) =>
    ({ label, amount: Math.round(amounts[m]! * 100) / 100, weight: weights[m], total: round(amounts[m]! * weights[m]) }))
  const TYPE = { Mystery: 'Esotérica', Standard: 'Ataque comum', Chase: 'Perseguição', Passive: 'Passiva' }
  return {
    units: c.units.map(u => ({ slug: u.slug, name: u.name, isMain: u.isMain, summon: u.summon?.slug ?? null })),
    formations: formations(c.units.map(u => {
      const skills = u.isMain ? equipped : [...u.skills, ...u.passives]
      return { name: u.name, toughness: u.toughness, needsFront: needsFront(skills), heals: skills.some(s => s.effects.some(e => e.kind === 'heal')) }
    })),
    loadout: equipped.map(s => ({ type: TYPE[s.type] + (s.passiveSlot ? ` ${s.passiveSlot}` : ''), skill: s })),
    steps: c.steps, parts, score: round(parts.reduce((t, p) => t + p.total, 0)),
    reasons: reasons.sort((a, b) => Math.abs(b.total) - Math.abs(a.total)), unread,
  }
}

export function* teams(req: Request): Generator<Unit[]> {
  const pool = req.ninjas.filter(n => !n.isMain && !req.forbidden.includes(n.slug))
  for (let a = 0; a < pool.length; a++)
    for (let b = a + 1; b < pool.length; b++)
      for (let c = b + 1; c < pool.length; c++) {
        const t = [pool[a], pool[b], pool[c]]
        if (!req.required.every(r => t.some(u => u.slug === r))) continue
        if (!req.allowSameCharacter && new Set(t.map(u => u.character)).size < 3) continue
        yield t
      }
}

export interface Outcome { results: Result[]; teams: number; exact: boolean; withSummons: boolean }

export function optimize(req: Request, onProgress: (fraction: number) => void = () => {}): Outcome {
  const all = [...teams(req)]
  const summons = req.summons.filter(canChase)
  const withSummons = summons.length > 0
  const exact = all.length <= EXACT_TEAMS

  /** Aplica `work` a cada time, ordena pela nota e informa o progresso entre `from` e `to`. */
  const rank = (list: Unit[][], work: (t: Unit[]) => Config | undefined, from: number, to: number) => {
    const out: { team: Unit[]; config: Config }[] = []
    list.forEach((team, i) => {
      const config = work(team)
      if (config) out.push({ team, config })
      if (i % 20 === 0) onProgress(from + (to - from) * (i / list.length))
    })
    return out.sort((a, b) => b.config.score - a.config.score)
  }
  const refine = (team: Unit[]) => {
    const list = configs(team, req, PERMS)
    if (!withSummons) return list[0]
    return list.slice(0, SUMMON_CONFIGS).map(c => addSummon(c, summons)).sort((a, b) => b.score - a.score)[0]
  }

  let ranked: { config: Config }[]
  if (exact && !withSummons) ranked = rank(all, refine, 0, 1)
  else {
    const short = rank(all, t => configs(t, req, QUICK)[0], 0, 0.4).slice(0, REFINE).map(x => x.team)
    ranked = rank(short, refine, 0.4, 1)
  }
  onProgress(1)
  return { results: ranked.slice(0, req.limit ?? 20).map(x => toResult(x.config)), teams: all.length, exact: exact && !withSummons, withSummons }
}
