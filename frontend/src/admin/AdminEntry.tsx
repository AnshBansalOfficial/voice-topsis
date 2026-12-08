import { useEffect, useState } from 'react'
import { api, type Contest, type Entry } from '../api'
import { ago, hue } from '../labels'
import { Profile, ScoreHead } from '../Profile'
import { fatal, Loading, useBoard } from '../ui'

export function AdminEntry({ id, go }: { id: number; go: (h: string) => void }) {
  const [e, setE] = useState<Entry | null>(null)
  const [c, setC] = useState<Contest | null>(null)
  const [v, setV] = useState(0)
  const [poll, setPoll] = useState(0), [err, setErr] = useState('')   // bump poll to watch a rescore
  useEffect(() => {
    let alive = true, timer = 0
    const load = () => api.entry(id).then(x => {
      if (!alive) return
      setE(x)
      if (x.state === 'queued' || x.state === 'scoring') timer = window.setTimeout(load, 2000)
      else setV(n => n + 1)
    }).catch(x => {
      if (!alive) return
      if (fatal(x)) setErr(x.message)
      else timer = window.setTimeout(load, 3000)
    })
    void load()
    return () => { alive = false; clearTimeout(timer) }
  }, [id, poll])
  useEffect(() => { if (e && !c) api.contest(e.contest_id).then(setC).catch(x => setErr(x.message)) }, [e, c])
  const { board } = useBoard(e?.contest_id, v)
  if (!e || !c || err) return <Loading err={err} />
  const r = e.result
  const rescore = () => api.rescore(e.id).then(() => setPoll(n => n + 1)).catch(x => alert(x.message))
  const remove = () => {
    if (!confirm(`Delete ${e.singer}'s entry? The recording and score are removed for good.`)) return
    api.deleteEntry(e.id).then(() => go(`/admin/c/${c.id}/entries`)).catch(x => alert(x.message))
  }

  return (
    <div className="page">
      <a href={`#/admin/c/${c.id}`} className="btn quiet" style={{ justifySelf: 'start', marginBottom: -24 }}>Back to {c.name}</a>
      <header className="spread" style={{ alignItems: 'flex-end' }}>
        <div className="stack" style={{ gap: 8 }}>
          <span style={{ color: hue(c.id).line, fontWeight: 700 }}>{c.name}</span>
          <h1>{e.singer}</h1>
          <span className="muted small">{e.source === 'recorder' ? 'Recorded in the app' : 'Uploaded file'}, {ago(e.created)}</span>
        </div>
        <div className="row">
          {e.state !== 'queued' && e.state !== 'scoring' && <button className="btn" onClick={rescore}>Score again</button>}
          {e.state !== 'scoring' && <button className="btn danger" onClick={remove}>Delete entry</button>}
        </div>
      </header>

      {(e.state === 'queued' || e.state === 'scoring') && <p className="note">Being scored{e.stage ? ` (${e.stage})` : ''}…</p>}
      {e.state === 'failed' && <p className="note warn">Could not be processed: {e.error}</p>}
      {r?.status === 'rejected' && <p className="note warn">Failed the recording check: {r.reasons.join(', ')}. The singer was asked to record again.</p>}
      {r && r.status !== 'rejected' && <>
        <ScoreHead e={e} board={board} />
        <Profile e={e} board={board} admin />
      </>}
    </div>
  )
}
