// Plain-language names and wording, shared by every screen.

export const CRITERIA: Record<string, { name: string; what: string }> = {
  intonation: { name: 'Intonation', what: 'How close each note is to the song’s tune.' },
  key: { name: 'Key', what: 'Stays in one key without drifting flat or sharp.' },
  rhythm: { name: 'Rhythm', what: 'Notes start on time, without rushing or dragging.' },
  stability: { name: 'Steady notes', what: 'Long notes are held steady, not wobbling.' },
  vibrato: { name: 'Vibrato', what: 'Natural, controlled vibrato on long notes.' },
  contour: { name: 'Melody shape', what: 'Follows the melody’s shape, including ornaments.' },
}
export const critName = (k: string) => CRITERIA[k]?.name ?? k

export const PRESETS: Record<string, string> = {
  western_pop: 'Western pop', western_classical: 'Western classical',
  indian_film: 'Indian film', indian_classical: 'Indian classical',
}

export const STATUS: Record<string, string> = { draft: 'Draft', open: 'Open', closed: 'Results out' }

export const GROUPS: Record<string, { title: string; why: string }> = {
  review: { title: 'Listen to these', why: 'The recording could not be matched to the song reliably, so the score may be wrong.' },
  uploaded: { title: 'Uploaded files', why: 'This contest ranks only in-app recordings: editing can’t be ruled out in a file.' },
  below_bar: { title: 'Below the minimum', why: 'Sang too little of the song, or too far off the tune.' },
  rejected: { title: 'Failed the recording check', why: 'Silent, too noisy, too short or distorted.' },
  pending: { title: 'Being scored', why: 'Scores appear here in under a minute.' },
  failed: { title: 'Could not be processed', why: 'Something went wrong reading the file.' },
}

/** Analysis steps in the order the scorer runs them (backend stage names). */
export const STAGES: { key: string; label: string }[] = [
  { key: 'queued', label: 'Recording received' },
  { key: 'pitch', label: 'Tracking your pitch, note by note' },
  { key: 'checks', label: 'Checking the recording quality' },
  { key: 'align', label: 'Finding your key and lining you up with the song' },
  { key: 'notes', label: 'Measuring every note' },
  { key: 'score', label: 'Working out your score' },
]

/** One tint + one line colour per contest, so each contest is recognisable at a glance. */
const HUES = [
  { bg: '#ecebfd', line: '#4f46c8' }, { bg: '#ffefd6', line: '#c26a00' }, { bg: '#dff3ec', line: '#0f7a5c' },
  { bg: '#fde4ec', line: '#c2255c' }, { bg: '#dfecfb', line: '#2563b8' }, { bg: '#f6f0d2', line: '#8a6d00' },
]
export const hue = (id: number) => HUES[(id - 1) % HUES.length]

export const pct = (x: number) => Math.round(x * 100)
export const songName = (t: string) => t.split(' (')[0]
export const ago = (t: number) => {
  const s = Date.now() / 1000 - t
  if (s < 90) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
