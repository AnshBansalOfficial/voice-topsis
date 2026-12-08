import { useEffect, useRef, useState } from 'react'
import { api, midiName, songOnce, type Contest } from '../api'
import { playNotes } from '../audio'
import { critName, hue, PRESETS, songName } from '../labels'
import { Leaderboard } from '../Leaderboard'
import { Loading, Melody, StatusPill, useBoard, useSongNotes } from '../ui'

export function ContestPage({ id }: { id: number }) {
  const [c, setC] = useState<Contest | null>(null)
  const [playing, setPlaying] = useState(false), [err, setErr] = useState('')
  const stop = useRef<(() => void) | null>(null)
  const ends = useRef(0)
  const notes = useSongNotes(c?.song_id)
  const { board } = useBoard(c?.status === 'draft' ? undefined : id)
  useEffect(() => { api.contest(id).then(setC).catch(x => setErr(x.message)) }, [id])
  useEffect(() => () => { stop.current?.(); clearTimeout(ends.current) }, [])
  if (!c) return <Loading err={err} />

  const h = hue(c.id)
  const total = Object.values(c.weights).reduce((a, b) => a + b, 0) || 1
  const dur = notes.length ? Math.round(notes[notes.length - 1].end) : 0
  const listen = () => {
    stop.current?.(); stop.current = null; clearTimeout(ends.current)
    if (playing) { setPlaying(false); return }
    void songOnce(c.song_id).then(s => {
      stop.current = playNotes(s.notes); setPlaying(true)
      ends.current = window.setTimeout(() => { stop.current?.(); stop.current = null; setPlaying(false) }, s.duration * 1000 + 300)
    })
  }

  return (
    <div className="page">
      <a href="#/" className="btn quiet" style={{ justifySelf: 'start', marginBottom: -24 }}>All contests</a>
      <article className="hero">
        <div className="art" style={{ background: h.bg }}><Melody notes={notes} color={h.line} /></div>
        <div className="body">
          <div className="row"><span style={{ color: h.line, fontWeight: 700 }}>{songName(c.song_title)}</span><StatusPill c={c} /></div>
          <h1>{c.name}</h1>
          <p className="lead">{c.description}</p>
          <div className="row" style={{ gap: 12, marginTop: 6 }}>
            {c.status === 'open' && <a className="btn gold big" href={`#/c/${c.id}/enter`}>Enter this contest</a>}
            <button className="btn" onClick={listen}>{playing ? 'Stop the tune' : 'Hear the tune'}</button>
          </div>
        </div>
      </article>

      <div className="grid-2">
        <section className="card stack" style={{ gap: 14 }}>
          <h2>The rules</h2>
          <dl className="facts">
            <dt>Song</dt><dd>{songName(c.song_title)}, about {dur} seconds</dd>
            <dt>Key</dt><dd>{c.fixed_key && notes.length ? `The written key. You'll hear your first note (${midiName(notes[0].midi)}) before you start.` : 'Any key that suits your voice.'}</dd>
            <dt>Style</dt><dd>{PRESETS[c.preset]}</dd>
            <dt>Music</dt><dd>None: sing on your own.{c.drone_allowed ? ' A tanpura drone in your earphones is allowed.' : ''}</dd>
            <dt>Shortlist</dt><dd>The top {c.shortlist_n} go to the judges.</dd>
          </dl>
        </section>
        <section className="card stack" style={{ gap: 14 }}>
          <h2>How you're scored</h2>
          {Object.entries(c.weights).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
            <div key={k} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 44px', gap: 12, alignItems: 'center' }}>
              <span className="small" style={{ fontWeight: 600 }}>{critName(k)}</span>
              <div className="meter"><span style={{ width: `${(v / total) * 100}%`, background: h.line }} /></div>
              <span className="small muted num" style={{ textAlign: 'right' }}>{Math.round((v / total) * 100)}%</span>
            </div>))}
          <p className="hint">A computer measures these from your recording. It doesn't judge the sound of your voice: the judges do that.</p>
        </section>
      </div>

      {c.status !== 'draft' && <section className="stack" style={{ gap: 16 }}>
        <div className="spread"><h2>Leaderboard</h2>{board && <span className="muted small">{board.ranked.length} ranked{board.pending.length ? `, ${board.pending.length} being scored` : ''}</span>}</div>
        {board ? <Leaderboard rows={board.ranked} empty="No scores yet. Be the first to enter." /> : <Loading />}
      </section>}
    </div>
  )
}
