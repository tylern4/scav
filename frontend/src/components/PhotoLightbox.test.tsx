import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { api } from '../api'
import type { Submission } from '../types'
import PhotoLightbox from './PhotoLightbox'
import { UnitsProvider } from '../units'

const submission: Submission = {
  id: 7,
  task_id: 1,
  game_id: 1,
  user_id: 2,
  user_name: 'Hannah Hunter',
  task_title: 'Find the statue',
  photo_key: 'games/1/tasks/1/users/2/x.jpg',
  photo_url: 'https://example.com/photo.jpg',
  content_type: 'image/jpeg',
  size_bytes: 1234,
  note: 'found it',
  exif_latitude: 37.775,
  exif_longitude: -122.419444,
  exif_taken_at: '2026-01-02T03:04:05Z',
  distance_meters: 12,
  task_radius_meters: 100,
  within_geofence: true,
  verified_at: null,
  verified_by: null,
  created_at: '2026-01-02T03:05:00Z',
  updated_at: '2026-01-02T03:05:00Z',
}

describe('PhotoLightbox', () => {
  it('shows the enlarged photo and lets the GM mark it verified', async () => {
    const user = userEvent.setup()
    const onChanged = vi.fn()
    vi.spyOn(api, 'verifySubmission').mockResolvedValue({
      ...submission,
      verified_at: '2026-01-02T04:00:00Z',
      verified_by: 1,
    })

    render(
      <UnitsProvider><PhotoLightbox submission={submission} canVerify onClose={() => {}} onChanged={onChanged} /></UnitsProvider>,
    )

    expect(screen.getByText('Find the statue')).toBeInTheDocument()
    expect(await screen.findByAltText('Find the statue')).toHaveAttribute('src', 'https://example.com/photo.jpg')
    expect(screen.getByText(/inside circle by/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /mark verified/i }))

    expect(api.verifySubmission).toHaveBeenCalledWith(7, true)
    expect(onChanged).toHaveBeenCalled()
    expect(await screen.findAllByText(/verified/)).not.toHaveLength(0)
  })

  it('hides verification controls for hunters', () => {
    render(<UnitsProvider><PhotoLightbox submission={submission} canVerify={false} onClose={() => {}} /></UnitsProvider>)
    expect(screen.queryByRole('button', { name: /mark verified/i })).not.toBeInTheDocument()
  })
})
