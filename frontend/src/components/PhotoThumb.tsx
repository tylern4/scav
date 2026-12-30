import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Submission } from '../types'

export default function PhotoThumb({ submission, alt }: { submission: Submission; alt?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let revoke: string | null = null
    let cancelled = false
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

  if (error) return <div className="photo-thumb photo-error muted small">photo unavailable</div>
  if (!url) return <div className="photo-thumb muted small">loading photo…</div>
  return <img className="photo-thumb" src={url} alt={alt ?? submission.task_title ?? 'submission photo'} />
}
