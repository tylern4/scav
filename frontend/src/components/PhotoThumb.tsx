import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Submission } from '../types'

/** Fetches a submission photo (auth required) as an object URL; null while loading. */
export function usePhotoObjectUrl(submission: Submission | null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!submission) return
    let revoke: string | null = null
    let cancelled = false
    setUrl(null)
    setError(false)
    api
      .photoObjectUrl(submission)
      .then((u) => {
        if (cancelled) {
          if (u.startsWith('blob:')) URL.revokeObjectURL(u)
          return
        }
        revoke = u.startsWith('blob:') ? u : null
        setUrl(u)
      })
      .catch(() => setError(true))
    return () => {
      cancelled = true
      if (revoke) URL.revokeObjectURL(revoke)
    }
  }, [submission])

  return error ? 'error' : url
}

/**
 * Photo thumbnail. When onClick is given, clicking it opens the
 * verification/enlargement view in the parent.
 */
export default function PhotoThumb({
  submission,
  alt,
  onClick,
}: {
  submission: Submission
  alt?: string
  onClick?: () => void
}) {
  const url = usePhotoObjectUrl(submission)

  if (url === 'error') return <div className="photo-thumb photo-error muted small">photo unavailable</div>
  if (!url) return <div className="photo-thumb muted small">loading photo…</div>

  const img = (
    <img className="photo-thumb" src={url} alt={alt ?? submission.task_title ?? 'submission photo'} />
  )
  if (!onClick) return img
  return (
    <button
      type="button"
      className="photo-thumb-btn clickable"
      onClick={onClick}
      title="Click to enlarge and verify"
      aria-label="Enlarge photo to verify"
    >
      {img}
    </button>
  )
}
