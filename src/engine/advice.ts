import type { Collection, TopTeam, Usage } from './types.ts'

const key = (team: string[]) => [...team].sort().join()

/** Junta as escalações iguais. Use só as páginas dos Mains: todo time tem um Main, então nada é contado duas vezes. */
export function countTeams(mains: (Usage | undefined)[]): TopTeam[] {
  const all = new Map<string, TopTeam>()
  for (const u of mains) for (const units of u?.teams ?? []) {
    const team = all.get(key(units))
    if (team) team.uses++
    else all.set(key(units), { units, uses: 1 })
  }
  return [...all.values()].sort((a, b) => b.uses - a.uses)
}

export interface NearTeam extends TopTeam { missing: string[]; main: string }
/** Times do topo que faltam no máximo 2 ninjas para o jogador montar. */
export function nearTeams(teams: TopTeam[], owned: Collection['owned'], mains: Set<string>): NearTeam[] {
  return teams.flatMap(t => {
    const main = t.units.find(s => mains.has(s))
    const missing = t.units.filter(s => !mains.has(s) && !(s in owned))
    return main && missing.length <= 2 ? [{ ...t, main, missing }] : []
  }).sort((a, b) => a.missing.length - b.missing.length || b.uses - a.uses)
}
