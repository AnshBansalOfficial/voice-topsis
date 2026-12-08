import { useEffect, useState } from 'react'
import { AdminContest } from './admin/AdminContest'
import { AdminEntry } from './admin/AdminEntry'
import { AdminHome } from './admin/AdminHome'
import { NewContest } from './admin/NewContest'
import { Weights } from './admin/Weights'
import { ContestPage } from './singer/ContestPage'
import { Enter } from './singer/Enter'
import { EntryPage } from './singer/EntryPage'
import { Home } from './singer/Home'

// Hash routes. Singer: #/  #/c/:id  #/c/:id/enter  #/e/:id
// Admin:  #/admin  #/admin/new  #/admin/weights  #/admin/c/:id[/:tab]  #/admin/e/:id
const read = () => location.hash.replace(/^#/, '') || '/'

export default function App() {
  const [path, setPath] = useState(read)
  useEffect(() => {
    const on = () => { setPath(read()); window.scrollTo(0, 0) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const go = (p: string) => { location.hash = p }
  const admin = path.startsWith('/admin')

  return (
    <>
      <header className="bar">
        <div className="wrap">
          <a className="brand" href={admin ? '#/admin' : '#/'}>
            <svg width="26" height="22" viewBox="0 0 26 22" aria-hidden>
              <rect x="0" y="14" width="7" height="5" rx="2.5" fill="var(--gold)" />
              <rect x="9" y="8" width="7" height="5" rx="2.5" fill="var(--gold)" />
              <rect x="18" y="2" width="8" height="5" rx="2.5" fill="var(--ink)" />
            </svg>
            Voice TOPSIS {admin && <small>Admin</small>}
          </a>
          <nav className="switch" aria-label="View">
            <a href="#/" aria-current={!admin ? 'page' : undefined}>Singer</a>
            <a href="#/admin" aria-current={admin ? 'page' : undefined}>Admin</a>
          </nav>
        </div>
      </header>
      <main className="wrap"><Route path={path} go={go} key={path.split('/').slice(0, 4).join('/')} /></main>
    </>
  )
}

function Route({ path, go }: { path: string; go: (p: string) => void }) {
  const p = path.split('/').filter(Boolean)
  const n = Number(p[p[0] === 'admin' ? 2 : 1])
  if (p[0] === 'admin') {
    if (p[1] === 'new') return <NewContest go={go} />
    if (p[1] === 'weights') return <Weights />
    if (p[1] === 'c' && n) {
      const tab = (['shortlist', 'ranked', 'entries', 'settings'] as const).find(t => t === p[3]) ?? 'shortlist'
      return <AdminContest id={n} tab={tab} go={go} />
    }
    if (p[1] === 'e' && n) return <AdminEntry id={n} go={go} />
    return <AdminHome go={go} />
  }
  if (p[0] === 'c' && n) return p[2] === 'enter' ? <Enter id={n} go={go} /> : <ContestPage id={n} />
  if (p[0] === 'e' && n) return <EntryPage id={n} />
  return <Home />
}
