import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'

export default function Join() {
  const { token } = useParams<{ token: string }>()
  const { register, user } = useAuth()
  const navigate = useNavigate()
  const [gameTitle, setGameTitle] = useState<string | null>(null)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [teamName, setTeamName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!token) return
    if (user) {
      navigate('/')
      return
    }
    api
      .inviteInfo(token)
      .then((info) => setGameTitle(info.game_title))
      .catch(() => setLoadError('This signup link is invalid or has been rotated. Ask your game master for a fresh link.'))
  }, [token, user, navigate])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!token) return
    setError('')
    setBusy(true)
    try {
      await register({ name, email, password, invite_token: token, team_name: teamName || undefined })
      navigate('/')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="center-card">
      <h1>Join scavenger hunt</h1>
      {loadError ? (
        <p className="error" role="alert">{loadError}</p>
      ) : (
        <>
          <p className="muted">
            You're joining <strong>{gameTitle ?? '…'}</strong> as a hunter. Create your account to play.
          </p>
          <form onSubmit={onSubmit}>
            <label>
              Name
              <input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </label>
            <label>
              Team name (optional)
              <input value={teamName} onChange={(e) => setTeamName(e.target.value)} />
            </label>
            <label>
              Email
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </label>
            <label>
              Password
              <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit" className="btn-block" disabled={busy || !gameTitle}>{busy ? 'Joining…' : 'Create account & join'}</button>
          </form>
        </>
      )}
      <p>
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </main>
  )
}
