import { useEffect, useState } from 'react'
import { API_BASE } from './api'

export type MapProvider = 'osm' | 'mapquest' | 'google' | 'apple'

export interface MapConfig {
  provider: MapProvider
  mapquestApiKey: string
  googleMapsApiKey: string
  appleToken: string
}

const FALLBACK: MapConfig = {
  provider: 'osm',
  mapquestApiKey: '',
  googleMapsApiKey: '',
  appleToken: '',
}

/** Validate raw backend config; fall back to OSM when a provider lacks its key. */
export function resolveMapConfig(raw: unknown): MapConfig {
  if (!raw || typeof raw !== 'object') return FALLBACK
  const r = raw as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const provider = str(r.provider)
  if (provider === 'mapquest' && str(r.mapquest_api_key)) {
    return { ...FALLBACK, provider, mapquestApiKey: str(r.mapquest_api_key) }
  }
  if (provider === 'google' && str(r.google_maps_api_key)) {
    return { ...FALLBACK, provider, googleMapsApiKey: str(r.google_maps_api_key) }
  }
  if (provider === 'apple' && str(r.apple_token)) {
    return { ...FALLBACK, provider, appleToken: str(r.apple_token) }
  }
  return FALLBACK
}

let cached: Promise<MapConfig> | null = null

export function loadMapConfig(): Promise<MapConfig> {
  if (!cached) {
    cached = fetch(`${API_BASE}/api/config/maps`)
      .then((res) => (res.ok ? res.json() : null))
      .then(resolveMapConfig)
      .catch(() => FALLBACK)
  }
  return cached
}

/** null while loading; resolves to the effective config (OSM on any failure). */
export function useMapConfig(): MapConfig | null {
  const [config, setConfig] = useState<MapConfig | null>(null)
  useEffect(() => {
    let cancelled = false
    void loadMapConfig().then((c) => {
      if (!cancelled) setConfig(c)
    })
    return () => {
      cancelled = true
    }
  }, [])
  return config
}
