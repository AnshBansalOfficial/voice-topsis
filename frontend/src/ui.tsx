import { useEffect, useState, useSyncExternalStore } from 'react'
import { api, songOnce, type Board, type Contest, type RefNote, type Result } from './api'
import { pct, STATUS } from './labels'

/** The contest's real melody, drawn as note capsules: each contest's artwork. */
export function Melody({ notes, color, animate, thick = 7 }: { notes: RefNote[]; color: string; animate?: boolean; thick?: number }) {
  if (!notes.length) return null
  const lo = Math.min(...notes.map(n => n.midi)), hi = Math.max(...notes.map(n => n.midi))
  const T = notes[notes.length - 1].end, W = 1000, H = 100
  const x = (t: number) => (t / T) * W
  const y = (m: number) => (hi === lo ? H / 2 : ((hi - m) / (hi - lo)) * H)
  let d = ''
  notes.forEach((n, i) => { d += `${i ? 'L' : 'M'}${x(n.start).toFixed(1)},${y(n.midi).toFixed(1)}L${x(n.end).toFixed(1)},${y(n.midi).toFixed(1)}` })
  const s = { vectorEffect: 'non-scaling-stroke' as const, strokeLinecap: 'round' as const }
  return (
    <svg viewBox={`-8 -8 ${W + 16} ${H + 16}`} preserveAspectRatio="none" width="100%" height="100%" aria-hidden style={{ overflow: 'visible' }}>
      <path d={d} fill="none" stroke={color} strokeWidth={1.2} opacity={0.35} strokeLinejoin="round" {...s} />
      {notes.map((n, i) => <line key={i} x1={x(n.start) + 3} x2={Math.max(x(n.start) + 3.5, x(n.end) - 3)} y1={y(n.midi)} y2={y(n.midi)}
        stroke={color} strokeWidth={thick} {...s}
        style={animate ? { opacity: 0, animation: `pop 0.25s ease-out ${(n.start / T) * 2.4}s forwards` } : undefined} />)}
    </svg>
  )
}

export function useSongNotes(songId: number | undefined) {
  const [notes, setNotes] = useState<RefNote[]>([])
  useEffect(() => { if (songId) songOnce(songId).then(s => setNotes(s.notes)) }, [songId])
  return notes
}

export function StatusPill({ c }: { c: Contest }) {
  const cls = c.status === 'open' ? 'ok live' : c.status === 'closed' ? 'gold' : ''
  return <span className={`pill ${cls}`}>{c.status === 'open' ? 'Open for entries' : STATUS[c.status]}</span>
}

/* ---------- one recording plays at a time, from any screen ---------- */
const player = { audio: null as HTMLAudioElement | null, id: null as number | null, subs: new Set<() => void>() }
const emit = () => player.subs.forEach(f => f())
function toggle(id: number) {
  if (player.id === id) { player.audio?.pause(); player.id = null; emit(); return }
  player.audio?.pause()
  player.audio = new Audio(api.audioUrl(id))
  player.audio.onended = () => { player.id = null; emit() }
  void player.audio.play()
  player.id = id; emit()
}
export function PlayButton({ id, label }: { id: number; label: string }) {
  const playing = useSyncExternalStore(f => { player.subs.add(f); return () => player.subs.delete(f) }, () => player.id) === id
  return (
    <button className={`play ${playing ? 'on' : ''}`} aria-label={`${playing ? 'Stop' : 'Play'} ${label}`}
      onClick={e => { e.stopPropagation(); toggle(id) }} onKeyDown={e => e.stopPropagation()}>
      {playing
        ? <svg width="12" height="12" viewBox="0 0 12 12"><rect x="2" y="2" width="3" height="8" rx="1" fill="currentColor" /><rect x="7" y="2" width="3" height="8" rx="1" fill="currentColor" /></svg>
        : <svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 1.8v8.4L10.2 6z" fill="currentColor" /></svg>}
    </button>
  )
}

/** Score with its likely range as a soft band. */
export function ScoreBar({ r, width = 150 }: { r: Result; width?: number }) {
  const lo = Math.max(0, r.score_low), hi = Math.min(1, r.score_high)
  return (
    <div className="row" style={{ gap: 12, flexWrap: 'nowrap' }} title={`Likely between ${pct(lo)} and ${pct(hi)}`}>
      <span className="display-num" style={{ fontSize: '1.25rem', width: 30, textAlign: 'right' }}>{pct(r.score)}</span>
      <svg width={width} height={12} aria-hidden>
        <rect x={0} y={5} width={width} height={2} rx={1} fill="var(--rule)" />
        <rect x={lo * width} y={2} width={Math.max(3, (hi - lo) * width)} height={8} rx={4} fill="var(--gold)" opacity={0.35} />
        <rect x={r.score * width - 1.5} y={0} width={3} height={12} rx={1.5} fill="var(--ink)" />
      </svg>
    </div>
  )
}

export function Swatch({ c, box }: { c: string; box?: boolean }) {
  return <span aria-hidden style={{ display: 'inline-block', width: box ? 12 : 16, height: box ? 10 : 3, borderRadius: 2,
    background: box ? 'var(--ref-soft)' : c, border: box ? `1.5px solid ${c}` : 0 }} />
}

/** Leaderboard for a contest, refreshed every few seconds while anything is still being scored. */
export function useBoard(cid: number | undefined, version = 0) {
  const [board, setBoard] = useState<Board | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!cid) return
    let alive = true, timer = 0
    const load = () => api.board(cid).then(b => {
      if (!alive) return
      setBoard(b); setErr('')
      if (b.pending.length) timer = window.setTimeout(load, 3000)
    }).catch(e => {
      if (!alive) return
      setErr(e.message)
      if (!fatal(e)) timer = window.setTimeout(load, 5000)
    })
    void load()
    return () => { alive = false; clearTimeout(timer) }
  }, [cid, version])
  return { board, err }
}

/** "Loading…", or the error if the load failed (never an endless "Loading…"). */
export function Loading({ text = 'Loading…', err }: { text?: string; err?: string }) {
  if (err) return <p className="note warn" style={{ margin: '40px 0' }}>Couldn't load this: {err}. <a href="#/">Back to the start</a></p>
  return <p className="muted" style={{ padding: '40px 0' }}>{text}</p>
}

/** A poll that survives a network blip: retry after a pause, give up only on "not found". */
export const fatal = (e: Error) => /not found|^404/.test(e.message)
