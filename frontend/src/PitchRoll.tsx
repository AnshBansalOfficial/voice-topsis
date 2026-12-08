import { midiName, type PitchLine } from './api'

// The judge's evidence: reference notes as bars, the singer's pitch line over them.
// Bars are drawn in the singer's own key (key shift removed) on the singer's timeline.

const PX_PER_S = 70
const ROW = 14            // px per semitone
const IN_TUNE = 25        // cents

interface Props {
  notes: { t0: number; t1: number; ref_midi: number; err_cents?: number | null; scored?: boolean; sung_midi?: number | null }[]
  line?: PitchLine['midi_minus_key']
  hop?: number
}

export function PitchRoll({ notes, line, hop = 0.01 }: Props) {
  if (!notes.length) return <p className="muted">No notes to show.</p>
  const lo = Math.floor(Math.min(...notes.map(n => n.ref_midi))) - 3
  const hi = Math.ceil(Math.max(...notes.map(n => n.ref_midi))) + 3
  const t0 = Math.max(0, notes[0].t0 - 1)
  const t1 = notes[notes.length - 1].t1 + 1
  const W = (t1 - t0) * PX_PER_S, H = (hi - lo) * ROW
  const x = (t: number) => (t - t0) * PX_PER_S
  const y = (m: number) => (hi - m) * ROW

  const rows = []
  for (let m = lo; m <= hi; m++) {
    const c = m % 12 === 0
    rows.push(<line key={m} x1={0} x2={W} y1={y(m)} y2={y(m)} stroke="var(--rule)" strokeWidth={c ? 1 : 0.5} />)
    if (c) rows.push(<text key={`t${m}`} x={4} y={y(m) - 3} fontSize={10} fill="var(--muted)">{midiName(m)}</text>)
  }

  let path = ''
  if (line) {
    let pen = false
    line.forEach((v, i) => {
      const t = i * hop
      if (v === null || t < t0 || t > t1 || v < lo - 2 || v > hi + 2) { pen = false; return }
      path += `${pen ? 'L' : 'M'}${x(t).toFixed(1)},${y(v).toFixed(1)}`
      pen = true
    })
  }

  return (
    <div style={{ overflowX: 'auto', border: '1px solid var(--rule)', borderRadius: 'var(--radius-m)', background: 'var(--surface)' }}>
      <svg width={W} height={H} role="img" aria-label="Singer's pitch over the reference notes">
        {rows}
        {notes.map((n, i) => {
          const off = n.err_cents != null && Math.abs(n.err_cents) > IN_TUNE
          const stroke = n.err_cents == null ? 'var(--ref)' : off ? 'var(--off)' : 'var(--ok)'
          return (
            <rect key={i} x={x(n.t0)} y={y(n.ref_midi) - ROW * 0.45} width={Math.max(2, x(n.t1) - x(n.t0) - 2)}
              height={ROW * 0.9} rx={3} fill="var(--ref-soft)" stroke={stroke} strokeWidth={n.err_cents == null ? 1 : 1.6}
              opacity={n.scored === false ? 0.45 : 1}>
              <title>{`${midiName(n.ref_midi)}${n.err_cents != null ? `, sung ${n.err_cents > 0 ? '+' : ''}${n.err_cents} cents` : n.scored === false ? ', not scored' : ''}`}</title>
            </rect>
          )
        })}
        {path && <path d={path} fill="none" stroke="var(--voice)" strokeWidth={1.6} strokeLinejoin="round" />}
      </svg>
    </div>
  )
}
