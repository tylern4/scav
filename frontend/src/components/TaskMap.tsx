import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Submission, Task } from '../types'
import { circleRelation, formatDateTime, formatDistance } from '../utils'
import { ensureLeafletIcon } from './leafletIcon'

ensureLeafletIcon()

interface Props {
  tasks: Task[]
  submissions?: Submission[]
  origin: { lat: number; lng: number } | null
  onSelect?: (task: Task) => void
}

export default function TaskMap({ tasks, submissions = [], origin, onSelect }: Props) {
  const elRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect

  useEffect(() => {
    if (!elRef.current || mapRef.current) return
    const center: [number, number] = origin ? [origin.lat, origin.lng] : [37.7749, -122.4194]
    const map = L.map(elRef.current).setView(center, origin ? 13 : 12)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer) return
    layer.clearLayers()
    const bounds: L.LatLngExpression[] = []
    if (origin) {
      L.circleMarker([origin.lat, origin.lng], { radius: 8, color: '#2563eb' })
        .bindPopup('You are here')
        .addTo(layer)
      bounds.push([origin.lat, origin.lng])
    }
    for (const t of tasks) {
      if (t.latitude === null || t.longitude === null) continue
      if (t.radius_meters && t.radius_meters > 0) {
        L.circle([t.latitude, t.longitude], {
          radius: t.radius_meters,
          color: t.completed ? '#15803d' : '#2563eb',
          weight: 1.5,
          fillOpacity: 0.1,
        })
          .bindPopup(
            `<strong>${escapeHtml(t.title)}</strong><br/>Completion area: within ${formatDistance(t.radius_meters)} of this point`,
          )
          .addTo(layer)
      }
      const marker = L.marker([t.latitude, t.longitude])
        .bindPopup(
          `<strong>${escapeHtml(t.title)}</strong><br/>${escapeHtml(t.location_name ?? '')}<br/>` +
            `${t.points} pts${t.completed ? ' · completed ✓' : ''}` +
            (t.distance_meters !== null ? `<br/>${formatDistance(t.distance_meters)} away` : ''),
        )
        .addTo(layer)
      marker.on('click', () => onSelectRef.current?.(t))
      bounds.push([t.latitude, t.longitude])
    }
    // Photo points: where each submitted photo was actually taken (EXIF),
    // dashed-linked to its task, with distance to the completion circle.
    const taskById = new Map(tasks.map((t) => [t.id, t]))
    for (const s of submissions) {
      if (s.exif_latitude === null || s.exif_longitude === null) continue
      const task = taskById.get(s.task_id)
      const photoPos: L.LatLngExpression = [s.exif_latitude, s.exif_longitude]
      if (task && task.latitude !== null && task.longitude !== null) {
        L.polyline([[task.latitude, task.longitude], photoPos], {
          color: '#b45309',
          weight: 1.5,
          dashArray: '4 6',
        }).addTo(layer)
      }
      const rel = circleRelation(s.distance_meters, s.task_radius_meters)
      const photoMarker = L.marker(photoPos, {
        icon: L.divIcon({
          className: 'photo-pin',
          html: '<span aria-hidden="true">📷</span>',
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
      })
        .bindPopup(
          `<strong>📷 ${escapeHtml(s.task_title ?? task?.title ?? 'Photo')}</strong><br/>` +
            `${escapeHtml(s.user_name ?? 'Hunter')}${s.verified_at ? ' · verified ✓' : ''}<br/>` +
            `Taken: ${escapeHtml(formatDateTime(s.exif_taken_at ?? s.created_at))}<br/>` +
            (s.distance_meters !== null
              ? `From task point: ${formatDistance(s.distance_meters)}`
              : 'Distance from task unknown') +
            (rel
              ? `<br/>Circle: ${rel.inside ? 'inside' : 'outside'} by ${formatDistance(rel.edgeDistanceMeters)} (radius ${formatDistance(s.task_radius_meters)})`
              : s.task_radius_meters
                ? `<br/>Circle radius: ${formatDistance(s.task_radius_meters)}`
                : '') +
            (s.note ? `<br/>“${escapeHtml(s.note)}”` : ''),
        )
        .addTo(layer)
      if (task) photoMarker.on('click', () => onSelectRef.current?.(task))
      bounds.push(photoPos)
    }
    if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds).pad(0.15))
    else if (bounds.length === 1) map.setView(bounds[0], 14)
  }, [tasks, submissions, origin])

  return <div ref={elRef} className="task-map" data-testid="task-map" />
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
