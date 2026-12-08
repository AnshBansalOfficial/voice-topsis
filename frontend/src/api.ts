export type Weights = Record<string, number>

export interface Config { styles: Record<string, string>; criteria: Record<string, string>; weights: Weights }
export interface WeightLog { version: number; weights_json: string; reason: string; at: number }
export interface SongSummary { id: number; title: string; source: string }
export interface RefNote { start: number; end: number; midi: number }
export interface Song extends SongSummary { duration: number; notes: RefNote[]; phrases: [number, number][] }

export interface Contest {
  id: number; name: string; description: string; song_id: number; song_title: string; preset: string
  fixed_key: number; drone_allowed: number; rank_uploads: number
  weights: Weights; shortlist_n: number; status: 'draft' | 'open' | 'closed'
  entries?: number; scoring?: number; last_entry?: number | null; created: number
}

export interface PitchLine {
  hop: number
  midi_minus_key: (number | null)[]
  notes: { t0: number; t1: number; ref_midi: number; sung_midi: number | null; scored: boolean }[]
}

export interface Result {
  status: 'ranked' | 'below_bar' | 'review' | 'rejected'
  reasons: string[]; criteria: Record<string, number>
  score: number; score_low: number; score_high: number; weighted_sum: number
  key_shift: number; tempo: number; coverage: number; align_confidence: number
  checks: Record<string, number | null>; flags: string[]; pitch_line?: PitchLine
}

export interface Entry {
  id: number; contest_id: number; singer: string; source: 'recorder' | 'upload'
  state: 'queued' | 'scoring' | 'scored' | 'failed'; stage: string | null; error: string | null
  result: Result | null; recorder: Record<string, unknown> | null; created: number
  rank?: number; shortlist?: boolean; borderline?: boolean
}

export interface Board {
  contest: Contest; cutoff: number | null; ranked: Entry[]; review: Entry[]; below_bar: Entry[]
  rejected: Entry[]; uploaded: Entry[]; pending: Entry[]; failed: Entry[]
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init)
  if (!r.ok) {
    let msg = `${r.status}`
    try { msg = (await r.json()).detail ?? msg } catch { /* not json */ }
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg))
  }
  return r.json() as Promise<T>
}
const json = (method: string, body: unknown): RequestInit =>
  ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const api = {
  config: () => call<Config>('/api/config'),
  songs: () => call<SongSummary[]>('/api/songs'),
  song: (id: number) => call<Song>(`/api/songs/${id}`),
  addMidi: (title: string, file: File) => {
    const f = new FormData(); f.append('title', title); f.append('file', file)
    return call<Song>('/api/songs/midi', { method: 'POST', body: f })
  },
  contests: () => call<Contest[]>('/api/contests'),
  contest: (id: number) => call<Contest>(`/api/contests/${id}`),
  createContest: (c: Partial<Contest>) => call<Contest>('/api/contests', json('POST', c)),
  weights: () => call<{ weights: Weights; log: WeightLog[] }>('/api/weights'),
  setWeights: (weights: Weights, reason: string) =>
    call<{ weights: Weights; log: WeightLog[] }>('/api/weights', json('PUT', { weights, reason })),
  editContest: (id: number, body: Partial<Pick<Contest, 'name' | 'description' | 'shortlist_n'>> & { rank_uploads?: boolean }) =>
    call<Contest>(`/api/contests/${id}`, json('PATCH', body)),
  deleteEntry: (id: number) => call<{ deleted: number }>(`/api/entries/${id}`, { method: 'DELETE' }),
  rescore: (id: number) => call<{ id: number }>(`/api/entries/${id}/rescore`, { method: 'POST' }),
  setStatus: (id: number, s: string) => call<Contest>(`/api/contests/${id}/status/${s}`, { method: 'POST' }),
  submit: (cid: number, singer: string, source: string, file: Blob, name: string, recorder?: object) => {
    const f = new FormData()
    f.append('singer', singer); f.append('source', source); f.append('file', file, name)
    if (recorder) f.append('recorder', JSON.stringify(recorder))
    return call<{ id: number }>(`/api/contests/${cid}/entries`, { method: 'POST', body: f })
  },
  board: (cid: number) => call<Board>(`/api/contests/${cid}/leaderboard`),
  entry: (id: number) => call<Entry>(`/api/entries/${id}`),
  audioUrl: (id: number) => `/api/entries/${id}/audio`,
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const midiName = (m: number) => `${NOTE_NAMES[Math.round(m) % 12]}${Math.floor(Math.round(m) / 12) - 1}`
export const PRESET_LABELS: Record<string, string> = {
  western_pop: 'Western pop', western_classical: 'Western classical',
  indian_film: 'Indian film', indian_classical: 'Indian classical',
}

/** Entries this browser submitted (no login): shown as "Your entries" on the singer home page. */
export interface Mine { id: number; contest_id: number; singer: string }
export const mine = {
  all: (): Mine[] => { try { return JSON.parse(localStorage.getItem('vt.mine') ?? '[]') } catch { return [] } },
  add: (m: Mine) => localStorage.setItem('vt.mine', JSON.stringify([m, ...mine.all()].slice(0, 30))),
}

const songCache = new Map<number, Promise<Song>>()
export const songOnce = (id: number) => {
  if (!songCache.has(id)) songCache.set(id, api.song(id))
  return songCache.get(id)!
}
