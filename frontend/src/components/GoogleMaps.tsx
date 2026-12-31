import { useEffect, useRef, useState } from 'react'
import type { Submission, Task } from '../types'
import { circlePopupHtml, photoPopupHtml, taskPopupHtml } from '../mapPopups'
import { formatDistance } from '../utils'
import { useUnits } from '../units'

/* eslint-disable @typescript-eslint/no-explicit-any */
type G = any

let googlePromise: Promise<G> | null = null

function loadGoogleMaps(apiKey: string): Promise<G> {
  const w = window as unknown as { google?: G }
  if (w.google?.maps) return Promise.resolve(w.google)
  if (!googlePromise) {
    googlePromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&loading=async`
      script.async = true
      script.onload = () => resolve((window as unknown as { google: G }).google)
      script.onerror = () => reject(new Error('failed to load Google Maps'))
      document.head.appendChild(script)
    })
  }
  return googlePromise
}

function tokenColors() {
  const css = getComputedStyle(document.documentElement)
  return {
    accent: css.getPropertyValue('--accent').trim() || '#2563eb',
    success: css.getPropertyValue('--success').trim() || '#15803d',
    warn: css.getPropertyValue('--warn').trim() || '#b45309',
  }
}

interface TaskMapProps {
  tasks: Task[]
  submissions?: Submission[]
  origin: { lat: number; lng: number } | null
  onSelect?: (task: Task) => void
  apiKey: string
}

export function GoogleTaskMap({ tasks, submissions = [], origin, onSelect, apiKey }: TaskMapProps) {
  const { units } = useUnits()
  const elRef = useRef<HTMLDivElement>(null)
  const gRef = useRef<G>(null)
  const mapRef = useRef<G>(null)
  const overlaysRef = useRef<G[]>([])
  const fittedRef = useRef(false)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadGoogleMaps(apiKey)
      .then((g) => {
        if (cancelled || !elRef.current) return
        gRef.current = g
        mapRef.current = new g.maps.Map(elRef.current, {
          center: origin ? { lat: origin.lat, lng: origin.lng } : { lat: 37.7749, lng: -122.4194 },
          zoom: origin ? 13 : 12,
        })
        setReady(true)
      })
      .catch(() => setFailed(true))
    return () => {
      cancelled = true
      overlaysRef.current.forEach((o) => o.setMap(null))
      overlaysRef.current = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey])

  useEffect(() => {
    const g = gRef.current
    const map = mapRef.current
    if (!ready || !g || !map) return
    const { accent, success, warn } = tokenColors()
    overlaysRef.current.forEach((o) => o.setMap(null))
    overlaysRef.current = []
    const info = new g.maps.InfoWindow()
    const bounds = new g.maps.LatLngBounds()
    const add = (o: G) => overlaysRef.current.push(o)

    if (origin) {
      const m = new g.maps.Marker({ position: { lat: origin.lat, lng: origin.lng }, map, title: 'You are here' })
      add(m)
      bounds.extend(m.getPosition())
    }
    for (const t of tasks) {
      if (t.latitude === null || t.longitude === null) continue
      const pos = { lat: t.latitude, lng: t.longitude }
      if (t.radius_meters && t.radius_meters > 0) {
        const c = new g.maps.Circle({
          center: pos,
          radius: t.radius_meters,
          map,
          strokeColor: t.completed ? success : accent,
          fillColor: t.completed ? success : accent,
          fillOpacity: 0.1,
        })
        add(c)
        c.addListener('click', () => {
          info.setContent(circlePopupHtml(t, units))
          info.setPosition(pos)
          info.open(map)
        })
      }
      const marker = new g.maps.Marker({ position: pos, map, title: t.title })
      add(marker)
      marker.addListener('click', () => {
        info.setContent(taskPopupHtml(t, units))
        info.open(map, marker)
        onSelectRef.current?.(t)
      })
      bounds.extend(pos)
    }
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
      const pos = { lat: s.exif_latitude, lng: s.exif_longitude }
      let renderPos = pos
      const siblings = subsByTask.get(s.task_id) ?? []
      if (task && siblings.length > 1 && s.distance_meters !== null && s.distance_meters < 15) {
        const idx = siblings.findIndex((x) => x.id === s.id)
        const ang = (idx * 137.5 * Math.PI) / 180
        renderPos = {
          lat: pos.lat + (8 * Math.sin(ang)) / 111320,
          lng: pos.lng + (8 * Math.cos(ang)) / (111320 * Math.cos((pos.lat * Math.PI) / 180)),
        }
      }
      if (task && task.latitude !== null && task.longitude !== null) {
        add(
          new g.maps.Polyline({
            path: [{ lat: task.latitude, lng: task.longitude }, renderPos],
            map,
            strokeColor: warn,
            strokeOpacity: 0.7,
            strokeWeight: 1.5,
          }),
        )
      }
      const marker = new g.maps.Marker({
        position: renderPos,
        map,
        title: s.task_title ?? 'Photo',
        icon: {
          path: g.maps.SymbolPath.CIRCLE,
          scale: 11,
          fillColor: '#ffffff',
          fillOpacity: 1,
          strokeColor: s.verified_at ? success : warn,
          strokeWeight: 2,
        },
        label: { text: '📷', fontSize: '13px' },
      })
      add(marker)
      marker.addListener('click', () => {
        info.setContent(photoPopupHtml(s, task, units))
        info.open(map, marker)
        if (task) onSelectRef.current?.(task)
      })
      bounds.extend(pos)
    }
    if (!fittedRef.current && !bounds.isEmpty()) {
      map.fitBounds(bounds.pad(0.15))
      fittedRef.current = true
    }
  }, [ready, tasks, submissions, origin, units])

  if (failed)
    return <div className="task-map map-loading muted">Google Maps failed to load — check the API key/billing.</div>
  return <div ref={elRef} className="task-map" data-testid="google-task-map" />
}

interface PickerProps {
  latitude: number | null
  longitude: number | null
  radiusMeters: number | null
  onPick: (lat: number, lng: number) => void
  apiKey: string
}

export function GoogleTaskPicker({ latitude, longitude, radiusMeters, onPick, apiKey }: PickerProps) {
  const { units } = useUnits()
  const elRef = useRef<HTMLDivElement>(null)
  const gRef = useRef<G>(null)
  const mapRef = useRef<G>(null)
  const markerRef = useRef<G>(null)
  const circleRef = useRef<G>(null)
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadGoogleMaps(apiKey)
      .then((g) => {
        if (cancelled || !elRef.current) return
        gRef.current = g
        const center =
          latitude !== null && longitude !== null
            ? { lat: latitude, lng: longitude }
            : { lat: 37.7749, lng: -122.4194 }
        const map = new g.maps.Map(elRef.current, { center, zoom: 14 })
        mapRef.current = map
        map.addListener('click', (e: G) => {
          if (e.latLng) onPickRef.current(e.latLng.lat(), e.latLng.lng())
        })
        setReady(true)
      })
      .catch(() => setFailed(true))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey])

  useEffect(() => {
    const g = gRef.current
    const map = mapRef.current
    if (!ready || !g || !map) return
    if (latitude === null || longitude === null) {
      markerRef.current?.setMap(null)
      circleRef.current?.setMap(null)
      markerRef.current = null
      circleRef.current = null
      return
    }
    const pos = { lat: latitude, lng: longitude }
    if (!markerRef.current) {
      const marker = new g.maps.Marker({ position: pos, map, draggable: true, title: 'Task location' })
      marker.addListener('dragend', () => {
        const p = marker.getPosition()
        if (p) onPickRef.current(p.lat(), p.lng())
      })
      markerRef.current = marker
    } else {
      markerRef.current.setPosition(pos)
    }
    if (radiusMeters && radiusMeters > 0) {
      if (!circleRef.current) {
        const { accent } = tokenColors()
        circleRef.current = new g.maps.Circle({
          center: pos,
          radius: radiusMeters,
          map,
          strokeColor: accent,
          fillColor: accent,
          fillOpacity: 0.12,
        })
      } else {
        circleRef.current.setCenter(pos)
        circleRef.current.setRadius(radiusMeters)
      }
    } else {
      circleRef.current?.setMap(null)
      circleRef.current = null
    }
  }, [ready, latitude, longitude, radiusMeters])

  if (failed)
    return <div className="task-map task-picker map-loading muted">Google Maps failed to load — check the API key/billing.</div>
  return (
    <div>
      <div ref={elRef} className="task-map task-picker" data-testid="google-task-picker" />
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
