import { readPack } from '../src/api.ts'
import { describe, expect, it } from 'vitest'
import { runChain } from '../src/engine/chain.ts'
import { comboFromText, toUnit, usesFromText } from '../src/engine/normalize.ts'
import { optimize } from '../src/engine/optimizer.ts'
import { parseRanking, parseUsage } from '../server/nexus.ts'
import { popularity, positionFit } from '../src/engine/score.ts'
import { amountIn, effectsFrom } from '../src/engine/effects.ts'
import { CELLS, formations, needsFront, type Fighter } from '../src/engine/formation.ts'
import { onlyUnlocked } from '../src/engine/talents.ts'
import { countTeams, nearTeams } from '../src/engine/advice.ts'
import { modeById, MODES } from '../src/engine/modes.ts'
import { canChase, toSummon } from '../src/engine/summons.ts'
import type { Skill, Unit } from '../src/engine/types.ts'

const skill = (name: string, type: Skill['type'], from: string[], causes: string[], more: Partial<Skill> = {}): Skill => ({
  id: name, name, type, desc: '', chases: from, comboTriggers: [], causes, hits: 1, maxUses: 1, chance: false, effects: [], ...more,
})
const unit = (slug: string, skills: Skill[], more: Partial<Unit> = {}): Unit => ({
  slug, name: slug, character: slug, element: 'Fire', isMain: false, skills, passives: [], tags: [], power: 0, toughness: 1, ...more,
})
const run = (units: Unit[], u = 0, s = 0) =>
  runChain(units, { unit: units[u], skill: units[u].skills[s] }).map(x => x.skill.name)

const chaseMode = { mode: 'perseguicao' as const, weights: modeById('perseguicao').weights }
const opener = unit('a', [skill('abre', 'Mystery', [], ['Knockdown'])])

describe('corrente', () => {
  it('encadeia pelo estado deixado', () => {
    const b = unit('b', [skill('b1', 'Chase', ['Knockdown'], ['Repulse'])])
    const c = unit('c', [skill('c1', 'Chase', ['Repulse'], ['Low Float'])])
    expect(run([opener, c, b])).toEqual(['abre', 'b1', 'c1'])
  })
  it('usa só o estado do passo anterior', () => {
    const b = unit('b', [skill('b1', 'Chase', ['Knockdown'], ['Repulse'])])
    const c = unit('c', [skill('c1', 'Chase', ['Knockdown'], ['Low Float'])])
    expect(run([opener, b, c])).toEqual(['abre', 'b1'])
    expect(run([opener, c, b])).toEqual(['abre', 'c1'])
  })
  it('estado vem antes de combo, e combo 10/20/30 por último', () => {
    const o = unit('o', [skill('abre', 'Mystery', [], ['Knockdown'], { hits: 20 })])
    const t = unit('t', [skill('c20', 'Chase', [], [], { comboTriggers: [20] })])
    const f = unit('f', [skill('c15', 'Chase', [], [], { comboTriggers: [15] })])
    const s = unit('s', [skill('queda', 'Chase', ['Knockdown'], [])])
    expect(run([o, t, f, s])).toEqual(['abre', 'queda', 'c15', 'c20'])
  })
  it('respeita o limite de usos e termina', () => {
    const b = unit('b', [skill('b1', 'Chase', ['Knockdown'], ['Knockdown'], { maxUses: 2 })])
    expect(run([opener, b])).toEqual(['abre', 'b1', 'b1'])
  })
})

describe('leitura do texto', () => {
  it('separa combo causado de combo exigido', () => {
    expect(comboFromText('Triggered with at least 20 COMBO, deal damage and causes 5 COMBO.')).toBe(5)
    expect(comboFromText('Triggered with at least 10 Combo, causes damage')).toBe(1)
    expect(comboFromText('causing either 6 Combo, 10 Combo or 20 Combo')).toBe(6)
  })
  it('lê o número de usos', () => {
    expect(usesFromText('Can be triggered twice each round.')).toBe(2)
    expect(usesFromText('causes Repulse')).toBe(1)
  })
  it('escolhe as habilidades pela estrela', () => {
    const s = (name: string) => ({ id: name, name, type: 'Mystery', variants: { base: { description: '', causesList: [] } } })
    const raw = { slug: 'x', name: 'X [Y]', skills: [s('alta')], kitStages: [
      { starRanks: [2], skills: [s('baixa')] }, { starRanks: [4, 5], skills: [s('alta')] }] }
    expect(toUnit(raw, 2).skills[0].name).toBe('baixa')
    expect(toUnit(raw, 3).skills[0].name).toBe('baixa')
    expect(toUnit(raw, 5).skills[0].name).toBe('alta')
    expect(toUnit(raw).character).toBe('X')
  })
})

describe('otimizador', () => {
  const main = unit('main', [
    skill('abre', 'Mystery', [], ['Knockdown']),
    skill('m1', 'Chase', ['Knockdown'], ['Repulse']), skill('m2', 'Chase', ['Repulse'], ['Low Float']),
  ], { isMain: true })
  const b = unit('b', [skill('b1', 'Chase', ['Repulse'], ['High Float'])])
  const c = unit('c', [skill('c1', 'Chase', ['High Float'], ['Knockdown'])])
  const d = unit('d', []), e = unit('e', []), b2 = unit('b2', b.skills, { character: 'b' })
  const req = { main, ninjas: [b, c, d, e], required: [], forbidden: [], allowSameCharacter: false, summons: [], ...chaseMode }

  it('acha a melhor corrente e equipa uma só perseguição do Main', () => {
    const [top] = optimize(req).results
    expect(top.steps.map(s => s.skill.name)).toEqual(['abre', 'm1', 'b1', 'c1'])
    expect(top.loadout.map(l => [l.type, l.skill.name])).toContainEqual(['Perseguição', 'm1'])
  })
  it('não inicia com habilidade que só invoca clones', () => {
    const clone = skill('clones', 'Standard', [], ['Knockdown'], { hits: 50, desc: 'Summons 1-2 Shadow Clones.' })
    const m = { ...main, skills: [clone, ...main.skills] }
    expect(optimize({ ...req, main: m }).results[0].steps[0].skill.name).toBe('abre')
  })
  it('o Main vai para onde a corrente rende mais, e em empate não tem preferência', () => {
    const order = (r: ReturnType<typeof optimize>) => r.results[0].units.map(u => u.slug)
    const [x, y, z] = ['x', 'y', 'z'].map((n, i) => unit(n, [], { toughness: 5 + i }))
    // Empate: o Main frágil vai para o fim; o Main resistente, para a frente.
    expect(order(optimize({ ...req, ninjas: [x, y, z] }))).toEqual(['z', 'y', 'x', 'main'])
    expect(order(optimize({ ...req, main: { ...main, toughness: 9 }, ninjas: [x, y, z] }))[0]).toBe('main')
    // A nota manda mais que a resistência: "rouba" quebraria a corrente se perseguisse antes do Main.
    const steals = unit('rouba', [skill('r1', 'Chase', ['Knockdown'], [])], { toughness: 99 })
    const only = { ...main, skills: main.skills.filter(s => s.name !== 'm2') }
    const o = order(optimize({ ...req, main: only, ninjas: [steals, b, c] }))
    expect(o.indexOf('main')).toBeLessThan(o.indexOf('rouba'))
  })
  it('a nota é a soma dos componentes', () => {
    for (const r of optimize(req).results) expect(r.parts.reduce((t, p) => t + p.total, 0)).toBeCloseTo(r.score)
  })
  it('usa só ninjas recebidos e respeita obrigatórios, proibidos e repetidos', () => {
    const names = (r: ReturnType<typeof optimize>) => r.results.map(x => x.units.map(u => u.slug))
    for (const t of names(optimize({ ...req, required: ['d'], forbidden: ['b'] }))) {
      expect(t).toContain('d'); expect(t).not.toContain('b')
      for (const s of t) expect(['main', 'c', 'd', 'e']).toContain(s)
    }
    for (const t of names(optimize({ ...req, ninjas: [b, b2, c, d] })))
      expect(t.includes('b') && t.includes('b2')).toBe(false)
  })
})

describe('invocações', () => {
  const read = (description: string) => toSummon({ id: 1, slug: 's', name: 'S', skillName: 'S', description })
  const summon = (slug: string, from: string[], causes: string[], more = {}) => ({ slug, name: slug, skill: skill(slug, 'Chase', from, causes, more) })

  it.each([
    ['Chases and Attacks a Repulsed, Knocked Down or Low Floated unit , causes High Float , can be triggered twice per round.', ['Knockdown', 'Low Float', 'Repulse'], [], ['High Float'], 2],
    ['Chasing and Repulse enemies causes a High Float, which can be triggered 2 times per round. This skill is a sure hit.', ['Repulse'], [], ['High Float'], 2],
    ['Triggered with a 10 or higher COMBO , causes damage and Poisoning to 3 random opponent\'s units.', [], [10], ['Poison'], 1],
    ['Chases and Attacks a Knocked Down unit, causes Knockdown .', ['Knockdown'], [], ['Knockdown'], 1],
  ])('lê: %s', (text, chases, combo, causes, uses) => {
    const s = read(text).skill
    expect([s.chases, s.comboTriggers, s.causes, s.maxUses, s.hits]).toEqual([chases, combo, causes, uses, 1])
  })
  it('não trata efeito passivo como perseguição', () => {
    expect(canChase(read('Whenever the Main Character suffers Taijutsu damage, they recover 2% HP .'))).toBe(false)
  })
  it('a perseguição própria vem antes da invocação do mesmo ninja, e esta antes do próximo ninja', () => {
    const a = unit('a', [skill('abre', 'Mystery', [], ['Knockdown']), skill('a1', 'Chase', ['Knockdown'], ['Knockdown'])], { summon: summon('inv', ['Knockdown'], ['Knockdown']) })
    const b = unit('b', [skill('b1', 'Chase', ['Knockdown'], [])])
    expect(run([a, b])).toEqual(['abre', 'a1', 'inv', 'b1'])
  })
  it('usa no máximo uma por time, a que mais soma, em todos os modos', () => {
    const main = unit('main', [skill('abre', 'Mystery', [], ['Knockdown'])], { isMain: true })
    const summons = [summon('x', ['Knockdown'], ['Repulse']), summon('y', ['Repulse'], ['Low Float']), summon('z', ['Knockdown'], ['Knockdown'], { maxUses: 2 })]
    for (const m of MODES) {
      const [top] = optimize({ main, ninjas: ['p', 'q', 'r'].map(n => unit(n, [])), required: [], forbidden: [], allowSameCharacter: false, summons, mode: m.id, weights: m.weights }).results
      expect(top.units.flatMap(u => u.summon ?? [])).toEqual(['z'])
      expect(top.steps.map(s => s.summon)).toEqual([undefined, 'z', 'z'])
    }
  })
})

describe('efeitos do texto', () => {
  const kinds = (text: string, type = 'Passive', causes: string[] = []) => effectsFrom(text, causes, type).map(e => e.kind)

  it.each<[string, string[], string?, string[]?]>([
    ['While Asuma is alive, ninjas in your lineup having full HP will have their Attack and Ninjutsu increased by 30%.', ['buff']],
    ['Immune to Low Float, High Float, Repulse and Knockdown.', ['immune']],
    ['If this skill defeats a unit, that unit cannot be revived.', ['noRevive']],
    ['Whenever Enma is defeated, there is a 20% chance of reviving himself back to 100% HP.', ['revive']],
    ['Recover Life by 12% when your own team recovers Chakra.', ['heal']],
    ['At the beginning of a battle, increase 20 Chakra points to your own team.', ['chakraGain']],
    ['At the beginning of the battle, reduces the opponent\'s lineup\'s Resistance by 10%.', ['weaken']],
    ['Causes damage and Poison to all units in the selected opponent\'s lineup.', ['area', 'dot'], 'Mystery', ['Poison']],
    ['Causes damage and Interruption to the selected unit.', ['lock'], 'Mystery', ['Interruption']],
    ['Increase the damage caused by Haku by 40%, but Haku cannot kill units.', ['buff', 'noKill']],
    ['Immune to all Debuffs.', ['immune'], 'Passive', ['Poison', 'Chaos']],
  ])('%s', (text, expected, type, causes) => expect(kinds(text, type, causes)).toEqual(expected))

  it('não conta o mesmo efeito duas vezes nem trata o incerto como garantido', () => {
    expect(kinds('Heals all units in your lineup. Units healed will recover 1% HP.')).toEqual(['heal'])
    expect(kinds("The lower the opponent's Chakra, the higher the Ninjutsu attack and Resistance of Shino.")).toEqual([])
    expect(kinds('Every time this unit is Healed, his Attack will increase.')).toEqual([])
    const [e] = effectsFrom('If the selected unit is defeated, its Ninjutsu will increase by 40%.', [], 'Mystery')
    expect(e.conditional).toBe(true)
    expect(effectsFrom('Heals 2 ninjas with the lowest HP in your lineup.', [], 'Standard')[0].conditional).toBe(false)
  })
  it('bônus por integrante do time é garantido e conta os integrantes', () => {
    const [e] = effectsFrom("For every Female ninja in your lineup, increase Jiraiya's Ninjutsu by 20%.", [], 'Passive')
    const u = (tags: string[]) => unit('u', [], { tags })
    expect(e.conditional).toBe(false)
    expect(amountIn(e, [u(['Female']), u(['Female']), u(['Male']), u(['Male'])])).toBe(4)
  })
  it('grupo de elementos vale para todos os que têm o elemento', () => {
    const [e] = effectsFrom('All Fire, Lightning and Wind attribute units will have their Attack and Ninjutsu increased by 40% while this Barrier is Active.', [], 'Passive')
    expect(amountIn(e, ['Fire', 'Wind', 'Water', 'Earth'].map(x => unit(x, [], { element: x })))).toBe(8)
  })
  it('bônus conta só quem recebe, até o limite', () => {
    const [e] = effectsFrom('At the beginning of the battle, up to 3 Fire units in your lineup will have their Attack and Ninjutsu increased by 40% for 5 rounds.', [], 'Passive')
    const u = (element: string) => unit(element, [], { element })
    expect(amountIn(e, [u('Fire'), u('Fire'), u('Water'), u('Wind')])).toBe(8)
    expect(amountIn(e, ['Fire', 'Fire', 'Fire', 'Fire'].map(u))).toBe(12)
  })
})

describe('modos', () => {
  const buff = effectsFrom('At the beginning of a battle, all units in your lineup will have their Attack increased by 30%.', [], 'Passive')
  const later = effectsFrom('Whenever attacked, increases its Attack by 90%.', [], 'Passive')
  const ready = skill('pronta', 'Mystery', [], ['Knockdown'])
  const main = unit('main', [skill('tardia', 'Mystery', [], ['Knockdown'], { initialCooldown: 1, hits: 99 }), ready], { isMain: true })
  const go = (mode: (typeof MODES)[number], ninjas: Unit[]) =>
    optimize({ main, ninjas, required: [], forbidden: [], allowSameCharacter: false, summons: [], mode: mode.id, weights: mode.weights }).results
  const plain = ['p', 'q'].map(n => unit(n, []))

  it('qualquer habilidade pode começar, mesmo com recarga inicial', () => {
    for (const m of MODES) expect(go(m, [...plain, unit('r', [])])[0].steps[0].skill.name).toBe('tardia')
  })
  it('hit kill ignora efeitos condicionais e usa os imediatos', () => {
    const a = unit('imediato', [], { passives: [skill('x', 'Passive', [], [], { effects: buff })] })
    const b = unit('depende', [], { passives: [skill('y', 'Passive', [], [], { effects: later })] })
    const [top] = go(modeById('hitkill'), [...plain, a, b])
    expect(top.units.map(u => u.slug)).toContain('imediato')
    expect(go(modeById('hitkill'), [...plain, b])[0].reasons).toEqual([])
  })
  it('em todos os modos a nota é a soma das linhas', () => {
    const a = unit('a', [], { passives: [skill('x', 'Passive', [], [], { effects: [...buff, ...later] })], power: 0.877 })
    for (const m of MODES) for (const r of go(m, [...plain, a])) expect(r.parts.reduce((t, p) => t + p.total, 0)).toBeCloseTo(r.score)
  })
})

describe('uso pelos melhores jogadores', () => {
  const page = (key: string, value: unknown) => {
    const text = '35:' + JSON.stringify({ [key]: value })
    return `<p>updated <!-- -->Nov 30, 2026</p><script>self.__next_f.push(${JSON.stringify([1, text])})</script>`
  }
  it('conta posições e descarta dados de jogadores', () => {
    const team = (pos: number) => ({ playerName: 'Fulano', guildName: 'G', formation: [{ slug: 'x', pos }, { slug: 'y', pos: 5 - pos }] })
    const u = parseUsage(page('data', { slug: 'x', totalUsages: 90, usages: [team(4), team(4), team(1)] }), 'x')
    expect(u).toEqual({ total: 90, positions: [1, 0, 0, 2], teams: [] })
    expect(() => parseUsage(page('data', { slug: 'outro' }), 'x')).toThrow(/mudou/)
  })
  it('lê o ranking e recusa formato diferente', () => {
    const pos = [1, 2, 3, 4].map(p => ({ pos: p, totalPlayers: 10, ninjas: [{ slug: 'n' + p, name: 'N', count: 2, pickRate: 20 }] }))
    const r = parseRanking(page('byPosition', pos))
    expect([r.date, r.players, r.positions[3][0].slug]).toEqual(['Nov 30, 2026', 10, 'n4'])
    expect(() => parseRanking(page('byPosition', pos.slice(1)))).toThrow(/mudou/)
  })
  it('poucos exemplos puxam para 0,25', () => {
    const u = (positions?: number[]) => unit('u', [], positions && { usage: { total: 50, positions } })
    expect(positionFit(u(), 0)).toBe(0.25)
    expect(positionFit(u([0, 0, 0, 1]), 3)).toBeCloseTo(0.4)
    expect(positionFit(u([0, 0, 0, 50]), 3)).toBeGreaterThan(0.9)
    expect(popularity(u())).toBe(0)
  })
  it('sem diferença na corrente, cada um vai para a posição usual, inclusive o Main', () => {
    const at = (slug: string, i: number, isMain = false) => unit(slug, isMain ? [skill('abre', 'Mystery', [], [])] : [], {
      isMain, usage: { total: 500, positions: [0, 1, 2, 3].map(j => (j === i ? 50 : 0)) },
    })
    const r = optimize({ main: at('main', 3, true), ninjas: [at('p', 2), at('q', 0), at('r', 1)], required: [], forbidden: [],
      allowSameCharacter: false, summons: [], ...chaseMode })
    expect(r.results[0].units.map(u => u.slug)).toEqual(['q', 'r', 'p', 'main'])
  })
})

describe('formação', () => {
  const f = (name: string, toughness: number, more: Partial<Fighter> = {}): Fighter => ({ name, toughness, heals: false, needsFront: false, ...more })
  const col = (cell: number) => cell % 3

  it('toda formação mantém a ordem de ação, em 4 células diferentes', () => {
    for (const team of [[f('a', 9), f('b', 5), f('c', 2), f('d', 1)], [f('a', 1), f('b', 2), f('c', 5), f('d', 9)]])
      for (const { cells } of formations(team)) {
        const order = cells.map(c => CELLS.indexOf(c))
        expect(order).toEqual([...new Set(order)].sort((a, b) => a - b))
        expect(cells).toHaveLength(4)
      }
  })
  it('times diferentes recebem formações diferentes', () => {
    const one = formations([f('a', 9), f('b', 1), f('c', 1), f('d', 1)])[0].cells
    const three = formations([f('a', 9), f('b', 9), f('c', 9), f('d', 1)])[0].cells
    expect(one.filter(c => col(c) === 2)).toHaveLength(1)
    expect(three.filter(c => col(c) === 2)).toHaveLength(2)
  })
  it('provocação vai para a frente mesmo com o ninja frágil', () => {
    const [best] = formations([f('a', 9), f('b', 1, { needsFront: true }), f('c', 2), f('d', 3)])
    expect(col(best.cells[1])).toBe(2)
    expect(best.notes[0]).toContain('só funciona na linha da frente')
  })
  it('avisa quando o mais frágil fica na frente por causa da ordem', () => {
    expect(formations([f('a', 1), f('b', 5), f('c', 6), f('d', 9)])[0].notes.join()).toContain('a é o menos resistente')
    expect(formations([f('a', 9), f('b', 6), f('c', 5), f('d', 1)])[0].notes).toEqual([])
  })
  it('lê a condição no texto da habilidade', () => {
    expect(needsFront([{ desc: 'Enma has Taunt (Whenever Enma is standing in the front row, all attacks are redirected).' }])).toBe(true)
    expect(needsFront([{ desc: "Attacks the opponent's front row." }])).toBe(false)
  })
})

describe('nível do Main', () => {
  const raw = (type: string, i: number) => ({ id: `${type}-${i}`, name: `${type} ${i}`, type, variants: { base: { description: 'causes Knockdown', causesList: ['Knockdown'], chasesList: type === 'Chase' ? ['Knockdown'] : [] } } })
  const skills = ['Mystery', 'Standard', 'Chase', 'Passive 1', 'Passive 2'].flatMap(type => [1, 2, 3, 4].map(i => raw(type, i)))
  const main = toUnit({ slug: 'm', name: 'M', isMainCharacter: true, skills })
  const names = (level: number | null, mainSkills = {}) => {
    const u = onlyUnlocked(main, { mainLevel: level, mainSkills })
    return [...u.skills, ...u.passives].map(s => s.id)
  }
  it('libera cada habilidade no nível certo', () => {
    expect(names(1)).toEqual(['Mystery-1', 'Standard-1'])
    expect(names(71)).not.toContain('Mystery-4')
    expect(names(72)).toContain('Mystery-4')
    expect(names(76)).toHaveLength(20)
    expect(names(null)).toHaveLength(20)
  })
  it('a correção manual vale mais que o nível', () => {
    expect(names(1, { 'Chase-4': true, 'Mystery-1': false })).toEqual(['Standard-1', 'Chase-4'])
  })
  it('sem nível quando a linha não tem 4 habilidades, e só no Main', () => {
    expect(toUnit({ slug: 'm', name: 'M', isMainCharacter: true, skills: skills.slice(0, 3) }).skills[0].unlockLevel).toBeUndefined()
    expect(toUnit({ slug: 'n', name: 'N', skills }).skills[0].unlockLevel).toBeUndefined()
  })
  it('o time nunca pede habilidade bloqueada, mesmo sem nenhuma liberada', () => {
    const three = ['a', 'b', 'c'].map(s => unit(s, [skill(s, 'Mystery', [], ['Knockdown'])]))
    const run = (p: { mainLevel: number | null; mainSkills: Record<string, boolean> }) => optimize({ ...chaseMode, main: onlyUnlocked(main, p), ninjas: three, required: [], forbidden: [], allowSameCharacter: false, summons: [] }).results
    expect(run({ mainLevel: 1, mainSkills: {} })[0].loadout.map(l => l.skill.id)).toEqual(['Mystery-1', 'Standard-1'])
    expect(run({ mainLevel: 1, mainSkills: { 'Mystery-1': false, 'Standard-1': false } })[0].loadout).toEqual([])
  })
})

describe('recomendações pelo ranking', () => {
  it('junta escalações iguais em qualquer ordem', () => {
    const u = (teams: string[][]) => ({ total: 0, positions: [], teams })
    expect(countTeams([u([['a1', 'b1', 'c1', 'fogo'], ['b1', 'a1', 'fogo', 'c1']]), undefined, u([['a1', 'b1', 'c1', 'agua']])]).map(t => t.uses)).toEqual([2, 1])
  })
  it('mostra primeiro o que falta menos, e ignora quem está longe', () => {
    const teams = [{ units: ['a1', 'b1', 'c1', 'fogo'], uses: 9 }, { units: ['a1', 'b1', 'd1', 'agua'], uses: 2 }, { units: ['c1', 'e1', 'd1', 'agua'], uses: 5 }]
    const near = nearTeams(teams, { a1: 5, d1: 1 }, new Set(['fogo', 'agua']))
    expect(near.map(t => [t.main, t.missing])).toEqual([['agua', ['b1']], ['fogo', ['b1', 'c1']], ['agua', ['c1', 'e1']]])
  })
})
describe('ilusões', () => {
  const ninja = (slug: string, attack: number, type: string, description: string, cooldown?: number) => toUnit({ slug, name: slug, baseStats: { bodyAttack: attack },
    skills: [{ id: slug, name: slug, type, variants: { base: { description, cooldown, causesList: [] } } }] })
  const kinds = (u: Unit) => Object.fromEntries(u.skills[0].effects.map(e => [e.kind, e.amount]))
  it('dano da esotérica cai com a recarga, e cura não conta como dano', () => {
    expect(kinds(ninja('x', 1000, 'Mystery', 'Causes damage to the selected unit.', 2)).mystery).toBe(0.5)
    expect(kinds(ninja('x', 1000, 'Mystery', 'Heals all units in your lineup.', 2)).mystery).toBeUndefined()
    expect(kinds(ninja('x', 1000, 'Standard', 'Attacks the unit in the front row.')).standard).toBe(1)
  })
  it('lê redução de recarga, mas não a causada no adversário', () => {
    const cut = (s: string) => effectsFrom(s, [], 'Passive').some(e => e.kind === 'cooldownCut')
    expect(cut('Whenever he suffers damage, recovers 5% HP and reduces his Mystery Cooldown by 1.')).toBe(true)
    expect(cut('The selected unit will additionally have their Mystery Cooldown increased by 1.')).toBe(false)
    expect(cut("Causes Interruption and locks that unit's Mystery Cooldown to 1.")).toBe(false)
  })
})

it('a invocação fica sempre com o Main', () => {
  const pet = { slug: 'pet', name: 'pet', skill: skill('pet', 'Chase', ['Knockdown'], ['Repulse']) }
  const main = unit('main', [skill('soco', 'Standard', [], [])], { isMain: true })
  const others = ['a', 'b', 'c'].map(x => unit(x, [skill(x, 'Mystery', [], ['Knockdown'])]))
  for (const m of MODES) {
    const { units } = optimize({ main, ninjas: others, required: [], forbidden: [], allowSameCharacter: false, summons: [pet], mode: m.id, weights: m.weights }).results[0]
    expect(units.filter(u => u.summon).map(u => u.slug)).toEqual(['main'])
  }
})

it('o site só aceita o arquivo gerado pelo app', () => {
  const good = { montador: 1, date: '', index: [{ slug: 'a' }], ninjas: {}, summons: [], usage: { ranking: null, ninjas: {} }, collection: { owned: {} } }
  expect(readPack(JSON.stringify(good)).index).toHaveLength(1)
  for (const bad of ['', '{}', 'null', JSON.stringify({ ...good, montador: 2 }), JSON.stringify({ ...good, ninjas: [] }), JSON.stringify({ main: 'x', owned: {} })])
    expect(() => readPack(bad)).toThrow(/não é o arquivo do site/)
})
