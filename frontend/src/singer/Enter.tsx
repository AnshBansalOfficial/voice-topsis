import { useEffect, useRef, useState } from 'react'
import { api, midiName, mine, type Contest, type Song } from '../api'
import { startCapture, startingNoteAndCountIn, type Capture } from '../audio'
import { hue, songName } from '../labels'
import { Loading } from '../ui'

type How = 'record' | 'upload'
type Phase = 'ready' | 'countin' | 'recording' | 'check'

export function Enter({ id, go }: { id: number; go: (h: string) => void }) {
  const [c, setC] = useState<Contest | null>(null)
  const [song, setSong] = useState<Song | null>(null)
  const [name, setName] = useState('')
  const [how, setHow] = useState<How>('record')
  const [sending, setSending] = useState(false), [err, setErr] = useState('')
  useEffect(() => { api.contest(id).then(x => { setC(x); return api.song(x.song_id) }).then(setSong).catch(x => setErr(x.message)) }, [id])
  if (!c || !song) return err ? <div className="page"><p className="note warn">{err}</p></div> : <Loading />
  if (c.status !== 'open') return <div className="page"><h1>{c.name}</h1><p className="muted">This contest isn't taking entries. <a href={`#/c/${c.id}`}>See the results</a>.</p></div>

  const send = (blob: Blob, fname: string, source: 'recorder' | 'upload', rec?: object) => {
    setSending(true); setErr('')
    api.submit(c.id, name.trim(), source, blob, fname, rec)
      .then(r => { mine.add({ id: r.id, contest_id: c.id, singer: name.trim() }); go(`/e/${r.id}`) })
      .catch(e => { setErr(e.message); setSending(false) })
  }
  const firstNote = c.fixed_key ? song.notes[0].midi : null

  return (
    <div className="page" style={{ maxWidth: 680, margin: '0 auto' }}>
      <a href={`#/c/${c.id}`} className="btn quiet" style={{ justifySelf: 'start', marginBottom: -24 }}>Back to the contest</a>
      <header className="stack" style={{ gap: 8 }}>
        <span style={{ color: hue(c.id).line, fontWeight: 700 }}>{c.name}</span>
        <h1>Sing {songName(song.title)}</h1>
        <p className="lead">{firstNote !== null ? `Sing in the written key: you'll hear your first note, ${midiName(firstNote)}.` : 'Sing in any key that suits your voice.'} About {Math.round(song.duration)} seconds, no music.</p>
      </header>

      <div className="field">
        <label htmlFor="e-name">Your name</label>
        <input id="e-name" value={name} onChange={e => setName(e.target.value)} autoComplete="name" placeholder="As it should appear on the leaderboard" style={{ fontSize: '1.05rem' }} />
      </div>

      <div className="stack" style={{ gap: 10 }}>
        <span className="label">How do you want to enter?</span>
        <div className="choice">
          <button aria-pressed={how === 'record'} onClick={() => setHow('record')}>
            <span style={{ fontWeight: 700 }}>Record now</span>
            <span className="small muted">Sing into your phone or laptop. Recommended: the fairest score.</span>
          </button>
          <button aria-pressed={how === 'upload'} onClick={() => setHow('upload')}>
            <span style={{ fontWeight: 700 }}>Upload a recording</span>
            <span className="small muted">A voice memo or audio file you already have.</span>
          </button>
        </div>
      </div>

      {how === 'record' ? <Recorder firstNote={firstNote} disabled={!name.trim()} sending={sending}
        submit={(wav, settings) => send(wav, 'take.wav', 'recorder', settings)} />
        : <Upload disabled={!name.trim()} sending={sending} ranked={Boolean(c.rank_uploads)} submit={f => send(f, f.name, 'upload')} />}
      {!name.trim() && <p className="hint" style={{ marginTop: -24 }}>Enter your name first.</p>}
      {err && <p className="note warn">{err}</p>}
    </div>
  )
}

function Upload({ disabled, sending, ranked, submit }: { disabled: boolean; sending: boolean; ranked: boolean; submit: (f: File) => void }) {
  const [file, setFile] = useState<File | null>(null), [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className={`drop ${over ? 'over' : ''}`} role="button" tabIndex={0} onClick={() => input.current?.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click() } }}
        onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) setFile(f) }}>
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="var(--gold-deep)" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 16V4M6 10l6-6 6 6M4 20h16" /></svg>
        <span style={{ fontWeight: 700 }}>{file ? file.name : 'Drop your audio file here, or choose one'}</span>
        <span className="small muted">{file ? `${(file.size / 1e6).toFixed(1)} MB` : 'MP3, M4A, WAV, OGG or a phone voice memo'}</span>
        <input ref={input} type="file" accept="audio/*,.m4a" hidden onChange={e => setFile(e.target.files?.[0] ?? null)} />
      </div>
      {!ranked && <p className="note gold">In this contest uploaded files go to the judges but aren't ranked, because edited audio can't be ruled out. Record in the app to be ranked.</p>}
      <button className="btn gold big" disabled={disabled || !file || sending} onClick={() => file && submit(file)}>{sending ? 'Sending…' : 'Submit my entry'}</button>
    </div>
  )
}

function Recorder({ firstNote, disabled, sending, submit }: {
  firstNote: number | null; disabled: boolean; sending: boolean; submit: (wav: Blob, settings: Record<string, unknown>) => void
}) {
  const [phase, setPhase] = useState<Phase>('ready')
  const [take, setTake] = useState<{ wav: Blob; seconds: number; url: string; settings: Record<string, unknown> } | null>(null)
  const [level, setLevel] = useState(0), [secs, setSecs] = useState(0), [err, setErr] = useState('')
  const cap = useRef<Capture | null>(null)
  const url = useRef('')
  useEffect(() => () => { cap.current?.cancel(); if (url.current) URL.revokeObjectURL(url.current) }, [])  // leaving mid-take frees the mic
  useEffect(() => {
    if (phase !== 'recording') return
    const t0 = Date.now()
    const t = setInterval(() => { setLevel(cap.current?.level() ?? 0); setSecs((Date.now() - t0) / 1000) }, 100)
    return () => clearInterval(t)
  }, [phase])

  const begin = async () => {
    setErr(''); setPhase('countin')       // leaves 'ready' at once: no second capture on a double click
    try {
      cap.current = await startCapture()
      await startingNoteAndCountIn(firstNote)
      cap.current.arm()
      setPhase('recording')
    } catch (e) {
      cap.current?.cancel(); cap.current = null
      setErr(`The microphone isn't available (${(e as Error).message}). Allow microphone access and try again.`); setPhase('ready')
    }
  }
  const stop = async () => {
    const c = cap.current
    if (!c) return
    cap.current = null                    // a second click does nothing
    const r = await c.stop()
    if (url.current) URL.revokeObjectURL(url.current)
    url.current = URL.createObjectURL(r.wav)
    setTake({ ...r, url: url.current, settings: c.settings }); setPhase('check')
  }

  if (phase === 'ready') return (
    <div className="card stack" style={{ gap: 18 }}>
      <ul className="muted" style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
        <li>Find a quiet room, with no music playing.</li>
        <li>Hold the phone about 30 cm from your mouth. Use its own microphone, not Bluetooth earphones.</li>
        <li>{firstNote !== null ? "You'll hear your first note, then three clicks." : "You'll hear three clicks."} Start singing after the third click.</li>
      </ul>
      <button className="btn gold big" disabled={disabled} onClick={begin}>Start recording</button>
      {err && <p className="note warn">{err}</p>}
    </div>)

  if (phase === 'countin') return (
    <div className="card" style={{ textAlign: 'center', padding: 48 }}>
      <p style={{ fontFamily: 'var(--display)', fontSize: '1.7rem', fontWeight: 650 }}>{firstNote !== null ? 'Listen to your first note…' : 'Get ready…'}</p>
      <p className="muted">Start singing after the third click.</p>
    </div>)

  if (phase === 'recording') return (
    <div className="card stack" style={{ textAlign: 'center', padding: 40, gap: 18, justifyItems: 'center' }}>
      <span className="pill warn" style={{ fontSize: '0.9rem' }}>● Recording</span>
      <div className="display-num" style={{ fontSize: '3.6rem' }}>{Math.floor(secs / 60)}:{String(Math.floor(secs % 60)).padStart(2, '0')}</div>
      <div className="meter" style={{ width: 280, height: 10 }} role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(100, level * 140))}>
        <span style={{ width: `${Math.min(100, level * 140)}%`, background: level > 0.95 ? 'var(--off)' : 'var(--ok)' }} />
      </div>
      <span className="hint">{level > 0.95 ? 'Too loud: move the phone a little further away.' : 'Level looks fine.'}</span>
      <button className="btn ink big" onClick={stop}>Stop recording</button>
    </div>)

  return take && (
    <div className="card stack" style={{ gap: 16 }}>
      <h2>Listen back</h2>
      <audio controls src={take.url} style={{ width: '100%' }} />
      {Boolean(take.settings.processing_on) && <p className="note warn">This browser kept its voice processing on, which can cut note endings. Another browser may record better.</p>}
      {Boolean(take.settings.bluetooth) && <p className="note warn">A Bluetooth microphone was used. The phone's own microphone gives a fairer score.</p>}
      <div className="row">
        <button className="btn gold big" disabled={sending || disabled} onClick={() => submit(take.wav, take.settings)}>{sending ? 'Sending…' : 'Submit my entry'}</button>
        <button className="btn" disabled={sending} onClick={() => { setTake(null); setPhase('ready') }}>Record again</button>
        <span className="hint">{Math.round(take.seconds)} seconds</span>
      </div>
    </div>)
}
