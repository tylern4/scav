import { describe, expect, it } from 'vitest'
import { circleRelation, formatDistance, getMyLocation, haversineMeters, parseTags, sortByDistance } from './utils'

describe('formatDistance', () => {
  it('formats metres and kilometres', () => {
    expect(formatDistance(250)).toBe('250 m')
    expect(formatDistance(1500)).toBe('1.5 km')
    expect(formatDistance(null)).toBe('—')
    expect(formatDistance(100, 'imperial')).toBe('328 ft')
    expect(formatDistance(500, 'imperial')).toBe('1640 ft')
    expect(formatDistance(1609.344, 'imperial')).toBe('1.0 mi')
    expect(formatDistance(null, 'imperial')).toBe('—')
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
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    Object.defineProperty(window.navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: never, err: (e: { code: number; message: string }) => void) =>
          err({ code: 1, message: 'denied' }),
      },
    })
    await expect(getMyLocation()).rejects.toThrow(/permission denied/i)
  })

  it('maps the browser secure-origin block to HTTP testing instructions', async () => {
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false })
    Object.defineProperty(window.navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: never, err: (e: { code: number; message: string }) => void) =>
          err({ code: 1, message: 'Only secure origins are allowed' }),
      },
    })
    await expect(getMyLocation()).rejects.toThrow(/chrome:\/\/flags|secure/i)
  })
})

describe('circleRelation', () => {
  it('reports inside/outside edge distance', () => {
    expect(circleRelation(80, 100)).toEqual({ inside: true, edgeDistanceMeters: 20 })
    expect(circleRelation(145, 100)).toEqual({ inside: false, edgeDistanceMeters: 45 })
    expect(circleRelation(null, 100)).toBeNull()
    expect(circleRelation(50, null)).toBeNull()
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
