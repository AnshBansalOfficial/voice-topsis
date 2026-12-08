import { useEffect, useState } from 'react'
import { api, mine, type Contest, type Entry } from '../api'
import { hue, PRESETS, songName } from '../labels'
import { Loading, Melody, StatusPill, useSongNotes } from '../ui'

export function Home() {
  const [list, setList] = useState<Contest[] | null>(null), [err, setErr] = useState('')
  useEffect(() => { api.contests().then(cs => setList(cs.filter(c => c.status !== 'draft'))).catch(x => setErr(x.message)) }, [])
  if (!list) return <Loading err={err} />
  const open = list.filter(c => c.status === 'open'), done = list.filter(c => c.status === 'closed')

  return (
    <div className="page">
      <header className="stack" style={{ gap: 14, maxWidth: 720 }}>
        <h1>Sing one song. Get a fair score in a minute.</h1>
        <p className="lead">Pick a contest, record yourself singing without music, and see how your tune, key and timing compare.
          The best singers go to the judges.</p>
      </header>

      <MyEntries />

      <section className="stack" style={{ gap: 18 }}>
        <h2>Open now</h2>
        {open.length ? <div className="grid-cards">{open.map(c => <ContestCard key={c.id} c={c} />)}</div>
          : <p className="muted">No contests are open right now. Check back soon.</p>}
      </section>

      {done.length > 0 && <section className="stack" style={{ gap: 18 }}>
        <h2>Results are out</h2>
        <div className="grid-cards">{done.map(c => <ContestCard key={c.id} c={c} />)}</div>
      </section>}
    </div>
  )
}

function ContestCard({ c }: { c: Contest }) {
  const notes = useSongNotes(c.song_id)
  const h = hue(c.id)
  return (
    <a className="ccard" href={`#/c/${c.id}`}>
      <div className="art" style={{ background: h.bg }}><Melody notes={notes} color={h.line} /><StatusPill c={c} /></div>
      <div className="body">
        <span className="small" style={{ color: h.line, fontWeight: 700 }}>{songName(c.song_title)}</span>
        <h3>{c.name}</h3>
        <p className="muted small" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.description}</p>
        <span className="small faint">{PRESETS[c.preset]}, {c.fixed_key ? 'written key' : 'any key'}</span>
        <div className="foot">
          <span className="small muted">{c.entries} {c.entries === 1 ? 'singer has' : 'singers have'} entered</span>
          <span className={`btn ${c.status === 'open' ? 'gold' : ''}`} style={{ padding: '7px 18px' }}>{c.status === 'open' ? 'Enter' : 'See results'}</span>
        </div>
      </div>
    </a>
  )
}

function MyEntries() {
  const [rows, setRows] = useState<Entry[]>([])
  useEffect(() => {
    const ids = mine.all().slice(0, 4)
    Promise.all(ids.map(m => api.entry(m.id).then(e => (e.singer === m.singer && e.contest_id === m.contest_id ? e : null)).catch(() => null)))
      .then(es => setRows(es.filter(Boolean) as Entry[]))
  }, [])
  if (!rows.length) return null
  return (
    <section className="stack" style={{ gap: 14 }}>
      <h2>Your entries</h2>
      <div className="row" style={{ gap: 14 }}>{rows.map(e => (
        <a key={e.id} href={`#/e/${e.id}`} className="card flat" style={{ padding: '14px 18px', textDecoration: 'none', color: 'inherit', display: 'grid', gap: 2, minWidth: 220 }}>
          <span style={{ fontWeight: 600 }}>{e.singer}</span>
          <span className="small muted">{e.state === 'scored' && e.result?.status !== 'rejected'
            ? `Score ${Math.round(e.result!.score * 100)}` : e.result?.status === 'rejected' || e.state === 'failed' ? 'Needs a new recording' : 'Being scored…'}</span>
        </a>))}</div>
    </section>
  )
}
