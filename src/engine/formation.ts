import type { Formation, Skill } from './types.ts'

/**
 * As 9 células na ordem em que agem: coluna da frente de cima para baixo, depois a do meio, depois a de trás.
 * Célula = linha * 3 + coluna, com a frente na coluna 2 (direita). A posição 1 do jogo é CELLS[0].
 */
export const CELLS = [2, 5, 8, 1, 4, 7, 0, 3, 6]
const column = (cell: number) => cell % 3
const line = (cell: number) => Math.floor(cell / 3)

export interface Fighter { name: string; toughness: number; heals: boolean; needsFront: boolean }

/** Provocação e guarda: o texto diz que só valem com o ninja na linha da frente. */
export const needsFront = (skills: Pick<Skill, 'desc'>[]) => skills.some(s => /\bstand(s|ing)? in the front row/i.test(s.desc))

/** Todas as escolhas de 4 células que mantêm a ordem de ação: 126. */
const LAYOUTS: number[][] = []
for (let a = 0; a < 9; a++) for (let b = a + 1; b < 9; b++) for (let c = b + 1; c < 9; c++) for (let d = c + 1; d < 9; d++)
  if (a < 3) LAYOUTS.push([a, b, c, d].map(i => CELLS[i])) // sempre alguém na frente

const pairs = (cells: number[], test: (a: number, b: number) => boolean) =>
  cells.reduce((n, a, i) => n + cells.slice(i + 1).filter(b => test(a, b)).length, 0)

/**
 * Coluna ideal de cada um, de 0 (trás) a 2 (frente), pela resistência comparada à do resto do time.
 * Junta o valor e a colocação, para um único ninja muito resistente não mandar todos os outros para trás.
 */
function idealColumns(team: Fighter[]): number[] {
  const all = team.map(f => f.toughness)
  const min = Math.min(...all), range = Math.max(...all) - min
  return team.map(f => {
    const below = all.filter(x => x < f.toughness).length, tied = all.filter(x => x === f.toughness).length - 1
    const place = (below + tied / 2) / (team.length - 1)
    return Math.max(0, (range ? (f.toughness - min) / range : 0.5) + place - (f.heals ? 0.5 : 0))
  })
}

/** Perde ponto quem fica longe da coluna ideal; ganha quem só funciona na frente e está lá. */
const protection = (cells: number[], team: Fighter[], ideal: number[]) => team.reduce((t, f, i) =>
  t - (column(cells[i]) - ideal[i]) ** 2 + (f.needsFront && column(cells[i]) === 2 ? 5 : 0), 0)

/** Repelimento fere quem está atrás na mesma linha: pesa mais quanto mais frágil for esse ninja. */
const collateral = (cells: number[], ideal: number[]) => cells.reduce((t, a) =>
  t + cells.reduce((n, b, i) => n + (line(a) === line(b) && column(b) < column(a) ? 1.2 - ideal[i] / 2 : 0), 0), 0)

const STYLES: { name: string; why: string; value: (m: { safe: number; behind: number; touching: number; front: number }) => number }[] = [
  { name: 'Equilibrada', why: 'Procura deixar os resistentes na frente e os frágeis atrás, sem mudar a ordem de ação. O Repelimento fere quem está atrás na mesma linha, então ali fica quem aguenta mais.',
    value: m => m.safe - m.behind - m.touching },
  { name: 'Espalhada', why: 'Deixa os ninjas o mais longe possível uns dos outros, contra golpes que também ferem os vizinhos.',
    value: m => 0.3 * m.safe - 1.5 * m.behind - 1.5 * m.touching },
  { name: 'Um na frente', why: 'Só o primeiro fica exposto aos ataques contra a linha da frente. Bom quando ele aguenta bem.',
    value: m => m.safe - 0.5 * m.behind - 0.3 * m.touching - 4 * Math.abs(m.front - 1) },
  { name: 'Frente cheia', why: 'Três dividem os ataques de alvo único, mas golpes na linha da frente inteira acertam os três.',
    value: m => m.safe - m.behind - 0.3 * m.touching - 4 * Math.abs(m.front - 3) },
]

/** Formações para um time já na ordem de ação; a primeira é a recomendada. Nenhuma muda a corrente. */
export function formations(team: Fighter[]): Formation[] {
  const out: Formation[] = []
  const ideal = idealColumns(team)
  for (const { name, why, value } of STYLES) {
    let best = LAYOUTS[0], top = -Infinity
    for (const cells of LAYOUTS) {
      const v = value({
        safe: protection(cells, team, ideal), behind: collateral(cells, ideal),
        touching: pairs(cells, (a, b) => Math.abs(line(a) - line(b)) <= 1 && Math.abs(column(a) - column(b)) <= 1),
        front: cells.filter(c => column(c) === 2).length,
      })
      if (v > top + 1e-9) { top = v; best = cells }
    }
    if (out.some(f => f.cells.join() === best.join())) continue
    const notes = team.flatMap((f, i) => !f.needsFront ? [] : column(best[i]) === 2
      ? [`${f.name} tem uma habilidade que só funciona na linha da frente.`]
      : [`${f.name} tem uma habilidade que só funciona na linha da frente, e nesta formação ela não ativa.`])
    // A ordem de ação manda: às vezes o mais frágil precisa agir primeiro e acaba na frente.
    const weakest = team.reduce((a, f, i) => (f.toughness < team[a].toughness ? i : a), 0)
    if (column(best[weakest]) === 2 && !team[weakest].needsFront && team.some(f => f.toughness > team[weakest].toughness))
      notes.push(`${team[weakest].name} é o menos resistente do time, mas fica na frente para manter a ordem de ação.`)
    out.push({ name, why, cells: best, notes })
  }
  return out
}
