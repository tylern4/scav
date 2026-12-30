import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { AuthProvider } from './auth'
import { UnitsProvider } from './units'

vi.mock('./api', () => ({
  getToken: () => null,
  setToken: () => {},
  clearToken: () => {},
  ApiError: class extends Error {},
  api: {
    me: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    inviteInfo: vi.fn(),
    listGames: vi.fn(),
  },
}))

describe('App', () => {
  it('renders login page when unauthenticated', async () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <UnitsProvider>
            <App />
          </UnitsProvider>
        </AuthProvider>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Scav' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument()
  })
})
