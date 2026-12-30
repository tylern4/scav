import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { formatDistance } from '../utils'
import { useUnits } from '../units'
import { ensureLeafletIcon } from './leafletIcon'

ensureLeafletIcon()

interface Props {
  latitude: number | null
  longitude: number | null
  radiusMeters: number | null
  onPick: (lat: number, lng: number) => void
}

/**
 * Map for picking a task location: click (or drag the pin) to set the point,
 * and the geofence circle is drawn around it at the chosen radius.
 */
export default function TaskPicker({ latitude, longitude, radiusMeters, onPick }: Props) {
  const { units } = useUnits()
  const elRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.Marker | null>(null)
  const circleRef = useRef<L.Circle | null>(null)
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const callbacksRef = useRef<{ click: L.LeafletMouseEventHandlerFn } | null>(null)

  // Init map once.
  useEffect(() => {
    if (!elRef.current || mapRef.current) return
    const center: [number, number] =
      latitude !== null && longitude !== null ? [latitude, longitude] : [37.7749, -122.4194]
    const map = L.map(elRef.current).setView(center, 14)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)
    mapRef.current = map
    const onClick: L.LeafletMouseEventHandlerFn = (e) => {
      onPickRef.current(e.latlng.lat, e.latlng.lng)
    }
    callbacksRef.current = { click: onClick }
    map.on('click', onClick)
    return () => {
      map.off('click', onClick)
      map.remove()
      mapRef.current = null
      markerRef.current = null
      circleRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Sync marker/circle with props (map clicks, drags, manual lat/lng/radius edits).
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (latitude === null || longitude === null) {
      markerRef.current?.remove()
      circleRef.current?.remove()
      markerRef.current = null
      circleRef.current = null
      return
    }
    const pos: L.LatLngExpression = [latitude, longitude]
    if (!markerRef.current) {
      const marker = L.marker(pos, { draggable: true }).addTo(map)
      marker.bindPopup('Task location — drag to move')
      marker.on('dragend', () => {
        const ll = marker.getLatLng()
        onPickRef.current(ll.lat, ll.lng)
      })
      markerRef.current = marker
    } else {
      markerRef.current.setLatLng(pos)
    }
    if (radiusMeters && radiusMeters > 0) {
      if (!circleRef.current) {
        circleRef.current = L.circle(pos, {
          radius: radiusMeters,
          color: '#2563eb',
          weight: 2,
          fillOpacity: 0.12,
        }).addTo(map)
      } else {
        circleRef.current.setLatLng(pos)
        circleRef.current.setRadius(radiusMeters)
      }
    } else {
      circleRef.current?.remove()
      circleRef.current = null
    }
  }, [latitude, longitude, radiusMeters])

  return (
    <div>
      <div ref={elRef} className="task-map task-picker" data-testid="task-picker" />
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
