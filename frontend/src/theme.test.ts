import { beforeEach, describe, expect, it } from 'vitest'
import { applyTheme, getInitialTheme } from './theme'

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.theme
  })

  it('defaults to light when nothing stored and no dark preference', () => {
    expect(getInitialTheme()).toBe('light')
  })

  it('reads the stored preference', () => {
    localStorage.setItem('scav_theme', 'dark')
    expect(getInitialTheme()).toBe('dark')
  })

  it('applyTheme sets data-theme on <html>', () => {
    applyTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    applyTheme('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })
})
