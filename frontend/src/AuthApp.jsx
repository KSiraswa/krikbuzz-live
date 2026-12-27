import { useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, LockKeyhole, LogOut, Mail, UserRound } from 'lucide-react'
import Starter from './App.jsx'
import Cricket from './Cricket.jsx'
import { authRequest, getToken, saveToken } from './auth'
import { offlineCard } from './offline'
import MatchReport from './MatchReport'
import '@fontsource-variable/manrope'
import '@fontsource/barlow-condensed/latin-800-italic.css'
import './auth.css'
import './fan.css'

function Home() {
  if (getToken()) return <ProtectedPage section="home" />
  return <main className="welcome">
    <title>Krikbuzz Live | Cricket match centre</title>
    <header>
      <div className="brand"><img src="/ball.svg" alt="" width="42" />Krikbuzz <span>Live</span></div>
      <Link to="/login">Log in <ArrowRight /></Link>
    </header>
    <section>
      <div>
        <h1>Every ball.<br /><em>Every moment.</em></h1>
        <p>Follow your teams with live scores, full scorecards and ball-by-ball commentary.</p>
        <Link to="/signup">Create an account <ArrowRight /></Link>
      </div>
      <img className="welcome-art" src="/stadium.svg" alt="" />
    </section>
  </main>
}

function Layout({ children }) {
  return (
    <main className="auth-layout">
      <aside className="matchday">
        <div className="brand">
          <img src="/ball.svg" alt="" width="44" height="44" />
          Krikbuzz <span>Live</span>
        </div>
        <div className="headline">Every ball.<br /><em>Every moment.</em></div>
        <img className="stadium" src="/stadium.svg" alt="" />
      </aside>
      <section className="auth-content">
        <div className="auth-panel">{children}</div>
      </section>
    </main>
  )
}

function AuthForm({ signup = false }) {
  const { state } = useLocation()
  const [visible, setVisible] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(state?.notice || '')
  const navigate = useNavigate()

  if (getToken()) return <Navigate to="/" replace />

  async function submit(event) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const body = Object.fromEntries(new FormData(form))
    if (new TextEncoder().encode(body.password).length > 72) {
      setError('Use a shorter password. The limit is 72 UTF-8 bytes.')
      return
    }
    setPending(true)
    setError('')
    try {
      const { token } = await authRequest(signup ? 'signup' : 'login', { body })
      saveToken(token)
      form.reset()
      navigate('/', { replace: true })
    } catch (err) {
      setError(err.reason || 'Could not connect. Please try again.')
      setPending(false)
    }
  }

  return (
    <Layout>
      <title>{signup ? 'Sign up' : 'Log in'} | Krikbuzz Live</title>
      <h1>{signup ? 'Create account' : 'Welcome back'}</h1>
      <p>{signup ? 'Join Krikbuzz Live as a fan.' : 'Log in to your Krikbuzz Live account.'}</p>
      <form onSubmit={submit}>
        {signup && <div>
          <label htmlFor="name">Name</label>
          <div className="field">
            <UserRound />
            <input id="name" name="name" autoComplete="name" placeholder="Your full name"
              maxLength={80} required />
          </div>
        </div>}
        <div>
          <label htmlFor="email">Email address</label>
          <div className="field">
            <Mail />
            <input id="email" name="email" type="email" autoComplete="email"
              placeholder="you@example.com" maxLength={254} required />
          </div>
        </div>
        <div>
          <label htmlFor="password">Password</label>
          <div className="field">
            <LockKeyhole />
            <input id="password" name="password" type={visible ? 'text' : 'password'}
              autoComplete={signup ? 'new-password' : 'current-password'}
              minLength={signup ? 8 : undefined} required
              placeholder={signup ? 'At least 8 characters' : 'Enter your password'} />
            <button type="button" className="reveal" onClick={() => setVisible(!visible)}
              aria-label={visible ? 'Hide password' : 'Show password'}>
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={pending}>
          {pending ? 'Please wait…' : signup ? 'Create account' : 'Log in'} <ArrowRight />
        </button>
      </form>
      <p className="switch">
        {signup ? 'Already have an account? ' : 'New to Krikbuzz Live? '}
        <Link to={signup ? '/login' : '/signup'}>{signup ? 'Log in' : 'Create an account'}</Link>
      </p>
    </Layout>
  )
}

function ProtectedPage({ admin = false, section }) {
  const [user, setUser] = useState(null)
  const [error, setError] = useState('')
  const [networkError, setNetworkError] = useState(false)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const token = getToken()

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])
    let expiry
    authRequest(admin ? 'admin' : 'me', { token, signal }).then(({ user }) => {
      if (controller.signal.aborted) return
      setNetworkError(false)
      setUser(user)
      // Only use the expiry for UI timing. The server verifies the signature and role.
      const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
      const { exp } = JSON.parse(atob(payload))
      expiry = setTimeout(() => {
        saveToken(null)
        navigate('/login', { replace: true })
      }, Math.max(0, exp * 1000 - Date.now()))
    }).catch(err => {
      if (controller.signal.aborted) return
      if (err.status === 401) {
        saveToken(null)
        navigate('/login', { replace: true })
      } else if (err.status === 403) {
        navigate('/account', { replace: true })
      } else {
        setNetworkError(!err.status)
        setError('Unable to load your account. Please try again.')
      }
    })
    return () => {
      controller.abort()
      clearTimeout(expiry)
    }
  }, [admin, navigate, token])

  if (!token) return <Navigate to="/login" replace />

  const card = error && (networkError || !navigator.onLine) && offlineCard(token, location.pathname)
  if (card) return <main className="cricket">
    <div className="scoreboard">
      <h1>Offline scorecard</h1>
      <p role="status">Last saved {new Date(card.saved).toLocaleString()}. Live updates are paused.</p>
      <button className="green-btn" onClick={() => location.reload()}>Retry connection</button>
      <button className="green-btn" onClick={logout} disabled={busy}>Log out</button>
      <MatchReport state={card.state} view="scorecard" />
    </div>
  </main>

  async function logout() {
    setBusy(true)
    let notice
    try {
      await authRequest('logout', { token })
    } catch (err) {
      if (err.status !== 401) {
        notice = 'Logged out in this tab. Server logout could not be confirmed.'
      }
    }
    saveToken(null)
    navigate('/login', { replace: true, state: { notice } })
  }

  if (section && user) {
    return <Cricket section={section} user={user} logout={logout} busy={busy} />
  }

  return (
    <Layout>
      <title>Account | Krikbuzz Live</title>
      {!user && !error && <p role="status">Checking your session…</p>}
      {user && <>
        <h1>Your account</h1>
        <p>Signed in to Krikbuzz Live</p>
        <dl>
          <dt>Name</dt><dd>{user.name}</dd>
          <dt>Email</dt><dd>{user.email}</dd>
          <dt>Role</dt><dd>{user.role === 'ADMIN' ? 'Admin' : 'Fan'}</dd>
        </dl>
        <p className="cricket-link"><Link to="/">Explore cricket <ArrowRight /></Link></p>
        {user.role === 'ADMIN' && <Link to="/admin">Open admin page</Link>}
      </>}
      {error && <p role="alert">{error}</p>}
      {!user && error && <button className="retry" onClick={() => location.reload()}>Retry</button>}
      {(user || error) && <button className="primary" onClick={logout} disabled={busy}>
        {busy ? 'Logging out…' : 'Log out'} <LogOut />
      </button>}
    </Layout>
  )
}

export default function AuthApp() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/history" element={<ProtectedPage section="history" />} />
      <Route path="/login" element={<AuthForm key="login" />} />
      <Route path="/signup" element={<AuthForm key="signup" signup />} />
      <Route path="/register" element={<Navigate to="/signup" replace />} />
      <Route path="/account" element={<ProtectedPage key="account" />} />
      <Route path="/admin" element={<ProtectedPage key="admin" admin section="admin" />} />
      <Route path="/admin/matches/:matchId" element={<ProtectedPage key="admin" admin section="admin" />} />
      <Route path="/matches/:matchId/live" element={<ProtectedPage key="live" section="live" />} />
      <Route path="/matches/:matchId/scorecard" element={<ProtectedPage key="scorecard" section="scorecard" />} />
      <Route path="/matches/:matchId/commentary" element={<ProtectedPage key="commentary" section="commentary" />} />
      <Route path="/matches/:matchId/insights" element={<ProtectedPage key="insights" section="insights" />} />
      {['teams', 'players', 'matches'].map(section => (
        <Route key={section} path={'/' + section} element={<ProtectedPage key="cricket" section={section} />} />
      ))}
      <Route path="/starter" element={<Starter />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}
