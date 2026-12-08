import { useEffect, useState } from 'react'
import { api, type Board, type Contest, type Entry } from '../api'
import { ago, GROUPS, hue, pct, PRESETS, songName, STAGES } from '../labels'
import { Leaderboard } from '../Leaderboard'
import { Loading, PlayButton, StatusPill, useBoard } from '../ui'
import { Stat } from './AdminHome'
import { Toggle } from './NewContest'

type Tab = 'shortlist' | 'ranked' | 'entries' | 'settings'
const ATTENTION = ['review', 'uploaded', 'below_bar', 'rejected', 'failed'] as const

export function AdminContest({ id, tab, go }: { id: number; tab: Tab; go: (h: string) => void }) {
  const [v, setV] = useState(0)                      // bump to reload after a change
  const [c, setC] = useState<Contest | null>(null), [err, setErr] = useState('')
  useEffect(() => { api.contest(id).then(setC).catch(x => setErr(x.message)) }, [id, v])
  const { board } = useBoard(c ? id : undefined, v)
  if (!c) return <Loading err={err} />

  const setStatus = (s: string) => api.setStatus(c.id, s).then(() => setV(x => x + 1)).catch(x => alert(x.message))
  const all = board ? allEntries(board) : []
  const attention = board ? ATTENTION.reduce((n, k) => n + (board[k] as Entry[]).length, 0) : 0
  const open = (e: Entry) => go(`/admin/e/${e.id}`)

  return (
    <div className="page">
      <a href="#/admin" className="btn quiet" style={{ justifySelf: 'start', marginBottom: -24 }}>All contests</a>
      <header className="spread" style={{ alignItems: 'flex-end' }}>
        <div className="stack" style={{ gap: 8 }}>
          <div className="row"><span style={{ color: hue(c.id).line, fontWeight: 700 }}>{songName(c.song_title)}</span><StatusPill c={c} /></div>
          <h1>{c.name}</h1>
        </div>
        <div className="row">
          {c.status !== 'draft' && <a className="btn quiet" href={`#/c/${c.id}`}>View as a singer</a>}
          {c.status !== 'open' && <button className="btn ink" onClick={() => setStatus('open')}>{c.status === 'closed' ? 'Reopen entries' : 'Open for entries'}</button>}
          {c.status === 'open' && <button className="btn" onClick={() => setStatus('closed')}>Close entries and publish results</button>}
        </div>
      </header>

      {board && <div className="row" style={{ gap: 18 }}>
        <Stat n={all.length} label="entries" />
        <Stat n={board.ranked.filter(e => e.shortlist).length} label="on the shortlist" />
        <Stat n={attention} label="need a listen" />
        <Stat n={board.pending.length} label="being scored" />
      </div>}

      <div className="stack" style={{ gap: 20 }}>
        <div className="tabs" role="tablist">
          {([['shortlist', 'Shortlist'], ['ranked', 'Leaderboard'], ['entries', 'All entries'], ['settings', 'Settings']] as const).map(([k, label]) => (
            <button key={k} role="tab" className="tab" aria-selected={tab === k} onClick={() => go(`/admin/c/${c.id}/${k}`)}>
              {label}{board && k !== 'settings' && <span className="count">{k === 'shortlist' ? board.ranked.filter(e => e.shortlist).length : k === 'ranked' ? board.ranked.length : all.length}</span>}
            </button>))}
        </div>
        {!board && tab !== 'settings' && <Loading />}
        {board && tab === 'shortlist' && <>
          <p className="muted">The top {c.shortlist_n}, plus anyone whose likely score range crosses the cut-off. Send these to the judges.</p>
          <Leaderboard rows={board.ranked.filter(e => e.shortlist)} open={open} admin empty="No one is ranked yet." />
          <Attention board={board} open={open} />
        </>}
        {board && tab === 'ranked' && <Leaderboard rows={board.ranked} open={open} admin empty="No one is ranked yet." />}
        {board && tab === 'entries' && <Entries rows={all} open={open} />}
        {tab === 'settings' && <Settings c={c} changed={() => setV(x => x + 1)} />}
      </div>
    </div>
  )
}

const allEntries = (b: Board): Entry[] =>
  [...b.ranked, ...b.review, ...b.uploaded, ...b.below_bar, ...b.rejected, ...b.pending, ...b.failed]
    .sort((a, z) => z.created - a.created)

function outcome(e: Entry) {
  if (e.state === 'failed') return <span className="pill warn">Couldn't read</span>
  if (e.state !== 'scored') {
    const s = STAGES.find(x => x.key === e.stage)
    return <span className="pill">{e.state === 'queued' ? 'Waiting' : `Scoring${s ? `: ${s.label.split(',')[0].toLowerCase()}` : ''}`}</span>
  }
  const st = e.result!.status
  if (e.rank) return <span className={`pill ${e.shortlist ? 'ok' : ''}`}>Rank {e.rank}{e.shortlist ? ', shortlisted' : ''}</span>
  if (st === 'ranked') return <span className="pill">Uploaded, not ranked</span>
  return <span className="pill warn">{GROUPS[st]?.title ?? st}</span>
}

function Entries({ rows, open }: { rows: Entry[]; open: (e: Entry) => void }) {
  if (!rows.length) return <div className="card flat"><p className="muted">No entries yet.</p></div>
  return (
    <div className="card tight">
      <table>
        <thead><tr><th>Singer</th><th className="hide-s">How</th><th className="hide-s">Submitted</th><th>Outcome</th><th className="num">Score</th><th style={{ width: 60 }}><span className="sr">Listen</span></th></tr></thead>
        <tbody>{rows.map(e => (
          <tr key={e.id} className="click" tabIndex={0} onClick={() => open(e)} onKeyDown={k => k.key === 'Enter' && open(e)}>
            <td style={{ fontWeight: 600 }}>{e.singer}</td>
            <td className="hide-s small">{e.source === 'recorder' ? 'Recorded in app' : 'Uploaded file'}</td>
            <td className="hide-s small muted">{ago(e.created)}</td>
            <td>{outcome(e)}</td>
            <td className="num"><span className="display-num" style={{ fontSize: '1.15rem' }}>{e.result && e.result.status !== 'rejected' ? pct(e.result.score) : ''}</span></td>
            <td>{e.state !== 'failed' && <PlayButton id={e.id} label={`${e.singer}'s recording`} />}</td>
          </tr>))}</tbody>
      </table>
    </div>
  )
}

function Attention({ board, open }: { board: Board; open: (e: Entry) => void }) {
  const groups = ATTENTION.filter(k => (board[k] as Entry[]).length)
  if (!groups.length) return null
  return <section className="stack" style={{ gap: 18, marginTop: 18 }}>
    <h2>Worth a listen</h2>
    {groups.map(k => {
      const list = board[k] as Entry[]
      return (
        <div key={k} className="stack" style={{ gap: 8 }}>
          <div><h3>{GROUPS[k].title} <span className="faint" style={{ fontWeight: 400 }}>{list.length}</span></h3><p className="muted small">{GROUPS[k].why}</p></div>
          <div className="card tight"><table><tbody>{list.map(e => (
            <tr key={e.id} className="click" tabIndex={0} onClick={() => open(e)} onKeyDown={x => x.key === 'Enter' && open(e)}>
              <td style={{ fontWeight: 600 }}>{e.singer}</td>
              <td className="muted small">{e.error ?? e.result?.reasons.join('; ')}</td>
              <td className="num"><span className="display-num" style={{ fontSize: '1.15rem' }}>{e.result?.score ? pct(e.result.score) : ''}</span></td>
              <td style={{ width: 60 }}>{e.state !== 'failed' && <PlayButton id={e.id} label={`${e.singer}'s recording`} />}</td>
            </tr>))}</tbody></table></div>
        </div>)
    })}
  </section>
}

function Settings({ c, changed }: { c: Contest; changed: () => void }) {
  const [name, setName] = useState(c.name), [desc, setDesc] = useState(c.description)
  const [n, setN] = useState(c.shortlist_n), [ru, setRu] = useState(Boolean(c.rank_uploads))
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const dirty = name !== c.name || desc !== c.description || n !== c.shortlist_n || ru !== Boolean(c.rank_uploads)
  const saveDetails = () => api.editContest(c.id, { name, description: desc, shortlist_n: n, rank_uploads: ru })
    .then(() => { setMsg('Saved.'); setErr(''); changed() }).catch(x => setErr(x.message))

  return (
    <div className="stack" style={{ gap: 22, maxWidth: 820 }}>
      <section className="card stack" style={{ gap: 16 }}>
        <h2>Details</h2>
        <div className="field"><label htmlFor="s-name">Name</label><input id="s-name" value={name} onChange={e => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="s-desc">Description for singers</label><textarea id="s-desc" value={desc} onChange={e => setDesc(e.target.value)} /></div>
        <div className="field" style={{ maxWidth: 200 }}><label htmlFor="s-n">Shortlist size</label>
          <input id="s-n" type="number" min={1} value={n} onChange={e => setN(Math.max(1, Number(e.target.value)))} /></div>
        <Toggle on={ru} set={setRu} label="Rank uploaded files"
          hint="Off: only in-app recordings are ranked; uploads go to the judges unranked, because edited audio can't be ruled out." />
        <div><button className="btn ink" disabled={!dirty} onClick={saveDetails}>Save details</button></div>
      </section>

      <section className="card stack" style={{ gap: 14 }}>
        <h2>Song and rules</h2>
        <dl className="facts">
          <dt>Song</dt><dd>{c.song_title}</dd>
          <dt>Style</dt><dd>{PRESETS[c.preset]}</dd>
          <dt>Key</dt><dd>{c.fixed_key ? 'The written key' : 'Any key'}</dd>
          {c.preset.startsWith('indian') && <><dt>Tanpura drone</dt><dd>{c.drone_allowed ? 'Allowed' : 'Not allowed'}</dd></>}
        </dl>
        <p className="hint">These shape how every entry is scored, so they're fixed once the contest exists.</p>
      </section>

      <p className="muted small">Scored with the global weights. <a href="#/admin/weights">Change them</a> for every contest.</p>
      {msg && <p className="note ok">{msg}</p>}
      {err && <p className="note warn">{err}</p>}
    </div>
  )
}
