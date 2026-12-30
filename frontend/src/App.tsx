import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { api } from './api'
import { useAuth } from './auth'
import GamePage from './pages/GamePage'
import { useTheme } from './theme'
import { useUnits } from './units'
import Join from './pages/Join'
import Login from './pages/Login'
import Register from './pages/Register'
import type { Game } from './types'

export default function App() {
  const { user, loading, logout } = useAuth()

  if (loading) return <main className="center-card"><p>Loading…</p></main>

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <Register />} />
      <Route path="/join/:token" element={<Join />} />
      <Route
        path="/"
        element={
          user ? (
            <Home onLogout={logout} />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function Home({ onLogout }: { onLogout: () => void }) {
  const { user } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const { units, setUnits } = useUnits()
  const navigate = useNavigate()
  const [games, setGames] = useState<Game[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [autoApprove, setAutoApprove] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await api.listGames()
      setGames(data)
      setSelectedId((prev) => prev ?? data[0]?.id ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load games')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function createGame(e: FormEvent) {
    e.preventDefault()
    setError('')
    try {
      const g = await api.createGame({ title, description: description || null, auto_approve_points: autoApprove })
      setTitle('')
      setDescription('')
      setSelectedId(g.id)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create game')
    }
  }

  const selected = games.find((g) => g.id === selectedId) ?? null
  const isGM = user?.role === 'gm'

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <h1>🗺️ Scav</h1>
          <p className="muted small">
            {user?.name} · {isGM ? 'Game Master' : 'Hunter'}
          </p>
        </div>
        <div className="topbar-actions">
          <div className="unit-toggle" role="group" aria-label="Distance units">
            <button
              type="button"
              className={units === 'metric' ? 'unit-active' : ''}
              aria-pressed={units === 'metric'}
              onClick={() => setUnits('metric')}
            >
              Metric
            </button>
            <button
              type="button"
              className={units === 'imperial' ? 'unit-active' : ''}
              aria-pressed={units === 'imperial'}
              onClick={() => setUnits('imperial')}
            >
              Imperial
            </button>
          </div>
          <button type="button" className="btn-ghost icon-btn" onClick={toggleTheme} aria-label="Toggle dark mode" title="Toggle dark mode">
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
          <button type="button" className="btn-ghost" onClick={() => { onLogout(); navigate('/login') }}>Log out</button>
        </div>
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      <div className="layout">
        <aside className="sidebar">
          <h2>{isGM ? 'My games' : 'My hunts'}</h2>
          {games.length === 0 && (
            <p className="muted">
              {isGM ? 'Create your first game below.' : 'You have not joined any game yet. Ask your game master for a signup link.'}
            </p>
          )}
          <ul className="plain-list">
            {games.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  className={g.id === selectedId ? 'game-btn active' : 'game-btn'}
                  onClick={() => setSelectedId(g.id)}
                >
                  <strong>{g.title}</strong>
                  <span className="muted small">
                    {g.task_count} tasks · {g.member_count} hunters
                    {!g.is_owner ? ` · ${g.completed_count} done` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {isGM && (
            <form onSubmit={createGame} className="side-form">
              <h3>New game</h3>
              <label>Title<input required value={title} onChange={(e) => setTitle(e.target.value)} /></label>
              <label>Description<textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
              <label className="row check-label">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  onChange={(e) => setAutoApprove(e.target.checked)}
                />
                Auto-approve points (inside circle only; off = GM verifies each photo)
              </label>
              <button type="submit">Create game</button>
            </form>
          )}
        </aside>

        <main className="content">
          {selected ? (
            <GamePage
              key={selected.id}
              game={selected}
              onDeleted={() => {
                setSelectedId(null)
                void load()
              }}
              onGameChanged={() => void load()}
            />
          ) : (
            <p className="muted">Select or create a game to get started.</p>
          )}
        </main>
      </div>
    </div>
  )
}
