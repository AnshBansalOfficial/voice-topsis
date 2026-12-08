import { useEffect, useRef, useState } from 'react'
import { api, songOnce, type Config, type Song, type SongSummary, type Weights } from '../api'
import { playNotes } from '../audio'
import { critName } from '../labels'
import { PitchRoll } from '../PitchRoll'
import { Loading } from '../ui'

export function NewContest({ go }: { go: (h: string) => void }) {
  const [cfg, setCfg] = useState<Config | null>(null)
  const [songs, setSongs] = useState<SongSummary[]>([])
  const [song, setSong] = useState<Song | null>(null)
  const [name, setName] = useState(''), [desc, setDesc] = useState('')
  const [preset, setPreset] = useState('western_pop')
  const [fixed, setFixed] = useState(false), [drone, setDrone] = useState(false), [n, setN] = useState(10)
  const [rankUploads, setRankUploads] = useState(true), [openNow, setOpenNow] = useState(true)
  const [err, setErr] = useState(''), [saving, setSaving] = useState(false)
  const latest = useRef(0)                 // ignore song responses that arrive out of order
  const pickSong = (id: number) => {
    stop.current?.(); stop.current = null
    const n = ++latest.current
    songOnce(id).then(s => { if (n === latest.current) setSong(s) }).catch(x => setErr(x.message))
  }
  const stop = useRef<(() => void) | null>(null)

  const loadSongs = (pick?: number) => api.songs().then(s => {
    setSongs(s)
    const id = pick ?? s[0]?.id
    if (id) pickSong(id)
  }).catch(x => setErr(x.message))
  useEffect(() => {
    api.config().then(setCfg).catch(x => setErr(x.message))
    void loadSongs()
    return () => stop.current?.()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!cfg) return <Loading err={err} />

  const submit = async () => {
    if (!song || !name.trim() || saving) return
    setSaving(true); setErr('')
    let created = 0
    try {
      const c = await api.createContest({ name: name.trim(), description: desc.trim(), song_id: song.id, preset,
        fixed_key: fixed, drone_allowed: drone, shortlist_n: n, rank_uploads: rankUploads } as never)
      created = c.id
      if (openNow) await api.setStatus(c.id, 'open')
      go(`/admin/c/${c.id}`)
    } catch (x) {
      if (created) go(`/admin/c/${created}/settings`)     // made, but not opened: open it from there
      else { setErr((x as Error).message); setSaving(false) }
    }
  }

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <a href="#/admin" className="btn quiet" style={{ justifySelf: 'start', marginBottom: -24 }}>All contests</a>
      <h1>New contest</h1>

      <section className="card stack" style={{ gap: 18 }}>
        <h2>About the contest</h2>
        <div className="field"><label htmlFor="c-name">Name</label>
          <input id="c-name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Delhi auditions, round 1" /></div>
        <div className="field"><label htmlFor="c-desc">Short description for singers</label>
          <textarea id="c-desc" value={desc} onChange={e => setDesc(e.target.value)} placeholder="Who it's for and what to sing." /></div>
      </section>

      <section className="card stack" style={{ gap: 16 }}>
        <h2>The song</h2>
        <div className="row">
          <select value={song?.id ?? ''} onChange={e => pickSong(Number(e.target.value))} aria-label="Song" style={{ flex: 1 }}>
            {songs.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
          {song && <button className="btn" onClick={() => { stop.current?.(); stop.current = playNotes(song.notes) }}>Play the tune</button>}
          {song && <button className="btn quiet" onClick={() => stop.current?.()}>Stop</button>}
        </div>
        {song && <>
          <p className="hint">{song.notes.length} notes, {Math.round(song.duration)} seconds. Every entry is compared with this tune: listen once to check it.</p>
          <PitchRoll notes={song.notes.map(x => ({ t0: x.start, t1: x.end, ref_midi: x.midi }))} />
        </>}
        <details><summary className="small">Add a song from a MIDI file</summary><AddMidi added={id => void loadSongs(id)} /></details>
      </section>

      <section className="card stack" style={{ gap: 18 }}>
        <h2>Rules</h2>
        <div className="grid-2">
          <div className="field"><label htmlFor="c-style">Singing style</label>
            <select id="c-style" value={preset} onChange={e => setPreset(e.target.value)}>
              {Object.entries(cfg.styles).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select></div>
          <div className="field"><label htmlFor="c-key">Key</label>
            <select id="c-key" value={fixed ? 'fixed' : 'free'} onChange={e => setFixed(e.target.value === 'fixed')}>
              <option value="free">Any key: singers choose</option>
              <option value="fixed">The written key: singers hear their first note</option>
            </select></div>
          <div className="field"><label htmlFor="c-n">Shortlist size</label>
            <input id="c-n" type="number" min={1} value={n} onChange={e => setN(Math.max(1, Number(e.target.value)))} />
            <span className="hint">How many singers the judges will hear.</span></div>
          {preset.startsWith('indian') && <div className="field"><label htmlFor="c-drone">Tanpura drone</label>
            <select id="c-drone" value={drone ? 'y' : 'n'} onChange={e => setDrone(e.target.value === 'y')}>
              <option value="n">Not allowed</option><option value="y">Allowed in earphones</option>
            </select></div>}
        </div>
        <Toggle on={rankUploads} set={setRankUploads} label="Rank uploaded files"
          hint="Off: only in-app recordings are ranked; uploads go to the judges unranked, because edited audio can't be ruled out." />
      </section>

      <p className="muted small">Entries are scored with the global weights ({Object.entries(cfg.weights).map(([k, v]) => `${critName(k)} ${v}`).join(', ')}). <a href="#/admin/weights">Change them</a> for every contest.</p>

      <div className="row" style={{ gap: 16 }}>
        <button className="btn gold big" disabled={!song || !name.trim() || saving} onClick={submit}>{saving ? 'Creating…' : openNow ? 'Create and open for entries' : 'Create as draft'}</button>
        <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={openNow} onChange={e => setOpenNow(e.target.checked)} />Open for entries now</label>
        {!name.trim() && <span className="hint">Give the contest a name to continue.</span>}
        {err && <span className="err small">{err}</span>}
      </div>
    </div>
  )
}

export function Toggle({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label style={{ display: 'grid', gridTemplateColumns: '18px 1fr', gap: 12, alignItems: 'start', cursor: 'pointer' }}>
      <input type="checkbox" checked={on} onChange={e => set(e.target.checked)} style={{ marginTop: 3 }} />
      <span className="stack" style={{ gap: 2 }}><span style={{ fontWeight: 600 }}>{label}</span><span className="hint">{hint}</span></span>
    </label>
  )
}

export function WeightSliders({ w, onChange, disabled }: { w: Weights; onChange: (w: Weights) => void; disabled?: boolean }) {
  const t = Object.values(w).reduce((a, b) => a + b, 0) || 1
  return (
    <div className="stack" style={{ gap: 12, maxWidth: 560 }}>
      {Object.entries(w).map(([k, v]) => (
        <div key={k} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 48px', gap: 14, alignItems: 'center' }}>
          <label htmlFor={`w-${k}`} className="small" style={{ fontWeight: 600 }}>{critName(k)}</label>
          <input id={`w-${k}`} type="range" min={0} max={60} value={v} disabled={disabled}
            onChange={e => onChange({ ...w, [k]: Number(e.target.value) })} />
          <span className="small num" style={{ textAlign: 'right' }}>{Math.round((v / t) * 100)}%</span>
        </div>))}
    </div>
  )
}

function AddMidi({ added }: { added: (id: number) => void }) {
  const [title, setTitle] = useState(''), [file, setFile] = useState<File | null>(null), [err, setErr] = useState('')
  return (
    <div className="row" style={{ marginTop: 12 }}>
      <input placeholder="Song title" value={title} onChange={e => setTitle(e.target.value)} aria-label="Song title" />
      <input type="file" accept=".mid,.midi" onChange={e => setFile(e.target.files?.[0] ?? null)} aria-label="MIDI file" />
      <button className="btn" disabled={!file || !title.trim()}
        onClick={() => file && api.addMidi(title.trim(), file).then(s => { setTitle(''); setFile(null); setErr(''); added(s.id) }).catch(x => setErr(x.message))}>Add song</button>
      {err && <span className="err small">{err}</span>}
    </div>
  )
}
