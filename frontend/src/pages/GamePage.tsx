import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Camera, Copy, ImagePlus, MapPin, Trophy } from 'lucide-react'
import { api, ApiError } from '../api'
import { useAuth } from '../auth'
import { useUnits } from '../units'
import PhotoLightbox from '../components/PhotoLightbox'
import PhotoThumb from '../components/PhotoThumb'
import TaskMap from '../components/TaskMap'
import TaskPicker from '../components/TaskPicker'
import type { Game, LeaderboardEntry, Member, Submission, Task } from '../types'
import { formatDateTime, formatDistance, getMyLocation, parseTags } from '../utils'

const sortOptions = [
  { value: 'newest', label: 'Newest first' },
  { value: 'nearest', label: 'Closest to me' },
  { value: 'points', label: 'Most points' },
  { value: 'title', label: 'Title A–Z' },
]

export default function GamePage({
  game,
  onDeleted,
  onGameChanged,
}: {
  game: Game
  onDeleted: () => void
  onGameChanged?: () => void
}) {
  const { user } = useAuth()
  const isGM = game.is_owner && user?.role === 'gm'
  const [tasks, setTasks] = useState<Task[]>([])
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([])
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [tag, setTag] = useState('')
  const [completedFilter, setCompletedFilter] = useState('')
  const [sort, setSort] = useState('newest')
  const [origin, setOrigin] = useState<{ lat: number; lng: number } | null>(null)
  const [error, setError] = useState('')
  const [inviteUrl, setInviteUrl] = useState('')
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null)
  const [viewing, setViewing] = useState<Submission | null>(null)
  const geoRequested = useRef(false)

  const loadTasks = useCallback(async () => {
    try {
      const data = await api.listTasks(game.id, {
        search: search || undefined,
        category: category || undefined,
        tag: tag || undefined,
        completed: completedFilter === '' ? undefined : completedFilter === 'done',
        sort,
        lat: origin?.lat,
        lng: origin?.lng,
      })
      setTasks(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load tasks')
    }
  }, [game.id, search, category, tag, completedFilter, sort, origin])

  const loadExtras = useCallback(async () => {
    try {
      const [subs, mem, lb] = await Promise.all([
        api.listSubmissions(game.id),
        api.listMembers(game.id),
        api.leaderboard(game.id),
      ])
      setSubmissions(subs)
      setMembers(mem)
      setLeaderboard(lb)
    } catch {
      /* extras are non-fatal */
    }
  }, [game.id])

  useEffect(() => {
    void loadTasks()
  }, [loadTasks])

  useEffect(() => {
    void loadExtras()
  }, [loadExtras, tasks.length])

  // If sorting by nearest without a position yet, ask for geolocation once.
  useEffect(() => {
    if (sort !== 'nearest' || origin || geoRequested.current) return
    geoRequested.current = true
    getMyLocation()
      .then((pos) => {
        setOrigin(pos)
        setManualOrigin(false)
      })
      .catch((e) => {
        // Passive sort trigger: show the error but don't expand the panel.
        setError(e instanceof Error ? e.message : 'Could not get your location.')
      })
  }, [sort, origin])

  const categories = useMemo(
    () => [...new Set(tasks.map((t) => t.category))].sort(),
    [tasks],
  )
  const allTags = useMemo(
    () => [...new Set(tasks.flatMap((t) => t.tags))].sort(),
    [tasks],
  )
  // Points count only once approved (auto-approve or GM-verified).
  const myPoints = useMemo(() => {
    const pointsByTask = new Map(tasks.map((t) => [t.id, t.points]))
    return submissions
      .filter((s) => s.user_id === user?.id && s.verified_at)
      .reduce((sum, s) => sum + (pointsByTask.get(s.task_id) ?? 0), 0)
  }, [tasks, submissions, user?.id])
  // Map photo pins: GM sees everyone's, hunters only their own (the API
  // already scopes hunters; filter again here as a guard).
  const mapSubmissions = useMemo(
    () => (isGM ? submissions : submissions.filter((s) => s.user_id === user?.id)),
    [isGM, submissions, user?.id],
  )
  const mySubmissionByTask = useMemo(() => {
    const m = new Map<number, Submission>()
    for (const s of submissions) if (s.user_id === user?.id) m.set(s.task_id, s)
    return m
  }, [submissions, user?.id])

  const [manualLat, setManualLat] = useState('')
  const [manualLng, setManualLng] = useState('')
  const manualLatRef = useRef<HTMLInputElement>(null)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualOrigin, setManualOrigin] = useState(false)

  async function locateMe() {
    setError('')
    try {
      setOrigin(await getMyLocation())
      setManualOrigin(false)
      setSort('nearest')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not get your location.')
      setManualOpen(true)
      window.setTimeout(() => manualLatRef.current?.focus(), 50)
    }
  }

  function applyManualLocation() {
    const lat = Number(manualLat)
    const lng = Number(manualLng)
    if (manualLat.trim() === '' || manualLng.trim() === '' || Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setError('Enter a valid latitude (-90–90) and longitude (-180–180), or use “Closest to me”.')
      return
    }
    setError('')
    setOrigin({ lat, lng })
    setManualOrigin(true)
    setSort('nearest')
  }

  function clearOrigin() {
    setOrigin(null)
    setManualOrigin(false)
    setManualLat('')
    setManualLng('')
    setSort('newest')
    geoRequested.current = false // allow a fresh GPS request later
  }

  async function makeInvite() {
    try {
      const inv = await api.createInvite(game.id)
      // In the bundled iOS app window.location.origin is capacitor://localhost;
      // shareable links must use the public web URL when configured.
      const publicWebUrl = (import.meta.env.VITE_PUBLIC_WEB_URL as string | undefined)?.replace(/\/$/, '')
      setInviteUrl(`${publicWebUrl || window.location.origin}${inv.signup_path}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create invite')
    }
  }

  async function removeGame() {
    if (!window.confirm(`Delete "${game.title}" and all its tasks/submissions?`)) return
    await api.deleteGame(game.id)
    onDeleted()
  }

  return (
    <div className="game-page">
      <header className="game-header">
        <div>
          <h2>{game.title}</h2>
          {game.description && <p className="muted">{game.description}</p>}
          <p className="muted small">
            {game.task_count} tasks · {game.member_count} hunters
            {!isGM && <> · you completed {game.completed_count} ({myPoints} pts)</>}
            {!game.auto_approve_points && <> · points are awarded after GM verification</>}
          </p>
        </div>
        {isGM && (
          <div className="row">
            <label className="row check-label" title="On: photos inside the completion circle earn points immediately (outside/no-EXIF photos need GM verification). Off: the GM must verify each photo (click it on the task) before points count.">
              <input
                type="checkbox"
                checked={game.auto_approve_points}
                onChange={async (e) => {
                  setError('')
                  try {
                    await api.updateGame(game.id, { auto_approve_points: e.target.checked })
                    onGameChanged?.()
                    void loadExtras()
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Could not update setting')
                    onGameChanged?.()
                  }
                }}
              />
              Auto-approve points
            </label>
            <button type="button" onClick={makeInvite}>🔗 Signup link</button>
            <button type="button" className="danger" onClick={removeGame}>Delete game</button>
          </div>
        )}
      </header>

      {inviteUrl && (
        <div className="invite-box" role="status">
          <span>Share this link with hunters:</span>
          <code>{inviteUrl}</code>
          <button type="button" onClick={() => navigator.clipboard?.writeText(inviteUrl)}>
            <Copy size={14} /> Copy
          </button>
          <span className="muted small">Creating a new link invalidates the old one.</span>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <section className="filters" aria-label="Task filters">
        <input
          placeholder="Search tasks, places, tags…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search tasks"
        />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag">
          <option value="">All tags</option>
          {allTags.map((t) => <option key={t} value={t}>#{t}</option>)}
        </select>
        <select value={completedFilter} onChange={(e) => setCompletedFilter(e.target.value)} aria-label="Completion">
          <option value="">All tasks</option>
          <option value="done">Completed</option>
          <option value="todo">Not completed</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          {sortOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button type="button" onClick={() => void locateMe()}><MapPin size={14} /> Closest to me</button>
      </section>
      <div className="row manual-toggle-row">
        <button
          type="button"
          className="btn-ghost small"
          aria-expanded={manualOpen}
          aria-controls="manual-location-panel"
          onClick={() => setManualOpen((o) => !o)}
        >
          <MapPin size={13} /> Can't use GPS? Enter coordinates
        </button>
        {origin && manualOrigin && (
          <span className="badge subtle">
            Origin: {origin.lat.toFixed(4)}, {origin.lng.toFixed(4)}{' '}
            <button type="button" className="linkish" onClick={clearOrigin} aria-label="Clear manual origin">
              Clear
            </button>
          </span>
        )}
      </div>
      {manualOpen && (
        <form
          id="manual-location-panel"
          className="manual-location"
          role="group"
          aria-label="Manual coordinates"
          onSubmit={(e) => {
            e.preventDefault()
            applyManualLocation()
          }}
        >
          <p className="wide">
            <strong>Set a starting point</strong>{' '}
            <span className="muted small" id="manual-location-hint">
              Latitude &amp; longitude (e.g. 37.7749, -122.4194) — sorts tasks nearest first
            </span>
          </p>
          <label htmlFor="manual-lat">
            Latitude
            <input
              id="manual-lat"
              ref={manualLatRef}
              type="text"
              inputMode="decimal"
              placeholder="37.7749"
              value={manualLat}
              onChange={(e) => setManualLat(e.target.value)}
              aria-describedby="manual-location-hint"
            />
          </label>
          <label htmlFor="manual-lng">
            Longitude
            <input
              id="manual-lng"
              type="text"
              inputMode="decimal"
              placeholder="-122.4194"
              value={manualLng}
              onChange={(e) => setManualLng(e.target.value)}
              aria-describedby="manual-location-hint"
            />
          </label>
          <button type="submit">Sort by closest</button>
        </form>
      )}

      <div className="game-layout">
        <section className="task-list" aria-label="Tasks">
          {tasks.length === 0 && <p className="empty-state">No tasks match. {isGM ? 'Create one with the form below.' : 'Try a different search or filter.'}</p>}
          {tasks.map((t) => (
            <TaskCard
              key={t.id}
              task={t}
              highlighted={selectedTaskId === t.id}
              isGM={isGM}
              mySubmission={mySubmissionByTask.get(t.id)}
              taskSubmissions={submissions.filter((s) => s.task_id === t.id)}
              onChanged={() => {
                void loadTasks()
                void loadExtras()
              }}
              onError={setError}
              onViewSubmission={setViewing}
            />
          ))}
        </section>
        <aside className="map-side">
          <TaskMap
            tasks={tasks}
            submissions={mapSubmissions}
            origin={origin}
            onSelect={(t) => {
              setSelectedTaskId(t.id)
              document.getElementById(`task-${t.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            }}
          />
          <p className="muted small">
            Map shows the filtered tasks — 📷 marks where submitted photos were taken (EXIF), dashed-linked
            to their task. Click a pin for details.
          </p>
        </aside>
      </div>

      {isGM && <CreateTaskForm gameId={game.id} onCreated={() => { void loadTasks(); void loadExtras() }} onError={setError} />}

      <section>
        <h3><Trophy size={16} /> Leaderboard</h3>
        {leaderboard.length === 0 ? <p className="empty-state">No hunters yet — share the signup link.</p> : (
          <table className="table">
            <thead><tr><th>#</th><th>Hunter</th><th>Team</th><th>Completed</th><th>Points</th></tr></thead>
            <tbody>
              {leaderboard.map((e, i) => (
                <tr key={e.user_id}><td>{i + 1}</td><td>{e.name}</td><td>{e.team_name ?? '—'}</td><td>{e.completed_count}</td><td>{e.points}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {isGM && (
        <>
          <section>
            <h3>Members ({members.length})</h3>
            <ul className="plain-list">
              {members.map((m) => (
                <li key={m.user_id}>{m.name} ({m.email}){m.team_name ? ` · ${m.team_name}` : ''} — {m.completed_count} done, {m.points} pts</li>
              ))}
            </ul>
          </section>
        </>
      )}

      <PhotoLightbox
        submission={viewing}
        canVerify={isGM}
        onClose={() => setViewing(null)}
        onChanged={(updated) => {
          setViewing(updated)
          void loadExtras()
          void loadTasks()
        }}
      />
    </div>
  )
}

function TaskCard({
  task,
  highlighted,
  isGM,
  mySubmission,
  taskSubmissions,
  onChanged,
  onError,
  onViewSubmission,
}: {
  task: Task
  highlighted: boolean
  isGM: boolean
  mySubmission?: Submission
  taskSubmissions: Submission[]
  onChanged: () => void
  onError: (msg: string) => void
  onViewSubmission?: (s: Submission) => void
}) {
  const { units } = useUnits()
  const fileRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState('')

  async function upload(file: File) {
    setBusy(true)
    setLocalError('')
    onError('')
    try {
      // Attach current GPS as fallback in case the photo has no EXIF
      // location (iOS camera captures lose EXIF in WKWebView). Best-effort
      // with a short timeout so upload is never blocked on location.
      let gps: { lat: number; lng: number } | null = null
      try {
        gps = await Promise.race([
          getMyLocation(),
          new Promise<never>((_, rej) => window.setTimeout(() => rej(new Error('timeout')), 3000)),
        ])
      } catch {
        gps = null
      }
      await api.submitPhoto(task.id, file, note || undefined, gps)
      setNote('')
      onChanged()
    } catch (e) {
      setLocalError(e instanceof ApiError ? e.message : 'Upload failed')
    } finally {
      setBusy(false)
    }
  }

  async function removeTask() {
    if (!window.confirm(`Delete task "${task.title}"?`)) return
    await api.deleteTask(task.id)
    onChanged()
  }

  return (
    <article id={`task-${task.id}`} className={`task-card${highlighted ? ' highlighted' : ''}`}>
      <div className="row between">
        <h3>{task.title} {task.completed && <span className="badge done">completed ✓</span>}</h3>
        <span className="badge">{task.points} pts</span>
      </div>
      {task.description && <p>{task.description}</p>}
      <p className="muted small">
        <span className="badge subtle">{task.category}</span>{' '}
        {task.tags.map((t) => <span key={t} className="badge subtle">#{t}</span>)}
      </p>
      {(task.location_name || task.latitude !== null) && (
        <p className="muted small">
          📍 {task.location_name ?? ''}{' '}
          {task.latitude !== null && task.longitude !== null ? `(${task.latitude.toFixed(5)}, ${task.longitude.toFixed(5)})` : ''}
          {task.distance_meters !== null ? ` · ${formatDistance(task.distance_meters, units)} away` : ''}
          {task.radius_meters ? ` · geofence ${formatDistance(task.radius_meters, units)}` : ''}
        </p>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void upload(f)
          e.target.value = ''
        }}
      />
      {/* Opens the camera app directly on phones; the taken photo uploads automatically. */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void upload(f)
          e.target.value = ''
        }}
      />
      {!isGM && (
        <div className="submission-controls" aria-busy={busy}>
          <input
            className="note-input"
            placeholder="Optional note — applies to your photo"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-label={`Note for ${task.title}`}
          />
          <div className="submission-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => cameraRef.current?.click()}
              aria-label={`Take photo for ${task.title}`}
            >
              <Camera size={14} /> {busy ? 'Uploading…' : task.completed ? 'Retake photo' : 'Take photo'}
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              aria-label={`Upload photo for ${task.title}`}
            >
              <ImagePlus size={14} /> {busy ? 'Uploading…' : task.completed ? 'Replace photo' : 'Upload photo'}
            </button>
          </div>
          {busy && (
            <p className="muted small" role="status">
              Uploading photo…
            </p>
          )}
          {localError && (
            <p className="error small" role="alert">
              {localError}
            </p>
          )}
        </div>
      )}
      {isGM && (
        <div className="row">
          <button type="button" className="danger" onClick={removeTask}>Delete task</button>
        </div>
      )}
      {/* Photos submitted for THIS task, linked to the task card. */}
      {taskSubmissions.length > 0 && (
        <div className="task-photos">
          <p className="muted small">
            {isGM
              ? `Submissions for this task (${taskSubmissions.length}) — click a photo to verify`
              : 'Your photo for this task — click to enlarge'}
          </p>
          <div className="task-thumbs">
            {taskSubmissions.map((s) => (
              <div key={s.id} className="task-thumb">
                <PhotoThumb
                  submission={s}
                  alt={`Photo submitted for ${task.title}`}
                  onClick={onViewSubmission ? () => onViewSubmission(s) : undefined}
                />
                <span className="muted small task-thumb-label">
                  {isGM ? `${s.user_name ?? 'Hunter'} · ` : ''}
                  {s.verified_at ? <span className="badge done">verified ✓</span> : 'awaiting verification'}
                </span>
              </div>
            ))}
          </div>
          {mySubmission && !isGM && (
            <p className="muted small">
              Taken {formatDateTime(mySubmission.exif_taken_at ?? mySubmission.created_at)}
              {mySubmission.exif_latitude !== null
                ? ` · 📍 ${mySubmission.exif_latitude.toFixed(5)}, ${mySubmission.exif_longitude?.toFixed(5)} (${formatDistance(mySubmission.distance_meters, units)} from task)`
                : ' · no EXIF location'}
            </p>
          )}
        </div>
      )}
    </article>
  )
}

function CreateTaskForm({
  gameId,
  onCreated,
  onError,
}: {
  gameId: number
  onCreated: () => void
  onError: (msg: string) => void
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('general')
  const [tags, setTags] = useState('')
  const [locationName, setLocationName] = useState('')
  const [lat, setLat] = useState('')
  const [lng, setLng] = useState('')
  const [points, setPoints] = useState('100')
  const [radius, setRadius] = useState('100')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    onError('')
    try {
      await api.createTask(gameId, {
        title,
        description: description || null,
        category,
        tags: parseTags(tags),
        location_name: locationName || null,
        latitude: lat === '' ? null : Number(lat),
        longitude: lng === '' ? null : Number(lng),
        points: Number(points) || 0,
        radius_meters: radius === '' ? null : Number(radius),
      })
      setTitle('')
      setDescription('')
      setTags('')
      setLocationName('')
      setLat('')
      setLng('')
      setRadius('100')
      onCreated()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not create task')
    }
  }

  return (
    <section className="create-task">
      <h3>Create task</h3>
      <form onSubmit={onSubmit} className="form-grid">
        <label>Title<input required value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>Category<input value={category} onChange={(e) => setCategory(e.target.value)} /></label>
        <label className="wide">Description<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} /></label>
        <label>Tags (comma separated)<input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="park, statue" /></label>
        <label>Location name<input value={locationName} onChange={(e) => setLocationName(e.target.value)} /></label>
        <label>Latitude<input type="number" step="any" value={lat} onChange={(e) => setLat(e.target.value)} /></label>
        <label>Longitude<input type="number" step="any" value={lng} onChange={(e) => setLng(e.target.value)} /></label>
        <div className="wide">
          <span className="field-label">Task location (click the map to place the pin)</span>
          <TaskPicker
            latitude={lat === '' ? null : Number(lat)}
            longitude={lng === '' ? null : Number(lng)}
            radiusMeters={radius === '' ? null : Number(radius)}
            onPick={(plat, plng) => {
              setLat(String(plat))
              setLng(String(plng))
            }}
          />
        </div>
        <label>Points<input type="number" min={0} value={points} onChange={(e) => setPoints(e.target.value)} /></label>
        <label>
          Completion circle radius (meters)
          <input type="number" min={0} value={radius} onChange={(e) => setRadius(e.target.value)} />
        </label>
        <label className="wide">
          Circle size
          <input
            type="range"
            min={10}
            max={2000}
            step={10}
            value={radius === '' ? 100 : Math.min(2000, Math.max(10, Number(radius) || 10))}
            onChange={(e) => setRadius(e.target.value)}
            aria-label="Completion circle radius slider"
          />
        </label>
        <div className="row wide">
          <button type="submit">Add task</button>
        </div>
      </form>
    </section>
  )
}
