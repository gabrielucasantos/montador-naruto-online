import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { toUnit } from './engine/normalize.ts'
import { call, loadPictures, makePack, pack, picture, readPack, savedCollection, savePack, SITE } from './api.ts'
import { Advice } from './Advice.tsx'
import { CELLS } from './engine/formation.ts'
import type { Outcome, Request } from './engine/optimizer.ts'
import { METRICS, modeById, MODES } from './engine/modes.ts'
import { byLevel, hasSkill, inRow, onlyUnlocked, ROWS } from './engine/talents.ts'
import { canChase, toSummon } from './engine/summons.ts'
import type { Collection, IndexEntry, Metric, ModeId, Ranking, Result, Skill, Summon, Unit, Usage } from './engine/types.ts'
import { MOVES, t } from './labels.ts'

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** O que qualquer retrato precisa: a cor do elemento e abrir a ficha do ninja. */
const Ninjadex = createContext<{ element: (slug: string) => string | undefined; show: (slug: string) => void }>({ element: () => undefined, show: () => {} })

function Picture({ kind, id, name, element }: { kind: 'ninja' | 'invocacao' | 'habilidade'; id?: string; name: string; element?: string }) {
  const [failed, setFailed] = useState(false)
  const src = id && picture(kind, id)
  return (
    <span className="face" data-kind={kind} data-element={element} aria-hidden="true">
      {failed || !src ? name[0] : <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />}
    </span>
  )
}
export const useNinjadex = () => useContext(Ninjadex)

export function Face({ kind, slug, name }: { kind: 'ninja' | 'invocacao'; slug: string; name: string }) {
  const { element } = useContext(Ninjadex)
  return <Picture kind={kind} id={slug} name={name} element={kind === 'ninja' ? element(slug) : undefined} />
}
const SkillIcon = ({ skill }: { skill: Skill }) => <Picture key={skill.icon} kind="habilidade" id={skill.icon} name={skill.name} />

/** Ficha do ninja com a imagem e o texto de cada habilidade. */
function Sheet({ entry, raw, stars, onLoad, close }: {
  entry: IndexEntry; raw: any; stars?: number; onLoad: (raw: any) => void; close: () => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    box.current!.showModal()
    if (!raw) call('/baixar', { slug: entry.slug }).then(onLoad).catch(e => setError(message(e)))
  }, [])
  const unit = raw && toUnit(raw, stars)
  return (
    <dialog className="sheet" ref={box} aria-label={`Habilidades de ${entry.name}`} onClose={close} onClick={e => { if (e.target === box.current) box.current!.close() }}>
      <div className="sheet-body">
        <div className="sheet-top">
          <Face kind="ninja" slug={entry.slug} name={entry.name} />
          <div><h2>{entry.name}</h2><p className="muted">{t(entry.element)} · {t(entry.role)}{stars && ` · ${stars}★`}</p></div>
          <button onClick={() => box.current!.close()}>Fechar</button>
        </div>
        {error && <p role="alert">Não foi possível baixar as habilidades: {error}</p>}
        {!unit && !error && <p>Baixando as habilidades…</p>}
        {unit && (['Mystery', 'Standard', 'Chase', 'Passive'] as const).map(type => {
          const list = [...unit.skills, ...unit.passives].filter(s => s.type === type)
          return list.length > 0 && <section key={type}><h3>{t(type)}</h3>
            <ul>{list.map(s => (
              <li key={s.id}><SkillIcon skill={s} />
                <div><b>{s.name}</b><small> {[s.unlockLevel && `nível ${s.unlockLevel}`, s.chakra && `${s.chakra} de chakra`, s.cooldown && `recarga ${s.cooldown}`].filter(Boolean).join(' · ')}</small>
                  <Flow skill={s} />
                  <p lang="en">{s.desc}</p></div></li>
            ))}</ul></section>
        })}
      </div>
    </dialog>
  )
}

/** O que aciona a habilidade e o que ela deixa no alvo. */
function Flow({ skill: s }: { skill: Skill }) {
  if (!s.chases.length && !s.comboTriggers.length && !s.causes.length) return null
  return (
    <span className="flow">
      {s.chases.map(c => <State key={c} name={c} />)}
      {s.comboTriggers.map(n => <State key={n} name={`${n} Combo`} />)}
      {s.causes.length > 0 && <> → {s.causes.map(c => <State key={c} name={c} />)}</>}
      {s.maxUses > 1 && <small> {s.maxUses}x</small>}
    </span>
  )
}

export function App() {
  const [index, setIndex] = useState<IndexEntry[]>([])
  const [details, setDetails] = useState<Record<string, any>>({})
  const [summons, setSummons] = useState<Summon[]>([])
  const [usage, setUsage] = useState<{ ranking: Ranking | null; ninjas: Record<string, Usage> }>({ ranking: null, ninjas: {} })
  const [collection, setCollection] = useState<Collection | null>(null)
  const [tab, setTab] = useState<'ninjas' | 'invocacoes' | 'montador' | 'evoluir' | 'usados'>('ninjas')
  const [error, setError] = useState('')
  const [empty, setEmpty] = useState(false)
  const [sheet, setSheet] = useState<string | null>(null)
  const bySlug = useMemo(() => new Map(index.map(n => [n.slug, n])), [index])
  const dex = useMemo(() => ({ element: (slug: string) => bySlug.get(slug)?.element, show: setSheet }), [bySlug])
  const entry = sheet && bySlug.get(sheet)

  const load = async () => {
    if (SITE && !(await pack())) return setEmpty(true)
    await loadPictures()
    const main = Promise.all([call<IndexEntry[]>('/index'), call<Record<string, any>>('/ninjas'), call<Collection>('/colecao'), call<any[]>('/invocacoes')])
      .then(([i, d, c, s]) => { setSummons(s.map(toSummon)); setIndex(i); setDetails(d); setCollection(c); setEmpty(false); setError('') })
    // Sem estes dados o app continua funcionando, só sem a prioridade dos melhores jogadores.
    call<{ ranking: Ranking; ninjas: Record<string, Usage> }>('/uso').then(setUsage).catch(() => {})
    return main
  }
  useEffect(() => { load().catch(e => setError(message(e))) }, [])

  const saving = useRef<Promise<unknown>>(Promise.resolve())
  const save = (c: Collection) => {
    setCollection(c)
    // Uma gravação por vez, para a última mudança sempre ser a que fica no arquivo.
    saving.current = saving.current.then(() => call('/colecao', c)).then(() => setError('')).catch(e => setError(`A coleção não foi salva: ${message(e)}`))
  }

  return (
    <Ninjadex value={dex}>
      <header>
        <h1>Montador de times</h1>
        <nav>
          <button aria-current={tab === 'ninjas'} onClick={() => setTab('ninjas')}>Meus ninjas</button>
          <button aria-current={tab === 'invocacoes'} onClick={() => setTab('invocacoes')}>Minhas invocações</button>
          <button aria-current={tab === 'montador'} onClick={() => setTab('montador')}>Montador</button>
          <button aria-current={tab === 'evoluir'} onClick={() => setTab('evoluir')}>Evoluir</button>
          <button aria-current={tab === 'usados'} onClick={() => setTab('usados')}>Mais usados</button>
        </nav>
        {collection && <Transfer index={index} summons={summons} collection={collection} save={save} setError={setError} reload={load} />}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {empty ? <Welcome setError={setError} done={load} /> : !collection ? !error && <main><p>Carregando os dados…</p></main> : (
        <>
          <main hidden={tab !== 'ninjas'}>
            <Ninjas index={index} collection={collection} save={save} />
          </main>
          <main hidden={tab !== 'invocacoes'}>
            <Summons summons={summons} collection={collection} save={save} />
          </main>
          <main hidden={tab !== 'montador'}>
            <Builder index={index} summons={summons} usage={usage.ninjas} setUsage={(slug, u) => setUsage(x => ({ ...x, ninjas: { ...x.ninjas, [slug]: u } }))} details={details} setDetails={setDetails} collection={collection} save={save} />
          </main>
          <main hidden={tab !== 'evoluir'}>
            <Advice index={index} summons={summons} collection={collection} details={details} setDetails={setDetails}
              usage={usage.ninjas} ranking={usage.ranking}
              onUsage={all => setUsage(x => ({ ...x, ninjas: { ...x.ninjas, ...all } }))} />
          </main>
          <main hidden={tab !== 'usados'}><TopPicks ranking={usage.ranking} collection={collection} /></main>
        </>
      )}
      {entry && <Sheet key={entry.slug} entry={entry} raw={details[entry.slug]} stars={collection?.owned[entry.slug]}
        onLoad={raw => setDetails(d => ({ ...d, [entry.slug]: raw }))} close={() => setSheet(null)} />}
    </Ninjadex>
  )
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Site: lê o arquivo gerado no computador e guarda neste navegador. */
function PackInput({ label, setError, done }: { label: string; setError: (s: string) => void; done: () => Promise<unknown> }) {
  const read = async (file?: File) => {
    if (!file) return
    try {
      const p = readPack(await file.text())
      const mine = await savedCollection()
      const same = mine && JSON.stringify(mine) === JSON.stringify(p.collection)
      await savePack(p, !mine || (!same && confirm(`Trocar também a sua coleção pela do arquivo, com ${Object.keys(p.collection.owned).length} ninjas? Em Cancelar, só os dados do jogo são atualizados.`)))
      await done()
    } catch (e) { setError(message(e)) }
  }
  return <label className="button">{label}<input type="file" accept="application/json,.json" onChange={e => { read(e.target.files?.[0]); e.target.value = '' }} /></label>
}

/** Primeira visita ao site: ainda não há dados neste navegador. */
function Welcome({ setError, done }: { setError: (s: string) => void; done: () => Promise<unknown> }) {
  return (
    <main className="welcome">
      <section className="panel">
        <h2>Traga os seus dados para este aparelho</h2>
        <p>Este site não guarda nem publica dados do jogo. Eles vêm de um arquivo gerado no app do seu computador:</p>
        <ol>
          <li>No computador, abra o app e clique em <b>Gerar arquivo do site</b>.</li>
          <li>Se for usar no celular, envie o arquivo <b>dados-do-site.json</b> para ele.</li>
          <li>Escolha o arquivo aqui embaixo. Só é preciso fazer isso uma vez por aparelho.</li>
        </ol>
        <PackInput label="Escolher arquivo" setError={setError} done={done} />
        <p className="muted">Os dados e a sua coleção ficam só neste navegador. As imagens são carregadas do Naruto Online Nexus. Ainda não tem o app? Veja como instalar no <a href="https://github.com/gabrielucasantos/montador-naruto-online#readme">GitHub</a>.</p>
      </section>
      <p className="muted">Projeto de fã, sem ligação com a Bandai Namco, a Tencent ou a Oasis Games.</p>
    </main>
  )
}

/** Exporta e importa a coleção inteira: Main (com nível e habilidades), ninjas com estrelas e invocações. */
function Transfer({ index, summons, collection, save, setError, reload }: {
  index: IndexEntry[]; summons: Summon[]; collection: Collection; save: (c: Collection) => void; setError: (s: string) => void; reload: () => Promise<unknown>
}) {
  const exportFile = () => download('minha-colecao.json', JSON.stringify(collection, null, 2))
  const importFile = async (file?: File) => {
    if (!file) return
    try {
      const c = JSON.parse(await file.text())
      const known = new Set(index.map(n => n.slug))
      if (!c.owned || typeof c.owned !== 'object') throw new Error()
      const entries = Object.entries(c.owned).filter(([s, v]) => known.has(s) && Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 5)
      // Arquivos antigos não têm invocações: mantém as atuais.
      const pets = Array.isArray(c.summons) ? summons.map(s => s.slug).filter(s => c.summons.includes(s)) : collection.summons
      // O mesmo vale para o nível e as habilidades do Main.
      const mainLevel = Number.isInteger(c.mainLevel) && c.mainLevel >= 1 ? c.mainLevel : collection.mainLevel
      const mainSkills = c.mainSkills && typeof c.mainSkills === 'object'
        ? Object.fromEntries(Object.entries(c.mainSkills).filter(([, v]) => typeof v === 'boolean')) as Record<string, boolean> : collection.mainSkills
      if (!confirm(`Substituir a coleção atual? Ela ficará com ${entries.length} ninjas e ${pets.length} invocações.`)) return
      save({ main: known.has(c.main) ? c.main : null, mainLevel, mainSkills, owned: Object.fromEntries(entries) as Record<string, number>, summons: pets })
    } catch { setError('Esse arquivo não é uma coleção exportada pelo app.') }
  }

  return (
    <div className="transfer">
      <button title="Main, ninjas e invocações em um só arquivo" onClick={exportFile}>Exportar tudo</button>
      <label className="button">Importar tudo
        <input type="file" accept="application/json" onChange={e => { importFile(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      {SITE ? <PackInput label="Atualizar dados" setError={setError} done={reload} />
        : <button title="Para usar no site publicado, no celular ou em outro computador" onClick={() => makePack().then(p => download('dados-do-site.json', JSON.stringify(p))).catch(e => setError(message(e)))}>Gerar arquivo do site</button>}
    </div>
  )
}

function Ninjas({ index, collection, save }: { index: IndexEntry[]; collection: Collection; save: (c: Collection) => void }) {
  const [search, setSearch] = useState('')
  const [element, setElement] = useState('')
  const [role, setRole] = useState('')
  const [mine, setMine] = useState(false)
  const { owned } = collection
  const { show } = useContext(Ninjadex)
  const list = index.filter(n => !n.isMain && fold(n.name).includes(fold(search)) &&
    (!element || n.element === element) && (!role || n.role === role) && (!mine || n.slug in owned))

  const set = (slug: string, stars: number | null) => {
    const next = { ...owned }
    if (stars === null) delete next[slug]
    else next[slug] = stars
    save({ ...collection, owned: next })
  }

  return (
    <>
      <div className="bar">
        <input type="search" aria-label="Buscar ninja" placeholder="Buscar ninja" value={search} onChange={e => setSearch(e.target.value)} />
        <select aria-label="Elemento" value={element} onChange={e => setElement(e.target.value)}>
          <option value="">Todos os elementos</option>
          {['Fire', 'Water', 'Wind', 'Lightning', 'Earth'].map(x => <option key={x} value={x}>{t(x)}</option>)}
        </select>
        <select aria-label="Função" value={role} onChange={e => setRole(e.target.value)}>
          <option value="">Todas as funções</option>
          {['Damage', 'Tank', 'Support', 'Control'].map(x => <option key={x} value={x}>{t(x)}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} /> Só os meus</label>
      </div>
      <p className="muted">Você tem {Object.keys(owned).length} ninjas marcados. Mostrando {list.length}. Os nomes estão em inglês, como na fonte.</p>
      <ul className="ninjas">
        {list.map(n => (
          <li key={n.slug} data-owned={n.slug in owned}>
            <label>
              <input type="checkbox" checked={n.slug in owned} onChange={e => set(n.slug, e.target.checked ? 5 : null)} />
              <Face kind="ninja" slug={n.slug} name={n.name} />
              <span><b>{n.name}</b><small>{t(n.element)} · {t(n.role)}</small></span>
            </label>
            <div className="side">
            <button onClick={() => show(n.slug)} aria-label={`Ver habilidades de ${n.name}`}>Habilidades</button>
            {n.slug in owned && (
              <select aria-label={`Estrelas de ${n.name}`} value={owned[n.slug]} onChange={e => set(n.slug, Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map(s => <option key={s} value={s}>{s}★</option>)}
              </select>
            )}
            </div>
          </li>
        ))}
      </ul>
      {!list.length && <p>Nenhum ninja com esses filtros.</p>}
    </>
  )
}

function Summons({ summons, collection, save }: { summons: Summon[]; collection: Collection; save: (c: Collection) => void }) {
  const [search, setSearch] = useState('')
  const [trigger, setTrigger] = useState('')
  const [mine, setMine] = useState(false)
  const has = new Set(collection.summons)
  const list = summons.filter(s => fold(s.name).includes(fold(search)) && (!mine || has.has(s.slug)) &&
    (!trigger || (trigger === 'combo' ? s.skill.comboTriggers.length > 0 : s.skill.chases.includes(trigger))))
  const toggle = (slug: string, on: boolean) =>
    save({ ...collection, summons: on ? [...collection.summons, slug] : collection.summons.filter(s => s !== slug) })

  return (
    <>
      <div className="bar">
        <input type="search" aria-label="Buscar invocação" placeholder="Buscar invocação" value={search} onChange={e => setSearch(e.target.value)} />
        <select aria-label="O que persegue" value={trigger} onChange={e => setTrigger(e.target.value)}>
          <option value="">Persegue qualquer coisa</option>
          {MOVES.map(m => <option key={m} value={m}>Persegue {t(m)}</option>)}
          <option value="combo">Persegue combo</option>
        </select>
        <label className="check"><input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} /> Só as minhas</label>
      </div>
      <p className="muted">Você tem {has.size} invocações marcadas. Mostrando {list.length}. O Montador usa só as marcadas.</p>
      <ul className="ninjas">
        {list.map(s => (
          <li key={s.slug} data-owned={has.has(s.slug)} title={s.skill.desc}>
            <label>
              <input type="checkbox" checked={has.has(s.slug)} onChange={e => toggle(s.slug, e.target.checked)} />
              <Face kind="invocacao" slug={s.slug} name={s.name} />
              <span><b>{s.name}</b>
                {canChase(s) ? <Flow skill={s.skill} /> : <small>Efeito passivo, fora do cálculo</small>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {!list.length && <p>Nenhuma invocação com esses filtros.</p>}
    </>
  )
}

function TopPicks({ ranking, collection }: { ranking: Ranking | null; collection: Collection }) {
  if (!ranking) return <p>Os dados dos melhores jogadores ainda não foram baixados. Com internet, recarregue a página.</p>
  return (
    <>
      <p>Quem os 6 melhores jogadores de cada servidor colocam em cada posição. São {ranking.players.toLocaleString('pt-BR')} escalações{ranking.date && `, atualizadas pela fonte em ${ranking.date}`}.</p>
      <p className="muted">Os que você tem aparecem em verde. Uso alto não quer dizer que o ninja seja o mais forte: custo e disponibilidade também pesam.</p>
      <div className="picks">
        {ranking.positions.map((list, i) => (
          <section key={i}>
            <h2>{i + 1}ª posição</h2>
            <ol>{list.map(n => (
              <li key={n.slug} data-owned={n.slug in collection.owned || n.slug === collection.main}>
                <Face kind="ninja" slug={n.slug} name={n.name} /><span>{n.name}{n.isMain && <small> Main</small>}</span><b>{n.rate.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</b>
              </li>
            ))}</ol>
          </section>
        ))}
      </div>
    </>
  )
}

const METRIC = Object.fromEntries(METRICS) as Record<Metric, string>
export const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
type Rule = 'livre' | 'obrigatório' | 'proibido'
const NEXT: Record<Rule, Rule> = { livre: 'obrigatório', obrigatório: 'proibido', proibido: 'livre' }
type Done = Outcome & { units: Map<string, Unit>; mode: ModeId; main: string }
const mainState = (c: Collection) => JSON.stringify([c.main, c.mainLevel, Object.entries(c.mainSkills).sort()])

/** Nível do Main e a árvore de habilidades, com o que está liberado. */
function Talents({ raw, onLoad, collection, save }: { raw: any; onLoad: (raw: any) => void; collection: Collection; save: (c: Collection) => void }) {
  const [error, setError] = useState('')
  const { main: slug, mainLevel, mainSkills } = collection
  useEffect(() => {
    setError('')
    if (slug && !raw) call('/baixar', { slug }).then(onLoad).catch(e => setError(message(e)))
  }, [slug])
  const main = useMemo(() => raw && toUnit(raw), [raw])
  const all = main ? [...main.skills, ...main.passives] : []
  const toggle = (s: Skill) => {
    const { [s.id]: _, ...rest } = mainSkills
    const next = !hasSkill(s, collection)
    // Só guarda o que for diferente do que o nível já diz.
    save({ ...collection, mainSkills: next === byLevel(s, mainLevel) ? rest : { ...rest, [s.id]: next } })
  }
  return (
    <>
      <label className="level">Nível do Main
        <input type="number" min={1} max={200} placeholder="?" value={mainLevel ?? ''} onChange={e => {
          const n = Math.floor(Number(e.target.value))
          save({ ...collection, mainLevel: n >= 1 ? Math.min(n, 200) : null })
        }} />
      </label>
      {mainLevel === null && <p className="note">Sem o nível, o app considera todas as habilidades liberadas.</p>}
      {error && <p role="alert">Não foi possível baixar as habilidades do Main: {error}</p>}
      {main && (
        <details className="talents" open>
          <summary>Habilidades liberadas: {all.filter(s => hasSkill(s, collection)).length} de {all.length}</summary>
          <p className="muted">O nível marca sozinho. Clique em uma habilidade para corrigir.</p>
          {ROWS.map(row => (
            <div key={row} role="group" aria-label={t(row)}>
              <small>{t(row)}</small>
              {inRow(main, row).map(s => (
                <button key={s.id} aria-pressed={hasSkill(s, collection)} aria-label={`${s.name}${s.unlockLevel ? `, nível ${s.unlockLevel}` : ''}`}
                  title={`${s.name}\n${s.desc}`} data-manual={s.id in mainSkills} onClick={() => toggle(s)}>
                  <SkillIcon skill={s} />{s.unlockLevel ?? '–'}
                </button>
              ))}
            </div>
          ))}
          {all.some(s => s.id in mainSkills) && <button onClick={() => {
            const ids = new Set(all.map(s => s.id))
            save({ ...collection, mainSkills: Object.fromEntries(Object.entries(mainSkills).filter(([id]) => !ids.has(id))) })
          }}>Desfazer correções</button>}
        </details>
      )}
    </>
  )
}

const ILLUSIONS = MODES.filter(m => m.trial)

/** PvE, PvP, Ilusão (com a escolha do teste) e Hit kill. */
export function ModePicker({ modeId, setModeId, disabled }: { modeId: ModeId; setModeId: (m: ModeId) => void; disabled: boolean }) {
  const mode = modeById(modeId)
  const [illusion, setIllusion] = useState<ModeId>('perseguicao')
  const tab = (id: ModeId, label: string, on: boolean) => <button key={id} aria-pressed={on} disabled={disabled} onClick={() => setModeId(id)}>{label}</button>
  return (
    <div className="modes" role="group" aria-label="Modo">
      {tab('pve', 'PvE', modeId === 'pve')}{tab('pvp', 'PvP', modeId === 'pvp')}{tab(illusion, 'Ilusão', !!mode.trial)}{tab('hitkill', 'Hit kill', modeId === 'hitkill')}
      {mode.trial && <div className="trials" role="group" aria-label="Tipo de Ilusão">
        {ILLUSIONS.map(m => <button key={m.id} aria-pressed={m.id === modeId} disabled={disabled} onClick={() => { setIllusion(m.id); setModeId(m.id) }}>{m.name}<small>{m.trial}</small></button>)}
      </div>}
      <p>{mode.goal}</p>
    </div>
  )
}

function Builder({ index, summons, usage, setUsage, details, setDetails, collection, save }: {
  index: IndexEntry[]; summons: Summon[]; usage: Record<string, Usage>; setUsage: (slug: string, u: Usage) => void; details: Record<string, any>
  setDetails: React.Dispatch<React.SetStateAction<Record<string, any>>>
  collection: Collection; save: (c: Collection) => void
}) {
  const [rules, setRules] = useState<Record<string, Rule>>({})
  const [modeId, setModeId] = useState<ModeId>('pve')
  const mode = modeById(modeId)
  const [sameCharacter, setSameCharacter] = useState(false)
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const worker = useRef<Worker | null>(null)
  const cancelled = useRef(false)

  const mine = useMemo(() => index.filter(n => n.slug in collection.owned), [index, collection])
  const mains = index.filter(n => n.isMain)
  const rule = (slug: string): Rule => rules[slug] ?? 'livre'
  const required = mine.filter(n => rule(n.slug) === 'obrigatório').map(n => n.slug)
  const forbidden = mine.filter(n => rule(n.slug) === 'proibido').map(n => n.slug)
  const problem = !collection.main ? 'Escolha o seu Main.'
    : mine.length - forbidden.length < 3 ? 'Marque pelo menos 3 ninjas em "Meus ninjas" (os proibidos não contam).'
    : required.length > 3 ? 'Escolha no máximo 3 obrigatórios.' : ''

  useEffect(() => () => worker.current?.terminate(), [])

  const cancel = () => {
    cancelled.current = true
    worker.current?.terminate()
    setProgress(null)
    setStatus('Cálculo cancelado.')
  }

  const calculate = async () => {
    cancelled.current = false
    setDone(null)
    setProgress(0)
    const have = { ...details }
    const missing = [collection.main!, ...mine.map(n => n.slug)].filter(s => !have[s])
    try {
      for (const [i, slug] of missing.entries()) {
        setStatus(`Baixando habilidades: ${i + 1} de ${missing.length}. Isso só acontece uma vez por ninja.`)
        have[slug] = await call('/baixar', { slug })
        setDetails(d => ({ ...d, [slug]: have[slug] }))
        if (cancelled.current) return
        setProgress((i + 1) / missing.length)
      }
    } catch (e) {
      setProgress(null)
      return setStatus(`O download parou: ${message(e)} O que já foi baixado está guardado.`)
    }
    const top = { ...usage }
    const unknown = [collection.main!, ...mine.map(n => n.slug)].filter(s => !top[s])
    let failed = 0
    for (const [i, slug] of unknown.entries()) {
      setStatus(`Vendo como os melhores jogadores usam seus ninjas: ${i + 1} de ${unknown.length}. Isso só acontece uma vez por ninja.`)
      setProgress(i / unknown.length)
      try { top[slug] = await call('/baixar-uso', { slug }); setUsage(slug, top[slug]) } catch { failed++ }
      if (cancelled.current) return
      if (failed >= 3) break // sem internet: segue sem essa prioridade
    }
    setStatus('Testando os times…')
    setProgress(0)
    const main: Unit = { ...onlyUnlocked(toUnit(have[collection.main!]), collection), usage: top[collection.main!] }
    const ninjas = mine.map((n): Unit => ({ ...toUnit(have[n.slug], collection.owned[n.slug]), usage: top[n.slug] }))
    const units = new Map([main, ...ninjas].map(u => [u.slug, u]))
    const w = new Worker(new URL('./engine/worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    const finish = (text: string) => { w.terminate(); setProgress(null); setStatus(text) }
    w.onmessage = ({ data }) => {
      if (data.type === 'progress') setProgress(data.value)
      else if (data.type === 'done') { setDone({ ...data, units, mode: modeId, main: mainState(collection) }); finish(failed ? 'Faltaram dados de uso de alguns ninjas; a posição deles ficou sem prioridade.' : '') }
      else finish(`O cálculo falhou: ${data.message}`)
    }
    w.onerror = e => finish(`O cálculo falhou: ${e.message}`)
    w.postMessage({ main, ninjas, required, forbidden, allowSameCharacter: sameCharacter, weights: mode.weights, mode: modeId,
      summons: summons.filter(s => collection.summons.includes(s.slug)) } satisfies Request)
  }

  return (
    <div className="builder">
      <ModePicker modeId={modeId} setModeId={id => { if (id !== modeId) setRules({}); setModeId(id) }} disabled={progress !== null} />
      <section className="setup panel">
        <h2>Main</h2>
        <div className="mains">
          {mains.map(m => (
            <button key={m.slug} title={m.name} aria-pressed={collection.main === m.slug} onClick={() => save({ ...collection, main: m.slug })}>
              <Face kind="ninja" slug={m.slug} name={m.name} />{t(m.element)}
            </button>
          ))}
        </div>
        {collection.main && <Talents raw={details[collection.main]} onLoad={raw => setDetails(d => ({ ...d, [raw.slug]: raw }))} collection={collection} save={save} />}
        <h2>Ninjas</h2>
        {mine.length ? <p className="muted">Clique para tornar obrigatório (✓), proibido (✕) ou livre.</p>
          : <p>Você ainda não marcou nenhum em "Meus ninjas".</p>}
        <div className="roster">
          {mine.map(n => (
            <button key={n.slug} title={n.name} data-rule={rule(n.slug)} aria-label={`${n.name}: ${rule(n.slug)}`}
              onClick={() => setRules({ ...rules, [n.slug]: NEXT[rule(n.slug)] })}>
              <Face kind="ninja" slug={n.slug} name={n.name} />
              <span>{n.name}</span>
            </button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={sameCharacter} onChange={e => setSameCharacter(e.target.checked)} /> Permitir versões repetidas do mesmo personagem</label>
        {progress === null
          ? <button className="primary" disabled={!!problem} onClick={calculate}>Calcular times</button>
          : <button className="primary" onClick={cancel}>Cancelar</button>}
        {problem && <p className="muted">{problem}</p>}
      </section>
      <section className="results" aria-live="polite">
        {status && <p>{status}</p>}
        {progress !== null && <progress value={progress} max={1} />}
        {done && !done.results.length && <p>Nenhum time atende às suas regras. Libere algum ninja obrigatório ou proibido.</p>}
        {done && done.results.length > 0 && (
          <>
            {done.mode !== modeId && <p className="note">Estes resultados são do modo {modeById(done.mode).name}. Calcule de novo para ver {mode.name}.</p>}
            {done.main !== mainState(collection) && <p className="note">Você mudou o Main, o nível ou as habilidades dele. Calcule de novo para atualizar os times.</p>}
            {done.mode === 'hitkill' && <p className="note">Esta nota compara o potencial de dano entre os seus times. Ela não prevê se o golpe mata: isso depende dos seus atributos e dos do adversário.</p>}
            <p className="muted">
              {done.teams.toLocaleString('pt-BR')} times testados. {done.exact ? 'Todas as ordens foram conferidas.'
                : `Os 400 melhores da triagem rápida tiveram todas as ordens conferidas${done.withSummons ? ' e receberam a invocação que mais soma' : ''}. É uma busca aproximada.`}
            </p>
            {done.results.map((r, i) => <Card key={i} rank={i + 1} result={r} units={done.units} summons={summons} open={i === 0} />)}
          </>
        )}
        {!done && !status && <p className="empty">Os 20 melhores times aparecem aqui, com a corrente passo a passo.</p>}
      </section>
    </div>
  )
}

function usual(u: Unit, index: number): string {
  const n = u.usage?.positions ?? []
  const sum = n.reduce((a, b) => a + b, 0)
  if (!sum) return 'sem escalações no topo'
  const top = n.indexOf(Math.max(...n))
  const pct = (x: number) => `${Math.round((100 * x) / sum)}%`
  return `${top + 1}ª em ${pct(n[top])}${top === index ? '' : `; ${index + 1}ª em ${pct(n[index])}`} (${sum} ${sum === 1 ? 'escalação' : 'escalações'})`
}

const State = ({ name }: { name: string }) => <span className="state" data-state={MOVES.includes(name) ? name : 'other'}>{t(name)}</span>

/** O tabuleiro 3x3, com a escolha entre as formações do time. */
function Board({ result, summon }: { result: Result; summon: (slug: string | null) => Summon | undefined }) {
  const { show } = useContext(Ninjadex)
  const [chosen, setChosen] = useState(0)
  const formation = result.formations[chosen]
  return (
    <div className="board">
      <h3>Formação</h3>
      <div className="styles" role="group" aria-label="Formações possíveis">
        {result.formations.map((f, i) => <button key={f.name} aria-pressed={i === chosen} onClick={() => setChosen(i)}>{f.name}</button>)}
      </div>
      <div className="cols" aria-hidden="true"><span>Trás</span><span>Meio</span><span>Frente</span></div>
      <div className="grid">
        {Array.from({ length: 9 }, (_, cell) => {
          const i = formation.cells.indexOf(cell)
          const u = result.units[i]
          const pet = u && summon(u.summon)
          const place = CELLS.indexOf(cell) + 1
          return u ? (
            <button key={cell} data-main={u.isMain} onClick={() => show(u.slug)} aria-label={`Posição ${place}: ${u.name}, age em ${i + 1}º. Ver habilidades`}>
              <i>{i + 1}º</i><Face kind="ninja" slug={u.slug} name={u.name} /><span>{u.name}</span>
              {pet && <em title={`Invocação: ${pet.name}`}><Face kind="invocacao" slug={pet.slug} name={pet.name} /></em>}
            </button>
          ) : <span key={cell}>{place}</span>
        })}
      </div>
      <p className="muted">{formation.why}</p>
      {formation.notes.map(n => <p key={n} className="note">{n}</p>)}
      <p className="muted">A corrente é a mesma em todas, porque a ordem de ação não muda.</p>
    </div>
  )
}

function Card({ rank, result, units, summons, open }: { rank: number; result: Result; units: Map<string, Unit>; summons: Summon[]; open: boolean }) {
  const { show } = useContext(Ninjadex)
  const summon = (slug?: string | null) => summons.find(s => s.slug === slug)
  const name = (slug: string) => units.get(slug)!.name
  const [first] = result.steps
  const last = result.steps.at(-1)!
  const pet = summon(result.units.find(u => u.summon)?.summon)
  /** Do Main, só o que o time pede para equipar. */
  const kit = (u: Result['units'][number]) => (u.isMain ? result.loadout
    : [...units.get(u.slug)!.skills, ...units.get(u.slug)!.passives].map(skill => ({ type: t(skill.type), skill })))
  return (
    <details className="card panel" open={open}>
      <summary>
        <span className="rank">{rank}</span>
        <span className="faces">{result.units.map(u => <Face key={u.slug} kind="ninja" slug={u.slug} name={u.name} />)}</span>
        <span className="who">{result.units.map(u => u.name).join(', ')}
          <small>{result.steps.length - 1} perseguições, {last.comboAfter} de combo{pet && `, com ${pet.name}`}</small></span>
        <strong>{fmt(result.score)}<small>nota</small></strong>
      </summary>
      <div className="detail">
        <Board result={result} summon={summon} />
        <div>
          <h3>Corrente</h3>
          <p>Comece com <b>{first.skill.name}</b> ({t(first.skill.type).toLowerCase()} de {name(first.unit)}).
            {(first.skill.initialCooldown ?? 0) > 0 && <> A fonte indica recarga inicial de {first.skill.initialCooldown} para essa habilidade, então ela pode não estar pronta no 1º turno.</>}</p>
          <ol className="chain">
            {result.steps.map((s, i) => (
              <li key={i}>
                <span className="link">{s.trigger ? <State name={s.trigger} /> : 'Início'}</span>
                <span className="pair">
                  {s.summon ? <Face kind="invocacao" slug={s.summon} name={summon(s.summon)!.name} /> : <><SkillIcon skill={s.skill} /><Face kind="ninja" slug={s.unit} name={name(s.unit)} /></>}
                </span>
                <div><b>{s.skill.name}</b> <small>{s.summon && 'invocação de '}{name(s.unit)}{s.skill.chance && ' · o texto fala em chance'}</small>
                  {s.skill.causes.length > 0 && <p className="causes">Causa {s.skill.causes.map(c => <State key={c} name={c} />)}</p>}
                  <p className="muted" lang="en">{s.skill.desc}</p></div>
                <span className="combo">{s.comboAfter}<small> combo</small></span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <h3>Habilidades do time</h3>
      <ul className="kits">
        {result.units.map(u => (
          <li key={u.slug}>
            <button onClick={() => show(u.slug)}><Face kind="ninja" slug={u.slug} name={u.name} /><span><b>{u.name}</b><small>{u.isMain ? 'O que equipar no Main' : 'Ver detalhes'}</small></span></button>
            <ul>{kit(u).map(({ type, skill }) => <li key={skill.id} title={skill.desc}><SkillIcon skill={skill} /><span><small>{type}</small>{skill.name}</span></li>)}</ul>
          </li>
        ))}
      </ul>
      <details><summary>De onde vem a nota</summary>
        <div className="why">
          <table><tbody>
            {result.parts.map(p => <tr key={p.label}><td>{p.label}</td><td>{fmt(p.total)}</td></tr>)}
            <tr><th>Total</th><th>{fmt(result.score)}</th></tr>
          </tbody></table>
          <div><b>Ordem de ação dos melhores jogadores</b>
            <ul className="usual">{result.units.map((u, i) => <li key={u.slug}><b>{u.name}</b>: {usual(units.get(u.slug)!, i)}</li>)}</ul></div>
        </div>
        {result.reasons.length > 0 && <><b>{result.reasons.length} efeitos lidos dos textos</b>
          <ul className="ignored">{result.reasons.map((x, i) => (
            <li key={i}><b>{x.total > 0 && '+'}{fmt(x.total)} {METRIC[x.kind]}</b> · {x.skill} ({name(x.unit)}){x.conditional && ', depende de condição, vale metade'}: <span lang="en">{x.text}</span></li>
          ))}</ul></>}
        {result.unread.length > 0 && <><b>{result.unread.length} passivas não interpretadas</b>
          <ul className="ignored">{result.unread.map((x, i) => <li key={i}><b>{x.skill}</b> ({name(x.unit)}): <span lang="en">{x.text}</span></li>)}</ul></>}
      </details>
    </details>
  )
}
