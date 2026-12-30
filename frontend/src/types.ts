export type Role = 'gm' | 'hunter'

export interface User {
  id: number
  name: string
  email: string
  role: Role
  created_at?: string | null
}

export interface Game {
  id: number
  title: string
  description: string | null
  gm_id: number
  starts_at: string | null
  ends_at: string | null
  auto_approve_points: boolean
  created_at: string | null
  is_owner: boolean
  task_count: number
  member_count: number
  completed_count: number
}

export interface Invite {
  game_id: number
  signup_token: string
  signup_path: string
}

export interface InviteInfo {
  game_id: number
  game_title: string
  valid: boolean
}

export interface Task {
  id: number
  game_id: number
  title: string
  description: string | null
  category: string
  tags: string[]
  location_name: string | null
  latitude: number | null
  longitude: number | null
  points: number
  radius_meters: number | null
  created_at: string | null
  distance_meters: number | null
  completed: boolean
  submission_id: number | null
}

export interface TaskInput {
  title: string
  description?: string | null
  category: string
  tags: string[]
  location_name?: string | null
  latitude?: number | null
  longitude?: number | null
  points: number
  radius_meters?: number | null
}

export interface Submission {
  id: number
  task_id: number
  game_id: number
  user_id: number
  user_name: string | null
  task_title: string | null
  photo_key: string
  photo_url: string
  content_type: string
  size_bytes: number
  note: string | null
  exif_latitude: number | null
  exif_longitude: number | null
  exif_taken_at: string | null
  distance_meters: number | null
  task_radius_meters: number | null
  within_geofence: boolean | null
  verified_at: string | null
  verified_by: number | null
  created_at: string | null
  updated_at: string | null
}

export interface Member {
  user_id: number
  name: string
  email: string
  team_name: string | null
  joined_at: string | null
  completed_count: number
  points: number
}

export interface LeaderboardEntry {
  user_id: number
  name: string
  team_name: string | null
  completed_count: number
  points: number
}
