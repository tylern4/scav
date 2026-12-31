import { describe, expect, it } from 'vitest'
import { resolveMapConfig } from './mapConfig'

describe('resolveMapConfig', () => {
  it('defaults to OSM', () => {
    expect(resolveMapConfig(null).provider).toBe('osm')
    expect(resolveMapConfig({}).provider).toBe('osm')
    expect(resolveMapConfig({ provider: 'nonsense' }).provider).toBe('osm')
  })

  it('falls back to OSM when the selected provider has no key', () => {
    expect(resolveMapConfig({ provider: 'mapquest' }).provider).toBe('osm')
    expect(resolveMapConfig({ provider: 'google', google_maps_api_key: '' }).provider).toBe('osm')
    expect(resolveMapConfig({ provider: 'apple' }).provider).toBe('osm')
  })

  it('accepts configured providers', () => {
    expect(resolveMapConfig({ provider: 'mapquest', mapquest_api_key: 'k' })).toMatchObject({
      provider: 'mapquest',
      mapquestApiKey: 'k',
    })
    expect(resolveMapConfig({ provider: 'google', google_maps_api_key: 'g' })).toMatchObject({
      provider: 'google',
      googleMapsApiKey: 'g',
    })
    expect(resolveMapConfig({ provider: 'apple', apple_token: 't' })).toMatchObject({
      provider: 'apple',
      appleToken: 't',
    })
  })
})
