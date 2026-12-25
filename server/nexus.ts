/** Leitura das páginas públicas do Naruto Online Nexus, uma por vez, com cache em /data. */
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { IndexEntry, Ranking, Usage } from '../src/engine/types.ts'

const BASE = 'https://www.narutoonlinenexus.com'
const ASSETS = 'https://assets.narutoonlinenexus.com/'
/** MONTADOR_DADOS permite testar sem tocar na sua coleção. */
const DATA = process.env.MONTADOR_DADOS ?? path.resolve(import.meta.dirname, '../data')
const PAUSE_MS = 1500
export const INDEX_FILE = path.join(DATA, 'index.json')
const SUMMONS_FILE = path.join(DATA, 'invocacoes.json')
export const COLLECTION_FILE = path.join(DATA, 'colecao.json')
const ninjaFile = (slug: string) => path.join(DATA, 'ninjas', `${slug}.json`)

let queue: Promise<unknown> = Promise.resolve()
/** Fila única: nunca há duas requisições ao mesmo tempo. */
function get(url: string): Promise<string> {
  const job = queue.then(async () => {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
    const body = await res.text()
    await new Promise(r => setTimeout(r, PAUSE_MS))
    if (!res.ok) throw Object.assign(new Error(`O site respondeu ${res.status} em ${url}`), { status: res.status })
    return body
  })
  queue = job.catch(() => {})
  return job
}

export function parseIndex(raw: unknown): IndexEntry[] {
  if (!Array.isArray(raw) || raw.length < 100 || raw.some(n => !n.slug || !n.name || !n.element || !n.portraitImage))
    throw new Error('O formato do índice mudou; os dados antigos foram mantidos.')
  return raw.map(n => ({
    slug: n.slug, name: n.name, element: n.element, role: n.role, isMain: !!n.isMainCharacter, image: n.portraitImage,
    stars: [...new Set<number>((n.kitStages ?? []).flatMap((k: any) => k.starRanks))].sort((a, b) => a - b),
  }))
}

/** Junta os dados embutidos na página. */
function pageText(html: string): string {
  let text = ''
  for (const m of html.matchAll(/self\.__next_f\.push\((\[.*?\])\)<\/script>/gs)) {
    const chunk = JSON.parse(m[1])
    if (typeof chunk[1] === 'string') text += chunk[1]
  }
  return text
}
/** Lê o valor JSON que vem logo depois de `key`; undefined se não existir. */
function valueAfter(text: string, key: string): any {
  const at = text.indexOf(key)
  if (at < 0) return undefined
  const start = at + key.length
  let depth = 0, quoted = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false }
    else if (c === '"') quoted = true
    else if (c === '{' || c === '[') depth++
    else if ((c === '}' || c === ']') && --depth === 0) return JSON.parse(text.slice(start, i + 1))
  }
}

export function parseSummons(html: string): any[] {
  const list = valueAfter(pageText(html), '{"summons":')
  if (!Array.isArray(list) || list.length < 30 || list.some(s => !s.slug || !s.name || !s.skillName || !s.description || !s.portraitImage))
    throw new Error('O formato da página de invocações mudou; nada foi gravado.')
  return list.map(({ id, slug, name, skillName, description, portraitImage }) => ({ id, slug, name, skillName, description, image: portraitImage }))
}

/** Extrai o objeto do ninja embutido na página. */
export function parseNinja(html: string, slug: string): any {
  const changed = () => new Error(`O formato da página de "${slug}" mudou; nada foi gravado.`)
  const ninja = valueAfter(pageText(html), '{"ninja":')
  if (!ninja?.skills) throw changed()
  const kits = [ninja.skills, ...(ninja.kitStages ?? []).map((k: any) => k.skills)]
  const ok = ninja.slug === slug && kits.every(k => Array.isArray(k) && k.length &&
    k.every((s: any) => s.type && Array.isArray(s.variants?.[s.activeVariant ?? 'base']?.causesList)))
  if (!ok) throw changed()
  return ninja
}

/** Mais usados em cada posição, da página Popular Picks. */
export function parseRanking(html: string): Ranking {
  const text = pageText(html)
  const list = valueAfter(text, '"byPosition":')
  if (!Array.isArray(list) || list.length !== 4 || list.some((p, i) => p.pos !== i + 1 || !p.ninjas?.length || !p.ninjas[0].slug))
    throw new Error('O formato da página de mais usados mudou; nada foi gravado.')
  const plain = html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ')
  return {
    date: plain.match(/updated\s+(\w+ \d+, \d{4})/)?.[1] ?? '',
    players: list[0].totalPlayers,
    positions: list.map(p => p.ninjas.map((n: any) => ({ slug: n.slug, name: n.name, isMain: !!n.isMainCharacter, count: n.count, rate: n.pickRate }))),
  }
}

/** Conta em que posição o ninja aparece e guarda os times. Nomes de jogadores e guildas são descartados aqui. */
export function parseUsage(html: string, slug: string): Usage {
  const data = valueAfter(pageText(html), '{"data":')
  if (data?.slug !== slug || !Array.isArray(data.usages) || typeof data.totalUsages !== 'number')
    throw new Error(`O formato da página de uso de "${slug}" mudou; nada foi gravado.`)
  const positions = [0, 0, 0, 0]
  const teams: string[][] = []
  for (const u of data.usages) {
    const four = [1, 2, 3, 4].map(p => u.formation.find((f: any) => f.pos === p)?.slug)
    if (four.every(s => typeof s === 'string')) teams.push(four)
    const pos = u.formation.find((f: any) => f.slug === slug)?.pos
    if (pos >= 1 && pos <= 4) positions[pos - 1]++
  }
  return { total: data.totalUsages, positions, teams }
}

const DAY = 86_400_000
/** Verdadeiro se o arquivo existe e foi baixado há menos de `days` dias. */
const fresh = async (file: string, days: number) => existsSync(file) && Date.now() - (await stat(file)).mtimeMs < days * DAY

const json = async (file: string) => JSON.parse(await readFile(file, 'utf8'))

export async function downloadIndex() {
  const entries = parseIndex(JSON.parse(await get(`${BASE}/data/combo-simulator-picker.json`)))
  await mkdir(DATA, { recursive: true })
  await writeFile(INDEX_FILE, JSON.stringify(entries))
  return entries
}

export async function readIndex(): Promise<IndexEntry[]> {
  if (existsSync(INDEX_FILE)) {
    const saved = await json(INDEX_FILE)
    if (saved[0]?.image) return saved // índices da primeira versão não tinham imagem
  }
  return downloadIndex()
}

export async function downloadSummons() {
  const list = parseSummons(await get(`${BASE}/summons`))
  await mkdir(DATA, { recursive: true })
  await writeFile(SUMMONS_FILE, JSON.stringify(list))
  return list
}
export async function readSummons(): Promise<any[]> {
  return existsSync(SUMMONS_FILE) ? json(SUMMONS_FILE) : downloadSummons()
}

let imageQueue: Promise<unknown> = Promise.resolve()
/** Imagem do ninja, da invocação ou da habilidade (pelo número do ícone): do cache, ou baixada uma única vez, uma por vez. */
export async function readImage(kind: string, slug: string): Promise<Buffer | null> {
  const list: { slug: string; image: string }[] = kind === 'ninja' ? await readIndex() : kind === 'invocacao' ? await readSummons() : []
  const item = kind === 'habilidade' && /^\d+$/.test(slug)
    ? { slug, image: `assets/game-native/skill-icons/${slug}.png` } : list.find(x => x.slug === slug)
  if (!item) return null
  const file = path.join(DATA, 'imagens', `${kind}-${item.slug}.png`)
  const job = imageQueue.then(async () => {
    if (existsSync(file)) return readFile(file)
    const url = new URL(item.image, ASSETS)
    if (url.origin + '/' !== ASSETS) return null
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, bytes)
    await new Promise(r => setTimeout(r, 100))
    return bytes
  })
  imageQueue = job.catch(() => {})
  return job
}

export async function downloadNinja(slug: string, force = false) {
  if (!(await readIndex()).some(n => n.slug === slug)) throw new Error('Ninja desconhecido.')
  if (!force && existsSync(ninjaFile(slug))) return json(ninjaFile(slug))
  const ninja = parseNinja(await get(`${BASE}/ninjas/${slug}`), slug)
  await mkdir(path.join(DATA, 'ninjas'), { recursive: true })
  await writeFile(ninjaFile(slug), JSON.stringify(ninja))
  return ninja
}

const RANKING_FILE = path.join(DATA, 'mais-usados.json')
export async function downloadRanking(): Promise<Ranking> {
  const ranking = parseRanking(await get(`${BASE}/leaderboards/meta`))
  await mkdir(DATA, { recursive: true })
  await writeFile(RANKING_FILE, JSON.stringify(ranking))
  return ranking
}
export async function downloadUsage(slug: string, withTeams = false, force = false): Promise<Usage> {
  if (!(await readIndex()).some(n => n.slug === slug)) throw new Error('Ninja desconhecido.')
  const file = path.join(DATA, 'uso', `${slug}.json`)
  if (!force && existsSync(file)) {
    const saved: Usage = await json(file)
    if (!withTeams || (saved.teams && await fresh(file, 7))) return saved
  }
  let usage: Usage
  try {
    usage = parseUsage(await get(`${BASE}/leaderboards/meta/ninja/${slug}`), slug)
  } catch (err) {
    if ((err as { status?: number }).status !== 404) {
      if (existsSync(file)) return json(file) // sem internet: fica o que já tinha
      throw err
    }
    usage = { total: 0, positions: [0, 0, 0, 0], teams: [] } // sem página: ninguém do topo usa
  }
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(usage))
  return usage
}
/** O ranking se renova sozinho uma vez por dia; se falhar, fica o anterior. */
async function readRanking(): Promise<Ranking> {
  if (await fresh(RANKING_FILE, 1)) return json(RANKING_FILE)
  return downloadRanking().catch(err => { if (existsSync(RANKING_FILE)) return json(RANKING_FILE); throw err })
}
export async function readUsage(): Promise<{ ranking: Ranking; ninjas: Record<string, Usage> }> {
  return { ranking: await readRanking(), ninjas: await readFolder('uso') }
}

export const readDetails = () => readFolder('ninjas')
async function readFolder(name: string): Promise<Record<string, any>> {
  const dir = path.join(DATA, name)
  const files = existsSync(dir) ? (await readdir(dir)).filter(f => f.endsWith('.json')) : []
  return Object.fromEntries(await Promise.all(files.map(async f => [f.slice(0, -5), await json(path.join(dir, f))])))
}

export async function readCollection() {
  const empty = { main: null, mainLevel: null, mainSkills: {}, owned: {}, summons: [] }
  return existsSync(COLLECTION_FILE) ? { ...empty, ...(await json(COLLECTION_FILE)) } : empty
}
export async function writeCollection(c: unknown) {
  await mkdir(DATA, { recursive: true })
  await writeFile(COLLECTION_FILE, JSON.stringify(c, null, 2))
}
