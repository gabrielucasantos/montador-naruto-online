import type { Collection, IndexEntry } from './engine/types.ts'

/**
 * De onde o app lê e onde grava. No computador é o servidor local (/local, pasta data).
 * No site publicado não há servidor: os dados vêm de um arquivo que o jogador importa e ficam só no navegador dele.
 */
export const SITE = import.meta.env.MODE === 'site'
const ASSETS = 'https://assets.narutoonlinenexus.com/'

/** O arquivo gerado no computador para usar no site. */
export interface Pack {
  montador: 1
  date: string
  index: IndexEntry[]
  ninjas: Record<string, any>
  summons: any[]
  usage: { ranking: any; ninjas: Record<string, any> }
  collection: Collection
}

export function readPack(text: string): Pack {
  let p: any
  try { p = JSON.parse(text) } catch { p = null }
  const record = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x)
  if (p?.montador !== 1 || !Array.isArray(p.index) || !p.index.length || !Array.isArray(p.summons) || !record(p.ninjas) || !record(p.usage?.ninjas) || !record(p.collection?.owned))
    throw new Error('Esse não é o arquivo do site. Gere outro no app do computador, em "Gerar arquivo do site".')
  return p
}

async function server<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch('/local' + url, body === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error)
  return data
}

export async function makePack(): Promise<Pack> {
  const [index, ninjas, summons, usage, collection] = await Promise.all([
    server<IndexEntry[]>('/index'), server<Pack['ninjas']>('/ninjas'), server<any[]>('/invocacoes'), server<Pack['usage']>('/uso'), server<Collection>('/colecao')])
  return { montador: 1, date: new Date().toLocaleDateString('pt-BR'), index, ninjas, summons, usage, collection }
}

const db = () => new Promise<IDBDatabase>((resolve, reject) => {
  const open = indexedDB.open('montador', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('dados')
  open.onsuccess = () => resolve(open.result)
  open.onerror = () => reject(new Error('Este navegador não deixou guardar os dados. Saia da janela anônima e tente de novo.'))
})
async function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const base = await db()
  try {
    return await new Promise((resolve, reject) => {
      const tx = base.transaction('dados', mode)
      const req = work(tx.objectStore('dados'))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = tx.onabort = () => reject(new Error('O navegador não conseguiu guardar os dados. Pode faltar espaço.'))
    })
  } finally { base.close() }
}

let loaded: Promise<Pack | undefined> | undefined
export const pack = () => (loaded ??= store<Pack | undefined>('readonly', s => s.get('pacote')))
export async function savePack(p: Pack, withCollection: boolean) {
  await store('readwrite', s => { if (withCollection) s.put(p.collection, 'colecao'); return s.put(p, 'pacote') })
  loaded = undefined
}
export const savedCollection = () => store<Collection | undefined>('readonly', s => s.get('colecao'))

async function browser(url: string, body?: any): Promise<unknown> {
  if (url === '/colecao' && body) return store('readwrite', s => s.put(body, 'colecao'))
  const p = await pack()
  if (!p) throw new Error('Importe o arquivo do site primeiro.')
  if (url === '/index') return p.index
  if (url === '/ninjas') return p.ninjas
  if (url === '/invocacoes') return p.summons
  if (url === '/uso') return p.usage
  if (url === '/colecao') return (await savedCollection()) ?? p.collection
  if (url === '/baixar-uso') return p.usage.ninjas[body.slug] ?? { total: 0, positions: [0, 0, 0, 0], teams: [] }
  if (url === '/baixar' && p.ninjas[body.slug]) return p.ninjas[body.slug]
  throw new Error(`As habilidades de ${p.index.find(n => n.slug === body?.slug)?.name ?? 'um ninja'} não estão no arquivo importado. No computador, abra a ficha desse ninja uma vez e gere o arquivo de novo.`)
}

export const call = <T>(url: string, body?: unknown) => (SITE ? browser(url, body) as Promise<T> : server<T>(url, body))

let pictures = new Map<string, string>()
/** Prepara o endereço das imagens do site; só aceita as do Nexus. */
export async function loadPictures() {
  const p = SITE ? await pack() : undefined
  if (p) pictures = new Map([...p.index.map(n => ['ninja/' + n.slug, n.image] as const), ...p.summons.map(s => ['invocacao/' + s.slug, String(s.image)] as const)])
}
export function picture(kind: 'ninja' | 'invocacao' | 'habilidade', id: string): string | undefined {
  if (!SITE) return `/local/imagem/${kind}/${id}`
  const url = kind === 'habilidade' ? `assets/game-native/skill-icons/${id}.png` : pictures.get(`${kind}/${id}`)
  if (!url) return undefined
  const full = new URL(url, ASSETS) // no índice, o endereço do retrato vem sem o domínio
  return full.origin + '/' === ASSETS ? full.href : undefined
}
