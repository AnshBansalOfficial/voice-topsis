import { useEffect, useState } from 'react'
import { api, type Contest } from '../api'
import { ago, hue, PRESETS, songName } from '../labels'
import { fatal, Loading, Melody, StatusPill, useSongNotes } from '../ui'

export function AdminHome({ go }: { go: (h: string) => void }) {
  const [list, setList] = useState<Contest[] | null>(null), [err, setErr] = useState('')
  useEffect(() => {
    let alive = true, timer = 0
    const load = () => api.contests().then(cs => {
      if (!alive) return
      setList(cs)
      if (cs.some(c => c.scoring)) timer = window.setTimeout(load, 4000)
    }).catch(x => {
      if (!alive) return
      setErr(x.message)
      if (!fatal(x)) timer = window.setTimeout(load, 5000)
    })
    void load()
    return () => { alive = false; clearTimeout(timer) }
  }, [])
  if (!list) return <Loading err={err} />
  const entries = list.reduce((a, c) => a + (c.entries ?? 0), 0)
  const scoring = list.reduce((a, c) => a + (c.scoring ?? 0), 0)

  return (
    <div className="page">
      <div className="spread">
        <div className="stack" style={{ gap: 6 }}>
          <h1>Contests</h1>
          <p className="muted">Create contests, watch entries come in and send the shortlist to the judges.</p>
        </div>
        <div className="row"><a className="btn big" href="#/admin/weights">Scoring weights</a><a className="btn gold big" href="#/admin/new">New contest</a></div>
      </div>

      <div className="row" style={{ gap: 18 }}>
        <Stat n={list.filter(c => c.status === 'open').length} label="open for entries" />
        <Stat n={entries} label="entries in total" />
        <Stat n={scoring} label="being scored now" />
        <Stat n={list.filter(c => c.status === 'draft').length} label="drafts" />
      </div>

      <div className="card tight">
        <table>
          <thead><tr><th>Contest</th><th className="hide-s">Style</th><th>Status</th><th className="num">Entries</th><th className="num hide-s">Shortlist</th><th className="hide-s">Last entry</th></tr></thead>
          <tbody>{list.map(c => (
            <tr key={c.id} className="click" tabIndex={0} onClick={() => go(`/admin/c/${c.id}`)} onKeyDown={k => k.key === 'Enter' && go(`/admin/c/${c.id}`)}>
              <td><div className="row" style={{ gap: 14, flexWrap: 'nowrap' }}>
                <Thumb c={c} />
                <div className="stack" style={{ gap: 0 }}><span style={{ fontWeight: 650 }}>{c.name}</span><span className="small muted">{songName(c.song_title)}</span></div>
              </div></td>
              <td className="hide-s small">{PRESETS[c.preset]}<br /><span className="muted">{c.fixed_key ? 'Written key' : 'Any key'}</span></td>
              <td><StatusPill c={c} /></td>
              <td className="num"><span className="display-num" style={{ fontSize: '1.2rem' }}>{c.entries}</span>
                {c.scoring ? <div className="small muted">{c.scoring} scoring</div> : null}</td>
              <td className="num hide-s">Top {c.shortlist_n}</td>
              <td className="hide-s small muted">{c.last_entry ? ago(c.last_entry) : 'None yet'}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <p className="hint">Demo data: every singer in these contests is a synthetic voice made by our test generator.</p>
    </div>
  )
}

function Thumb({ c }: { c: Contest }) {
  const notes = useSongNotes(c.song_id), h = hue(c.id)
  return <div style={{ width: 64, height: 40, borderRadius: 8, background: h.bg, padding: '6px 7px', display: 'grid', flex: 'none' }}><Melody notes={notes} color={h.line} thick={3} /></div>
}

export function Stat({ n, label }: { n: number | string; label: string }) {
  return <div className="card flat" style={{ padding: '14px 20px', minWidth: 150 }}>
    <div className="display-num" style={{ fontSize: '2rem' }}>{n}</div><div className="muted small">{label}</div>
  </div>
}
