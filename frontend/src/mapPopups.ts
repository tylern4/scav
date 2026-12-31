import type { Submission, Task } from './types'
import { circleRelation, formatDateTime, formatDistance, type DistanceUnits } from './utils'

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export function circlePopupHtml(t: Task, units: DistanceUnits): string {
  return `<strong>${escapeHtml(t.title)}</strong><br/>Completion area: within ${formatDistance(t.radius_meters, units)} of this point`
}

export function taskPopupHtml(t: Task, units: DistanceUnits): string {
  return (
    `<strong>${escapeHtml(t.title)}</strong><br/>${escapeHtml(t.location_name ?? '')}<br/>` +
    `${t.points} pts${t.completed ? ' · completed ✓' : ''}` +
    (t.distance_meters !== null ? `<br/>${formatDistance(t.distance_meters, units)} away` : '')
  )
}

export function photoPopupHtml(s: Submission, task: Task | undefined, units: DistanceUnits): string {
  const rel = circleRelation(s.distance_meters, s.task_radius_meters)
  return (
    `<strong>📷 ${escapeHtml(s.task_title ?? task?.title ?? 'Photo')}</strong><br/>` +
    `${escapeHtml(s.user_name ?? 'Hunter')}` +
    (s.verified_at
      ? ' · <span style="color:var(--success);font-weight:700">verified ✓</span>'
      : ' · awaiting verification') +
    `<br/>${s.exif_taken_at ? 'Taken' : 'Submitted'}: ${escapeHtml(formatDateTime(s.exif_taken_at ?? s.created_at))}<br/>` +
    (s.distance_meters !== null
      ? `From task point: ${formatDistance(s.distance_meters, units)}`
      : 'Distance from task unknown') +
    (rel
      ? rel.edgeDistanceMeters === 0
        ? `<br/><span style="color:var(--success);font-weight:700">On the completion circle edge (radius ${formatDistance(s.task_radius_meters, units)})</span>`
        : `<br/><span style="color:${rel.inside ? 'var(--success)' : 'var(--warn)'};font-weight:700">${rel.inside ? 'Inside' : 'Outside'} completion circle — ${formatDistance(rel.edgeDistanceMeters, units)} ${rel.inside ? 'inside' : 'outside'} (radius ${formatDistance(s.task_radius_meters, units)})</span>`
      : s.task_radius_meters
        ? `<br/>Circle radius: ${formatDistance(s.task_radius_meters, units)}`
        : '') +
    (s.note ? `<br/>“${escapeHtml(s.note)}”` : '')
  )
}
