import type { Entry } from './api'
import { PlayButton, ScoreBar } from './ui'

interface Props {
  rows: Entry[]
  open?: (e: Entry) => void        // row click
  me?: number                      // highlight this entry
  admin?: boolean
  empty: string
}

/** Ranked singers: rank, name, score with range, play. Shortlisted ranks are gold. */
export function Leaderboard({ rows, open, me, admin, empty }: Props) {
  if (!rows.length) return <div className="card flat"><p className="muted">{empty}</p></div>
  return (
    <div className="card tight">
      <table>
        <thead><tr>
          <th style={{ width: 70 }}>Rank</th><th>Singer</th><th style={{ width: 230 }}>Score</th>
          <th style={{ width: 170 }} className="hide-s" /><th style={{ width: 60 }}><span className="sr">Listen</span></th>
        </tr></thead>
        <tbody>{rows.map(e => {
          const r = e.result!
          return (
            <tr key={e.id} className={`${open ? 'click' : ''} ${e.id === me ? 'me' : ''}`} tabIndex={open ? 0 : undefined}
              onClick={() => open?.(e)} onKeyDown={k => k.key === 'Enter' && open?.(e)}>
              <td><span className={`rank ${e.shortlist ? 'top' : ''}`}>{e.rank}</span></td>
              <td>
                <div className="row" style={{ gap: 8 }}>
                  <span style={{ fontWeight: 600 }}>{e.singer}</span>
                  {e.id === me && <span className="pill ink">You</span>}
                  {admin && e.source === 'upload' && <span className="pill">Uploaded</span>}
                  {admin && r.flags.length > 0 && <span className="pill warn">{r.flags.length === 1 ? '1 note' : `${r.flags.length} notes`}</span>}
                </div>
              </td>
              <td><ScoreBar r={r} /></td>
              <td className="hide-s">{e.borderline ? <span className="pill gold">Close to the cut-off</span>
                : e.shortlist ? <span className="pill ok">Shortlisted</span> : null}</td>
              <td><PlayButton id={e.id} label={`${e.singer}'s recording`} /></td>
            </tr>)
        })}</tbody>
      </table>
    </div>
  )
}
