import { Fragment } from 'react'
import { type Board, type Entry } from './api'
import { CRITERIA, critName, pct } from './labels'
import { PitchRoll } from './PitchRoll'
import { VoiceRadar } from './Radar'
import { PlayButton, Swatch } from './ui'

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0 }
const tone = (v: number) => (v >= 70 ? 'var(--ok)' : v >= 40 ? 'var(--gold)' : 'var(--off)')

/** Score headline for one entry: big score, rank, shortlist state. */
export function ScoreHead({ e, board, you }: { e: Entry; board: Board | null; you?: boolean }) {
  const r = e.result!
  const row = board?.ranked.find(x => x.id === e.id)
  const n = board?.ranked.length ?? 0
  return (
    <div className="card" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 28, alignItems: 'center' }}>
      <div style={{ textAlign: 'center', minWidth: 130 }}>
        <div className="display-num" style={{ fontSize: '4.6rem' }}>{pct(r.score)}</div>
        <div className="muted small">out of 100</div>
      </div>
      <div className="stack" style={{ gap: 10 }}>
        <div className="row">
          {row && <span className="pill ink">Rank {row.rank} of {n}</span>}
          {row?.borderline ? <span className="pill gold">Close to the cut-off</span>
            : row?.shortlist ? <span className="pill ok">On the shortlist</span>
            : row ? <span className="pill">Not on the shortlist</span> : null}
          {!row && e.source === 'upload' && <span className="pill">Uploaded file: judges listen, not ranked</span>}
          {!row && r.status === 'review' && <span className="pill warn">Judges will listen to check this one</span>}
          {!row && r.status === 'below_bar' && <span className="pill warn">Below the minimum</span>}
        </div>
        <p className="muted">Likely between {pct(Math.max(0, r.score_low))} and {pct(Math.min(1, r.score_high))}.
          {' '}{you ? 'The shortlist goes to the judges, who make the final call.' : `Shortlist: top ${board?.contest.shortlist_n ?? ''}, plus anyone close to the cut-off.`}</p>
        <div className="row"><PlayButton id={e.id} label={`${e.singer}'s recording`} /><span className="small muted">{you ? 'Play your recording' : 'Play the recording'}</span></div>
      </div>
    </div>
  )
}

/** Radar, per-criterion scores and the pitch view: the voice profile. */
export function Profile({ e, board, admin }: { e: Entry; board: Board | null; admin?: boolean }) {
  const r = e.result!
  const crit = Object.entries(r.criteria)
  const field = board?.ranked.length
    ? Object.fromEntries(Object.keys(board.contest.weights).map(k => [k, median(board.ranked.map(x => x.result!.criteria[k]))]))
    : undefined
  const sorted = [...crit].sort((a, b) => b[1] - a[1])
  const best = sorted[0], worst = sorted[sorted.length - 1]
  const notes = [...r.reasons, ...r.flags]

  return (
    <div className="stack" style={{ gap: 24 }}>
      {best && worst && <p style={{ fontSize: '1.2rem', fontFamily: 'var(--display)', fontWeight: 550 }}>
        {worst[1] >= 90 ? 'Strong on every measure.' : `Strongest at ${critName(best[0]).toLowerCase()}. Most room to grow: ${critName(worst[0]).toLowerCase()}.`}</p>}
      {notes.length > 0 && <div className="stack" style={{ gap: 8 }}>
        {notes.map((f, i) => <div key={i} className="note warn">{f.charAt(0).toUpperCase() + f.slice(1)}</div>)}
      </div>}

      <div className="grid-2">
        <div className="card stack">
          <div className="spread"><h2>Voice profile</h2>
            <span className="row small muted" style={{ gap: 14 }}>
              <span className="row" style={{ gap: 6 }}><Swatch c="var(--voice)" />{admin ? 'This singer' : 'You'}</span>
              {field && <span className="row" style={{ gap: 6 }}><Swatch c="var(--ref)" />Typical entry</span>}
            </span></div>
          <VoiceRadar singer={r.criteria} field={field} />
        </div>
        <div className="card stack" style={{ gap: 18 }}>
          <h2>Scores</h2>
          {crit.map(([k, v]) => (
            <div key={k} className="stack" style={{ gap: 5 }}>
              <div className="spread"><span style={{ fontWeight: 600 }}>{critName(k)}</span><span className="display-num" style={{ fontSize: '1.15rem' }}>{Math.round(v)}</span></div>
              <div className="meter"><span style={{ width: `${v}%`, background: tone(v) }} /></div>
              <span className="hint">{CRITERIA[k]?.what}</span>
            </div>))}
        </div>
      </div>

      {r.pitch_line && <section className="card stack">
        <h2>Where the notes landed</h2>
        <p className="muted small">Each bar is a note of the song, moved into the key {admin ? 'this singer' : 'you'} chose. The pink line is the voice. Scroll sideways to follow the song.</p>
        <div className="row small muted" style={{ gap: 16 }}>
          <span className="row" style={{ gap: 6 }}><Swatch c="var(--ok)" box />In tune</span>
          <span className="row" style={{ gap: 6 }}><Swatch c="var(--off)" box />Off the note</span>
          <span className="row" style={{ gap: 6 }}><Swatch c="var(--ref)" box />Not scored</span>
          <span className="row" style={{ gap: 6 }}><Swatch c="var(--voice)" />Voice</span>
        </div>
        <PitchRoll notes={r.pitch_line.notes} line={r.pitch_line.midi_minus_key} hop={r.pitch_line.hop} />
      </section>}

      {admin && <details className="card flat">
        <summary>Recording details</summary>
        <dl className="facts small" style={{ marginTop: 14 }}>
          <dt>Key</dt><dd>{r.key_shift >= 0 ? '+' : ''}{r.key_shift.toFixed(1)} semitones from the reference</dd>
          <dt>Speed</dt><dd>{(1 / r.tempo).toFixed(2)}× the reference</dd>
          <dt>Song covered</dt><dd>{pct(r.coverage)}%</dd>
          <dt>Match confidence</dt><dd>{pct(r.align_confidence)}%</dd>
          <dt>Simple average</dt><dd>{pct(r.weighted_sum)} (for comparison with the TOPSIS score)</dd>
          <dt>Recorded with</dt><dd>{e.source === 'recorder' ? 'the in-app recorder' : 'an uploaded file'}
            {e.recorder?.processing_on ? '; phone voice processing was on' : ''}{e.recorder?.bluetooth ? '; Bluetooth mic' : ''}</dd>
          {Object.entries(r.checks).map(([k, v]) => <Fragment key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{v == null ? 'not measured' : Math.round(v * 100) / 100}</dd></Fragment>)}
        </dl>
      </details>}
    </div>
  )
}
