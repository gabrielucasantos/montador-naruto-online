import { useMemo, useRef, useState } from 'react'
import { countTeams, nearTeams } from './engine/advice.ts'
import { toUnit } from './engine/normalize.ts'
import { modeById } from './engine/modes.ts'
import type { Outcome, Request } from './engine/optimizer.ts'
import { onlyUnlocked } from './engine/talents.ts'
import type { Collection, IndexEntry, ModeId, Ranking, Result, Summon, Unit, Usage } from './engine/types.ts'
import { call, SITE } from './api.ts'
import { Face, fmt, message, ModePicker, useNinjadex } from './App.tsx'
import { t } from './labels.ts'

const ALL_SKILLS = 76
interface MainRow { slug: string; now: Result; full: Result | null }
interface PickRow { slug: string; best: Result; gain: number }
interface Report { mode: ModeId; base: Result; mains: MainRow[]; picks: PickRow[]; tested: number }

export function Advice({ index, summons, collection, details, setDetails, usage, ranking, onUsage }: {
  index: IndexEntry[]; summons: Summon[]; collection: Collection
  details: Record<string, any>; setDetails: React.Dispatch<React.SetStateAction<Record<string, any>>>
  usage: Record<string, Usage>; ranking: Ranking | null
  onUsage: (all: Record<string, Usage>) => void
}) {
  const { show } = useNinjadex()
  const [modeId, setModeId] = useState<ModeId>('pve')
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const run = useRef<{ stopped: boolean; workers: Set<Worker> }>({ stopped: true, workers: new Set() })
  const bySlug = useMemo(() => new Map(index.map(n => [n.slug, n])), [index])
  const mains = useMemo(() => index.filter(n => n.isMain), [index])
  const mainSlugs = useMemo(() => new Set(mains.map(m => m.slug)), [mains])
  const name = (slug: string) => bySlug.get(slug)?.name ?? slug
  const top = countTeams(mains.map(m => usage[m.slug]))
  const near = nearTeams(top, collection.owned, mainSlugs)
  const mine = index.filter(n => n.slug in collection.owned)

  const stop = () => {
    run.current.stopped = true
    run.current.workers.forEach(w => w.terminate())
    setProgress(null)
    setStatus('Análise cancelada.')
  }

  /** Até 4 cálculos ao mesmo tempo, deixando um núcleo livre. */
  const solve = async (jobs: Request[], done: () => void): Promise<(Result | undefined)[]> => {
    const out: (Result | undefined)[] = []
    let next = 0
    const lane = () => new Promise<void>((resolve, reject) => {
      const w = new Worker(new URL('./engine/worker.ts', import.meta.url), { type: 'module' })
      run.current.workers.add(w)
      const finish = () => { w.terminate(); run.current.workers.delete(w) }
      let i = -1
      const go = () => { if (next >= jobs.length) { finish(); resolve() } else { i = next++; w.postMessage(jobs[i]) } }
      w.onmessage = ({ data }) => {
        if (data.type === 'error') { finish(); reject(new Error(data.message)) }
        else if (data.type === 'done') { out[i] = (data as Outcome).results[0]; done(); go() }
      }
      w.onerror = e => { finish(); reject(new Error(e.message)) }
      go()
    })
    await Promise.all(Array.from({ length: Math.min(4, jobs.length, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) }, lane))
    return out
  }

  const analyse = async () => {
    const me = { stopped: false, workers: new Set<Worker>() }
    run.current = me
    setReport(null)
    setProgress(0)
    const mode = modeById(modeId)
    // Candidatos: quem aparece no ranking por posição.
    const wanted = [...new Set(ranking?.positions.flat().map(n => n.slug) ?? [])]
      .filter(s => bySlug.has(s) && !mainSlugs.has(s) && !(s in collection.owned) && (!SITE || details[s])) // no site só dá para testar quem veio no arquivo
    try {
      const have = { ...details }, used = { ...usage }
      const people = [...mains.map(m => m.slug), ...wanted, ...mine.map(n => n.slug)]
      const skills = people.filter(s => !have[s])
      const stats = people.filter(s => !used[s] || (mainSlugs.has(s) && !used[s].teams))
      let step = 0
      const tick = () => { step++; setProgress(step / (skills.length + stats.length)); setStatus(`Baixando dados do ranking: ${step} de ${skills.length + stats.length}. Só na primeira vez.`) }
      for (const slug of skills) { have[slug] = await call('/baixar', { slug }); tick(); if (me.stopped) return }
      setDetails(d => ({ ...d, ...have }))
      for (const slug of stats) { used[slug] = await call('/baixar-uso', { slug, teams: mainSlugs.has(slug) }); tick(); if (me.stopped) return }
      onUsage(used)

      const unit = (slug: string, stars?: number): Unit => ({ ...toUnit(have[slug], stars), usage: used[slug] })
      const ninjas = mine.map(n => unit(n.slug, collection.owned[n.slug]))
      const pets = summons.filter(s => collection.summons.includes(s.slug))
      const job = (main: Unit, extra?: string): Request => ({ main, ninjas: extra ? [...ninjas, unit(extra, have[extra].startingStar ?? 3)] : ninjas, required: extra ? [extra] : [],
        forbidden: [], allowSameCharacter: false, summons: pets, mode: modeId, weights: mode.weights, limit: 1 })
      const current = collection.main!
      const grows = collection.mainLevel !== null && collection.mainLevel < ALL_SKILLS
      const jobs = [...mains.map(m => job(onlyUnlocked(unit(m.slug), collection))), ...(grows ? mains.map(m => job(unit(m.slug))) : []),
        ...wanted.map(s => job(onlyUnlocked(unit(current), collection), s))]
      setStatus('Testando os 5 Mains e os ninjas do ranking que você não tem…')
      setProgress(0)
      let done = 0
      const out = await solve(jobs, () => setProgress(++done / jobs.length))
      if (me.stopped) return
      const rows = mains.map((m, i): MainRow => ({ slug: m.slug, now: out[i]!, full: grows ? out[mains.length + i]! : null }))
      const base = rows.find(r => r.slug === current)!.now
      const from = mains.length * (grows ? 2 : 1)
      const picks = wanted.map((slug, i): PickRow => ({ slug, best: out[from + i]!, gain: out[from + i]!.score - base.score }))
      setReport({ mode: modeId, base, mains: rows.sort((a, b) => b.now.score - a.now.score), picks: picks.filter(p => p.gain > 0).sort((a, b) => b.gain - a.gain).slice(0, 10), tested: wanted.length })
      setStatus('')
    } catch (e) {
      me.workers.forEach(w => w.terminate())
      if (!me.stopped) setStatus(`A análise parou: ${message(e)}`)
    }
    if (run.current === me) setProgress(null)
  }

  const team = (r: Result) => (
    <span className="faces">{r.units.map(u => <button key={u.slug} title={u.name} aria-label={`Ver habilidades de ${u.name}`} onClick={() => show(u.slug)}><Face kind="ninja" slug={u.slug} name={u.name} /></button>)}</span>
  )
  const change = (to: number, from: number) => { const p = Math.round(((to - from) / Math.abs(from)) * 100); return p === 0 ? 'igual' : `${p > 0 ? '+' : ''}${p}%` }
  const problem = !collection.main ? 'Escolha o seu Main no Montador.' : mine.length < 3 ? 'Marque pelo menos 3 ninjas em "Meus ninjas".' : ''

  return (
    <div className="advice">
      <ModePicker modeId={modeId} setModeId={setModeId} disabled={progress !== null} />
      {progress === null ? <button className="primary" disabled={!!problem} onClick={analyse}>Analisar minha conta</button> : <button className="primary" onClick={stop}>Cancelar</button>}
      {problem && <p className="muted">{problem}</p>}
      <div aria-live="polite">{status && <p>{status}</p>}{progress !== null && <progress value={progress} max={1} />}</div>
      {report && found(report)}
      <section className="panel">
        <h2>Times do topo que você está perto de montar</h2>
        <p className="muted">Escalações do Top 10 de cada servidor, até 50 por Main, segundo o Naruto Online Nexus. Os apagados são os que faltam.</p>
        {!top.length && <p>Clique em "Analisar minha conta" para baixar as escalações.</p>}
        {top.length > 0 && !near.length && <p>Todos os times da lista precisam de 3 ninjas que você não tem.</p>}
        <ul className="near">{near.slice(0, 12).map(x => (
          <li key={x.units.join()}>
            <span className="faces">{x.units.map(s => <button key={s} title={name(s)} data-missing={x.missing.includes(s)} aria-label={`Ver habilidades de ${name(s)}`} onClick={() => show(s)}><Face kind="ninja" slug={s} name={name(s)} /></button>)}</span>
            <span>{x.missing.length ? <>Falta <b>{x.missing.map(name).join(' e ')}</b></> : <b>Você já pode montar</b>}
              <small>{x.main !== collection.main && `Precisa do Main ${name(x.main)}. `}{x.uses > 0 && `${x.uses.toLocaleString('pt-BR')} ${x.uses === 1 ? 'uso' : 'usos'}`}</small></span>
          </li>
        ))}</ul>
      </section>
    </div>
  )

  function found(r: Report) {
    const [first] = r.mains
    const current = r.mains.find(m => m.now === r.base)!
    const later = r.mains.every(m => m.full) ? r.mains.reduce((a, b) => (b.full!.score > a.full!.score ? b : a)) : null
    return (
      <>
        {r.mode !== modeId && <p className="note">Esta análise é do modo {modeById(r.mode).name}. Analise de novo para ver {modeById(modeId).name}.</p>}
        <section className="panel">
          <h2>{first === current ? `${name(current.slug)} já é o seu melhor Main neste modo`
            : `Com ${name(first.slug)} (${t(bySlug.get(first.slug)!.element)}) a nota do seu melhor time muda ${change(first.now.score, r.base.score)}`}</h2>
          {later && <p>Quando todas as habilidades do Main estiverem liberadas (nível {ALL_SKILLS}), o melhor {later === first ? 'continua sendo' : 'passa a ser'} <b>{name(later.slug)}</b>{later === current ? ', o seu atual' : `, ${change(later.full!.score, current.full!.score)} em relação ao seu`}.</p>}
          {(collection.mainLevel ?? 60) < 60 && <p className="note">Trocar de Main só é possível a partir do nível 60. Você informou {collection.mainLevel}.</p>}
          <table className="mains-table">
            <thead><tr><th>Main</th><th>Melhor time com os seus ninjas</th><th>Nota hoje</th>{later && <th>No nível {ALL_SKILLS}</th>}</tr></thead>
            <tbody>{r.mains.map(m => (
              <tr key={m.slug} data-current={m === current}>
                <td><b>{name(m.slug)}</b><small>{t(bySlug.get(m.slug)!.element)}{m === current && ' · o seu'}</small></td>
                <td>{team(m.now)}</td>
                <td><b>{fmt(m.now.score)}</b>{m !== current && <small>{change(m.now.score, r.base.score)}</small>}</td>
                {later && <td><b>{fmt(m.full!.score)}</b></td>}
              </tr>
            ))}</tbody>
          </table>
        </section>
        <section className="panel">
          <h2>Ninjas que mais melhorariam o seu time</h2>
          <p className="muted">Testei {r.tested} ninjas do ranking que você não tem, com as estrelas iniciais e o seu Main. Sua nota hoje é {fmt(r.base.score)}.</p>
          {!r.picks.length && <p>Nenhum deles supera o seu melhor time atual neste modo.</p>}
          <ol className="gains">{r.picks.map(p => (
            <li key={p.slug}>
              <button onClick={() => show(p.slug)}><Face kind="ninja" slug={p.slug} name={name(p.slug)} /><span><b>{name(p.slug)}</b><small>{(usage[p.slug]?.total ?? 0).toLocaleString('pt-BR')} escalações no topo</small></span></button>
              <strong>{change(p.best.score, r.base.score) === 'igual' ? 'menos de 1%' : change(p.best.score, r.base.score)}<small>nota {fmt(p.best.score)}</small></strong>
              {team(p.best)}
            </li>
          ))}</ol>
          <p className="muted">A nota vem da leitura automática dos textos e não mede atributos nem estrelas altas. Um ninja muito usado no topo pode ser melhor na prática do que aparece aqui.</p>
        </section>
      </>
    )
  }
}
