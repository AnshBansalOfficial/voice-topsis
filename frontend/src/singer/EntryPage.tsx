import { useEffect, useState } from 'react'
import { api, type Contest, type Entry } from '../api'
import { hue, STAGES } from '../labels'
import { Leaderboard } from '../Leaderboard'
import { Profile, ScoreHead } from '../Profile'
import { fatal, Loading, Melody, useBoard, useSongNotes } from '../ui'

/** After submitting: live analysis steps, then the result and the leaderboard on the same page. */
export function EntryPage({ id }: { id: number }) {
  const [e, setE] = useState<Entry | null>(null)
  const [c, setC] = useState<Contest | null>(null)
  const [err, setErr] = useState('')
  const busy = !e || e.state === 'queued' || e.state === 'scoring'

  useEffect(() => {
    let alive = true, timer = 0
    const load = () => api.entry(id).then(x => {
      if (!alive) return
      setE(x)
      if (x.state === 'queued' || x.state === 'scoring') timer = window.setTimeout(load, 1200)
    }).catch(x => {
      if (!alive) return
      if (fatal(x)) setErr(x.message)
      else timer = window.setTimeout(load, 3000)      // a network blip: keep waiting for the result
    })
    void load()
    return () => { alive = false; clearTimeout(timer) }
  }, [id])
  useEffect(() => { if (e && !c) api.contest(e.contest_id).then(setC).catch(x => setErr(x.message)) }, [e, c])
  const { board } = useBoard(busy ? undefined : e?.contest_id)

  if (!e || !c || err) return <Loading err={err} />
  if (busy) return <Analysing e={e} c={c} />

  const r = e.result
  return (
    <div className="page">
      <header className="stack" style={{ gap: 8 }}>
        <a href={`#/c/${c.id}`} style={{ color: hue(c.id).line, fontWeight: 700, textDecoration: 'none' }}>{c.name}</a>
        <h1>{e.state === 'failed' ? 'We couldn’t read that file' : r?.status === 'rejected' ? 'Please record again' : `Well sung, ${e.singer.split(' ')[0]}`}</h1>
      </header>

      {e.state === 'failed' && <Retry c={c} why={`${e.error ?? 'Unknown error'}. Try a different file, or record in the app.`} />}
      {r?.status === 'rejected' && <Retry c={c} why={`The recording didn't pass the quality check: ${r.reasons.join(', ')}. Nothing is scored yet.`} />}

      {r && r.status !== 'rejected' && <>
        <ScoreHead e={e} board={board} you />
        <Profile e={e} board={board} />
        <section className="stack" style={{ gap: 16 }}>
          <div className="spread"><h2>Leaderboard</h2>
            <a className="btn" href={`#/c/${c.id}/enter`}>Sing again</a></div>
          {board ? <Leaderboard rows={board.ranked} me={e.id} empty="No one is ranked yet." /> : <Loading />}
        </section>
      </>}
    </div>
  )
}

function Retry({ c, why }: { c: Contest; why: string }) {
  return <div className="card stack" style={{ gap: 16 }}>
    <p>{why}</p>
    <div><a className="btn gold big" href={`#/c/${c.id}/enter`}>Try again</a></div>
  </div>
}

function Analysing({ e, c }: { e: Entry; c: Contest }) {
  const notes = useSongNotes(c.song_id)
  const [t0] = useState(() => Date.now())
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t) }, [])
  const now = e.state === 'queued' ? 1 : Math.max(1, STAGES.findIndex(s => s.key === e.stage))
  const h = hue(c.id)

  return (
    <div className="page" style={{ maxWidth: 680, margin: '0 auto' }}>
      <header className="stack" style={{ gap: 8 }}>
        <span style={{ color: h.line, fontWeight: 700 }}>{c.name}</span>
        <h1>Listening to your entry</h1>
        <p className="lead">This takes under a minute. You can stay here: your result opens on its own.</p>
      </header>
      <div className="card" style={{ height: 150, padding: '22px 26px', background: h.bg, display: 'grid' }}>
        <Melody notes={notes} color={h.line} animate />
      </div>
      <div className="card">
        <ol className="steps-live">{STAGES.map((s, i) => (
          <li key={s.key} className={i < now ? 'done' : i === now ? 'now' : ''}>
            <span className="dot">{i < now && <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2.5 6.2l2.2 2.2 4.8-5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></svg>}</span>
            <span>{s.label}{i === now && e.state === 'queued' ? ': waiting for a free slot' : ''}</span>
          </li>))}</ol>
        <p className="hint" style={{ marginTop: 10 }}>{Math.round((Date.now() - t0) / 1000)} seconds</p>
      </div>
    </div>
  )
}
