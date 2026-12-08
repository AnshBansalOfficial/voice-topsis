import { useEffect, useState } from 'react'
import { api, type WeightLog, type Weights as W } from '../api'
import { ago, critName } from '../labels'
import { Loading } from '../ui'
import { WeightSliders } from './NewContest'

/** One set of scoring weights for every contest. */
export function Weights() {
  const [saved, setSaved] = useState<W | null>(null), [log, setLog] = useState<WeightLog[]>([])
  const [w, setW] = useState<W>({}), [reason, setReason] = useState('')
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const load = (d: { weights: W; log: WeightLog[] }) => { setSaved(d.weights); setW(d.weights); setLog(d.log) }
  useEffect(() => { api.weights().then(load).catch(x => setErr(x.message)) }, [])
  if (!saved) return <Loading err={err} />
  const dirty = JSON.stringify(w) !== JSON.stringify(saved)
  const save = () => api.setWeights(w, reason).then(d => { load(d); setReason(''); setMsg('Saved. Every leaderboard now uses these weights.'); setErr('') })
    .catch(x => { setErr(x.message); setMsg('') })

  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <a href="#/admin" className="btn quiet" style={{ justifySelf: 'start', marginBottom: -24 }}>All contests</a>
      <div className="stack" style={{ gap: 6 }}>
        <h1>Scoring weights</h1>
        <p className="muted">How much each criterion counts in the TOPSIS score. One set for every contest: a change re-ranks all of them.</p>
      </div>
      <section className="card stack" style={{ gap: 18 }}>
        <WeightSliders w={w} onChange={setW} />
        <div className="field" style={{ maxWidth: 560 }}><label htmlFor="w-reason">Reason for the change</label>
          <input id="w-reason" placeholder="Why are the weights changing?" value={reason} onChange={e => setReason(e.target.value)} /></div>
        <div className="row">
          <button className="btn ink" disabled={!dirty || !reason.trim()} onClick={save}>Save weights</button>
          {dirty && <button className="btn quiet" onClick={() => setW(saved)}>Undo changes</button>}
        </div>
        {msg && <p className="note ok">{msg}</p>}
        {err && <p className="note warn">{err}</p>}
      </section>
      {log.length > 0 && <section className="card flat stack">
        <h2>Change history</h2>
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>{log.map(l => {
          const lw = JSON.parse(l.weights_json) as W
          return <li key={l.version}><strong style={{ color: 'var(--ink)' }}>{ago(l.at)}</strong>: {l.reason}. {Object.entries(lw).map(([k, v]) => `${critName(k)} ${v}`).join(', ')}</li>
        })}</ul>
      </section>}
    </div>
  )
}
