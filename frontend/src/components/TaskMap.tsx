import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Submission, Task } from '../types'
import { circleRelation, formatDateTime, formatDistance } from '../utils'
import { useUnits } from '../units'
import { ensureLeafletIcon } from './leafletIcon'

ensureLeafletIcon()

interface Props {
  tasks: Task[]
  submissions?: Submission[]
  origin: { lat: number; lng: number } | null
  onSelect?: (task: Task) => void
}

export default function TaskMap({ tasks, submissions = [], origin, onSelect }: Props) {
  const { units } = useUnits()
  const elRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const fittedRef = useRef(false)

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
    const css = getComputedStyle(document.documentElement)
    const accent = css.getPropertyValue('--accent').trim() || '#2563eb'
    const success = css.getPropertyValue('--success').trim() || '#15803d'
    const warn = css.getPropertyValue('--warn').trim() || '#b45309'
    const bounds: L.LatLngExpression[] = []
    if (origin) {
      L.circleMarker([origin.lat, origin.lng], { radius: 8, color: accent })
        .bindPopup('You are here')
        .addTo(layer)
      bounds.push([origin.lat, origin.lng])
    }
    for (const t of tasks) {
      if (t.latitude === null || t.longitude === null) continue
      if (t.radius_meters && t.radius_meters > 0) {
        L.circle([t.latitude, t.longitude], {
          radius: t.radius_meters,
          color: t.completed ? success : accent,
          weight: 1.5,
          fillOpacity: 0.1,
        })
          .bindPopup(
            `<strong>${escapeHtml(t.title)}</strong><br/>Completion area: within ${formatDistance(t.radius_meters, units)} of this point`,
          )
          .addTo(layer)
      }
      const marker = L.marker([t.latitude, t.longitude])
        .bindPopup(
          `<strong>${escapeHtml(t.title)}</strong><br/>${escapeHtml(t.location_name ?? '')}<br/>` +
            `${t.points} pts${t.completed ? ' · completed ✓' : ''}` +
            (t.distance_meters !== null ? `<br/>${formatDistance(t.distance_meters, units)} away` : ''),
        )
        .addTo(layer)
      marker.on('click', () => onSelectRef.current?.(t))
      bounds.push([t.latitude, t.longitude])
    }
    // Photo points: where each submitted photo was actually taken (EXIF),
    // dashed-linked to its task, with distance to the completion circle.
    const taskById = new Map(tasks.map((t) => [t.id, t]))
    const subsByTask = new Map<number, Submission[]>()
    for (const s of submissions) {
      const arr = subsByTask.get(s.task_id) ?? []
      arr.push(s)
      subsByTask.set(s.task_id, arr)
    }
    for (const s of submissions) {
      if (s.exif_latitude === null || s.exif_longitude === null) continue
      const task = taskById.get(s.task_id)
      const photoPos: L.LatLngExpression = [s.exif_latitude, s.exif_longitude]
      // Deterministic small offset when several photos cluster at one task,
      // so pins stay separable (rendering only; popup shows real distances).
      let renderPos = photoPos
      const siblings = subsByTask.get(s.task_id) ?? []
      if (task && siblings.length > 1 && s.distance_meters !== null && s.distance_meters < 15) {
        const idx = siblings.findIndex((x) => x.id === s.id)
        const ang = (idx * 137.5 * Math.PI) / 180
        const r = 8
        renderPos = [
          s.exif_latitude + (r * Math.sin(ang)) / 111320,
          s.exif_longitude + (r * Math.cos(ang)) / (111320 * Math.cos((s.exif_latitude * Math.PI) / 180)),
        ]
      }
      if (task && task.latitude !== null && task.longitude !== null) {
        L.polyline([[task.latitude, task.longitude], renderPos], {
          color: warn,
          weight: 1.5,
          dashArray: '4 6',
          interactive: false,
        }).addTo(layer)
      }
      const rel = circleRelation(s.distance_meters, s.task_radius_meters)
      const photoMarker = L.marker(renderPos, {
        zIndexOffset: 500,
        icon: L.divIcon({
          className: `photo-pin${s.verified_at ? ' photo-pin-verified' : ''}`,
          html: '<span aria-hidden="true">📷</span>',
          iconSize: [32, 32],
          iconAnchor: [-6, 30],
        }),
      })
        .bindPopup(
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
            (s.note ? `<br/>“${escapeHtml(s.note)}”` : ''),
        )
        .addTo(layer)
      if (task) photoMarker.on('click', () => onSelectRef.current?.(task))
      bounds.push(photoPos)
    }
    // Fit bounds once; later rebuilds (e.g. toggling units, which only
    // changes popup text) must not reset the user's pan/zoom.
    if (!fittedRef.current) {
      if (bounds.length > 1) {
        map.fitBounds(L.latLngBounds(bounds).pad(0.15))
        fittedRef.current = true
      } else if (bounds.length === 1) {
        map.setView(bounds[0], 14)
        fittedRef.current = true
      }
    } else if (bounds.length === 0) {
      fittedRef.current = false
    }
  }, [tasks, submissions, origin, units])

  return <div ref={elRef} className="task-map" data-testid="task-map" />
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
