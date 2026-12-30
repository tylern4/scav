import { describe, expect, it } from 'vitest'
import { formatDistance, getMyLocation, haversineMeters, parseTags, sortByDistance } from './utils'

describe('formatDistance', () => {
  it('formats metres and kilometres', () => {
    expect(formatDistance(250)).toBe('250 m')
    expect(formatDistance(1500)).toBe('1.5 km')
    expect(formatDistance(null)).toBe('—')
  })
})

describe('parseTags', () => {
  it('trims, lowercases and drops empties', () => {
    expect(parseTags(' Park, statue ,,Park ')).toEqual(['park', 'statue', 'park'])
  })
})

describe('haversineMeters', () => {
  it('is zero for identical points and ~111km per degree', () => {
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 0 })).toBe(0)
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeGreaterThan(100_000)
  })
})

describe('getMyLocation', () => {
  it('explains when geolocation is unsupported', async () => {
    Object.defineProperty(window.navigator, 'geolocation', { value: undefined, configurable: true })
    await expect(getMyLocation()).rejects.toThrow(/not supported/i)
  })

  it('reports permission-denied with an actionable message', async () => {
    Object.defineProperty(window.navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: never, err: (e: { code: number; message: string }) => void) =>
          err({ code: 1, message: 'denied' }),
      },
    })
    // jsdom may report a non-secure context; only assert rejection either way.
    await expect(getMyLocation()).rejects.toThrow(/permission denied|secure/i)
  })
})

describe('sortByDistance', () => {
  it('orders nearest first, no-coordinate tasks last', () => {
    const tasks = [
      { id: 3, latitude: null, longitude: null },
      { id: 2, latitude: 40, longitude: 0 },
      { id: 1, latitude: 0.1, longitude: 0 },
    ]
    expect(sortByDistance(tasks, { lat: 0, lng: 0 }).map((t) => t.id)).toEqual([1, 2, 3])
  })
})
