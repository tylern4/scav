import { useEffect, useRef, useState } from 'react'
import type { Submission, Task } from '../types'
import { formatDistance } from '../utils'
import { useUnits } from '../units'

/* eslint-disable @typescript-eslint/no-explicit-any */
type MK = any

let applePromise: Promise<MK> | null = null
let appleInited = false
let currentToken = ''

function loadAppleMaps(token: string): Promise<MK> {
  currentToken = token
  const w = window as unknown as { mapkit?: MK }
  if (w.mapkit && appleInited) return Promise.resolve(w.mapkit)
  if (!applePromise) {
    applePromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://cdn.apple-mapkit.com/maps-js/v5/mapkit.core.js'
      script.async = true
      script.onload = () => {
        const mapkit = (window as unknown as { mapkit: MK }).mapkit
        mapkit.init({
          authorizationCallback: (done: (t: string) => void) => done(currentToken),
          language: 'en',
        })
        appleInited = true
        resolve(mapkit)
      }
      script.onerror = () => reject(new Error('failed to load Apple MapKit'))
      document.head.appendChild(script)
    })
  }
  return applePromise
}

function regionFrom(points: { lat: number; lng: number }[], fallback: { lat: number; lng: number }): MK {
  const mapkit = (window as unknown as { mapkit: MK }).mapkit
  if (points.length === 0)
    return new mapkit.Region(fallback.lat, fallback.lng, 0.05, 0.05)
  const lats = points.map((p) => p.lat)
  const lngs = points.map((p) => p.lng)
  const centerLat = (Math.min(...lats) + Math.max(...lats)) / 2
  const centerLng = (Math.min(...lngs) + Math.max(...lngs)) / 2
  const latSpan = Math.max(0.02, (Math.max(...lats) - Math.min(...lats)) * 1.3)
  const lngSpan = Math.max(0.02, (Math.max(...lngs) - Math.min(...lngs)) * 1.3)
  return new mapkit.Region(centerLat, centerLng, latSpan, lngSpan)
}

interface TaskMapProps {
  tasks: Task[]
  submissions?: Submission[]
  origin: { lat: number; lng: number } | null
  onSelect?: (task: Task) => void
  token: string
}

export function AppleTaskMap({ tasks, submissions = [], origin, onSelect, token }: TaskMapProps) {
  const { units } = useUnits()
  const elRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MK>(null)
  const fittedRef = useRef(false)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadAppleMaps(token)
      .then((mapkit) => {
        if (cancelled || !elRef.current) return
        mapRef.current = new mapkit.Map(elRef.current, {
          region: regionFrom(
            origin ? [origin] : [],
            origin ?? { lat: 37.7749, lng: -122.4194 },
          ),
        })
        setReady(true)
      })
      .catch(() => setFailed(true))
    return () => {
      cancelled = true
    }
  }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const mapkit = (window as unknown as { mapkit?: MK }).mapkit
    const map = mapRef.current
    if (!ready || !mapkit || !map) return
    map.removeAllAnnotations()
    map.removeAllOverlays()
    const css = getComputedStyle(document.documentElement)
    const accent = css.getPropertyValue('--accent').trim() || '#2563eb'
    const success = css.getPropertyValue('--success').trim() || '#15803d'
    const warn = css.getPropertyValue('--warn').trim() || '#b45309'
    const points: { lat: number; lng: number }[] = []

    if (origin) {
      map.addAnnotation(
        new mapkit.MarkerAnnotation(new mapkit.Coordinate(origin.lat, origin.lng), { title: 'You are here' }),
      )
      points.push(origin)
    }
    for (const t of tasks) {
      if (t.latitude === null || t.longitude === null) continue
      const coord = new mapkit.Coordinate(t.latitude, t.longitude)
      if (t.radius_meters && t.radius_meters > 0) {
        map.addOverlay(
          new mapkit.CircleOverlay(coord, t.radius_meters, {
            style: new mapkit.Style({
              strokeColor: t.completed ? success : accent,
              fillColor: t.completed ? success : accent,
              fillOpacity: 0.1,
              lineWidth: 1.5,
            }),
          }),
        )
      }
      const ann = new mapkit.MarkerAnnotation(coord, {
        title: t.title,
        subtitle: `${t.points} pts${t.distance_meters !== null ? ` · ${formatDistance(t.distance_meters, units)} away` : ''}`,
        color: t.completed ? success : accent,
      })
      ann.__task = t
      map.addAnnotation(ann)
      points.push({ lat: t.latitude, lng: t.longitude })
    }
    const taskById = new Map(tasks.map((t) => [t.id, t]))
    for (const s of submissions) {
      if (s.exif_latitude === null || s.exif_longitude === null) continue
      const task = taskById.get(s.task_id)
      const coord = new mapkit.Coordinate(s.exif_latitude, s.exif_longitude)
      if (task && task.latitude !== null && task.longitude !== null) {
        map.addOverlay(
          new mapkit.PolylineOverlay(
            [new mapkit.Coordinate(task.latitude, task.longitude), coord],
            { style: new mapkit.Style({ strokeColor: warn, lineWidth: 1.5 }) },
          ),
        )
      }
      const ann = new mapkit.MarkerAnnotation(coord, {
        title: `📷 ${s.task_title ?? 'Photo'}`,
        subtitle:
          (s.distance_meters !== null ? `${formatDistance(s.distance_meters, units)} from task` : 'Photo location') +
          (s.verified_at ? ' · verified ✓' : ''),
        glyphText: '📷',
        color: s.verified_at ? success : warn,
      })
      ann.__task = task
      map.addAnnotation(ann)
      points.push({ lat: s.exif_latitude, lng: s.exif_longitude })
    }
    const onSelectAnn = (e: MK) => {
      const t = e.annotation?.__task as Task | undefined
      if (t) onSelectRef.current?.(t)
    }
    map.addEventListener('select', onSelectAnn)
    if (!fittedRef.current && points.length > 0) {
      map.region = regionFrom(points, points[0])
      fittedRef.current = true
    }
    return () => {
      map.removeEventListener('select', onSelectAnn)
    }
  }, [ready, tasks, submissions, origin, units])

  if (failed)
    return <div className="task-map map-loading muted">Apple Maps failed to load — check the MapKit key/token.</div>
  return <div ref={elRef} className="task-map" data-testid="apple-task-map" />
}

interface PickerProps {
  latitude: number | null
  longitude: number | null
  radiusMeters: number | null
  onPick: (lat: number, lng: number) => void
  token: string
}

export function AppleTaskPicker({ latitude, longitude, radiusMeters, onPick, token }: PickerProps) {
  const { units } = useUnits()
  const elRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MK>(null)
  const annRef = useRef<MK>(null)
  const circleRef = useRef<MK>(null)
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadAppleMaps(token)
      .then((mapkit) => {
        if (cancelled || !elRef.current) return
        const center =
          latitude !== null && longitude !== null
            ? { lat: latitude, lng: longitude }
            : { lat: 37.7749, lng: -122.4194 }
        const map = new mapkit.Map(elRef.current, { region: regionFrom([center], center) })
        mapRef.current = map
        map.addEventListener('single-tap', (e: MK) => {
          const c = e.coordinate
          if (c) onPickRef.current(c.latitude, c.longitude)
        })
        setReady(true)
      })
      .catch(() => setFailed(true))
    return () => {
      cancelled = true
    }
  }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const mapkit = (window as unknown as { mapkit?: MK }).mapkit
    const map = mapRef.current
    if (!ready || !mapkit || !map) return
    if (latitude === null || longitude === null) {
      if (annRef.current) map.removeAnnotation(annRef.current)
      if (circleRef.current) map.removeOverlay(circleRef.current)
      annRef.current = null
      circleRef.current = null
      return
    }
    const coord = new mapkit.Coordinate(latitude, longitude)
    if (!annRef.current) {
      const ann = new mapkit.MarkerAnnotation(coord, { draggable: true, title: 'Task location' })
      ann.addEventListener('drag-end', () => {
        const c = ann.coordinate
        if (c) onPickRef.current(c.latitude, c.longitude)
      })
      annRef.current = ann
      map.addAnnotation(ann)
    } else {
      annRef.current.coordinate = coord
    }
    if (circleRef.current) map.removeOverlay(circleRef.current)
    circleRef.current = null
    if (radiusMeters && radiusMeters > 0) {
      const css = getComputedStyle(document.documentElement)
      const accent = css.getPropertyValue('--accent').trim() || '#2563eb'
      circleRef.current = new mapkit.CircleOverlay(coord, radiusMeters, {
        style: new mapkit.Style({ strokeColor: accent, fillColor: accent, fillOpacity: 0.12, lineWidth: 2 }),
      })
      map.addOverlay(circleRef.current)
    }
  }, [ready, latitude, longitude, radiusMeters])

  if (failed)
    return <div className="task-map task-picker map-loading muted">Apple Maps failed to load — check the MapKit key/token.</div>
  return (
    <div>
      <div ref={elRef} className="task-map task-picker" data-testid="apple-task-picker" />
      <p className="muted small">
        Click the map (or drag the pin) to place the task.
        {latitude !== null && longitude !== null
          ? ` Point: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` +
            (radiusMeters && radiusMeters > 0
              ? ` — can be completed within ${formatDistance(radiusMeters, units)}${units === 'imperial' ? ` (${formatDistance(radiusMeters, 'metric')})` : ''} of the point.`
              : ' — no geofence radius set.')
          : ' No point selected yet.'}
      </p>
    </div>
  )
}
