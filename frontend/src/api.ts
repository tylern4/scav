import type {
  Game,
  Invite,
  InviteInfo,
  LeaderboardEntry,
  Member,
  Submission,
  Task,
  TaskInput,
  User,
} from './types'

const TOKEN_KEY = 'scav_token'

/**
 * API base URL. Empty (default) keeps same-origin relative `/api` for the
 * web deployment (nginx-proxied). The iOS Capacitor build sets
 * VITE_API_BASE=https://your-backend-host when bundling the web assets
 * into the app, since there is no same-origin nginx proxy there.
 */
export const API_BASE: string = ((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '')

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}
export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token)
}
export function clearToken() {
  localStorage.removeItem(TOKEN_KEY)
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {}
  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
  }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetch(`${API_BASE}/api${path}`, { ...options, headers })
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    clearToken()
    if (window.location.pathname !== '/login') window.location.assign('/login')
    throw new ApiError(401, 'Not authenticated')
  }
  if (res.status === 204) return undefined as T
  const text = await res.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  if (!res.ok) {
    const detail =
      typeof (body as { detail?: unknown })?.detail === 'string'
        ? (body as { detail: string }).detail
        : res.statusText
    throw new ApiError(res.status, detail)
  }
  return body as T
}

export interface TaskListParams {
  search?: string
  category?: string
  tag?: string
  completed?: boolean
  sort?: string
  lat?: number
  lng?: number
}

export const api = {
  register: (data: {
    name: string
    email: string
    password: string
    invite_token?: string
    invite_code?: string
    team_name?: string
  }) => request<{ access_token: string; user: User }>('/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  login: (data: { email: string; password: string }) =>
    request<{ access_token: string; user: User }>('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  me: () => request<User>('/auth/me'),
  inviteInfo: (token: string) => request<InviteInfo>(`/auth/invite/${encodeURIComponent(token)}`),

  listGames: () => request<Game[]>('/games'),
  createGame: (data: { title: string; description?: string | null; auto_approve_points?: boolean }) =>
    request<Game>('/games', { method: 'POST', body: JSON.stringify(data) }),
  updateGame: (id: number, data: { auto_approve_points?: boolean; title?: string }) =>
    request<Game>(`/games/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteGame: (id: number) => request<void>(`/games/${id}`, { method: 'DELETE' }),
  createInvite: (gameId: number) =>
    request<Invite>(`/games/${gameId}/invite`, { method: 'POST' }),
  listMembers: (gameId: number) => request<Member[]>(`/games/${gameId}/members`),
  leaderboard: (gameId: number) => request<LeaderboardEntry[]>(`/games/${gameId}/leaderboard`),

  listTasks: (gameId: number, params: TaskListParams = {}) => {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '' && v !== null) qs.set(k, String(v))
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<Task[]>(`/games/${gameId}/tasks${suffix}`)
  },
  createTask: (gameId: number, data: TaskInput) =>
    request<Task>(`/games/${gameId}/tasks`, { method: 'POST', body: JSON.stringify(data) }),
  updateTask: (taskId: number, data: Partial<TaskInput>) =>
    request<Task>(`/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteTask: (taskId: number) => request<void>(`/tasks/${taskId}`, { method: 'DELETE' }),

  submitPhoto: (
    taskId: number,
    photo: File,
    note?: string,
    gps?: { lat: number; lng: number } | null,
  ) => {
    const form = new FormData()
    form.append('photo', photo)
    if (note) form.append('note', note)
    // Fallback location when the photo itself carries no EXIF GPS
    // (e.g. live camera captures on iOS, where WebKit strips EXIF).
    if (gps) {
      form.append('latitude', String(gps.lat))
      form.append('longitude', String(gps.lng))
    }
    return request<Submission>(`/tasks/${taskId}/submissions`, { method: 'POST', body: form })
  },
  listSubmissions: (gameId: number) => request<Submission[]>(`/games/${gameId}/submissions`),
  mySubmissions: (gameId: number) => request<Submission[]>(`/submissions/mine?game_id=${gameId}`),
  deleteSubmission: (id: number) => request<void>(`/submissions/${id}`, { method: 'DELETE' }),
  verifySubmission: (id: number, verified: boolean) =>
    request<Submission>(`/submissions/${id}/verify`, { method: verified ? 'POST' : 'DELETE' }),

  /** Fetch a photo from the API (auth required) as an object URL for <img>. */
  async photoObjectUrl(submission: Submission): Promise<string> {
    if (submission.photo_url && !submission.photo_url.startsWith('/api/')) {
      return submission.photo_url
    }
    const token = getToken()
    const res = await fetch(`${API_BASE}${submission.photo_url}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new ApiError(res.status, 'Could not load photo')
    const blob = await res.blob()
    return URL.createObjectURL(blob)
  },
}
