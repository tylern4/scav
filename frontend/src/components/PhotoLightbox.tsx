import { useEffect, useState } from 'react'
import { BadgeCheck, X } from 'lucide-react'
import { api } from '../api'
import type { Submission } from '../types'
import { circleRelation, formatDateTime, formatDistance } from '../utils'
import { useUnits } from '../units'
import { usePhotoObjectUrl } from './PhotoThumb'

interface Props {
  submission: Submission | null
  canVerify: boolean
  onClose: () => void
  onChanged?: (updated: Submission) => void
}

/** Enlarged photo view for verifying a submission (click backdrop or Esc to close). */
export default function PhotoLightbox({ submission, canVerify, onClose, onChanged }: Props) {
  const { units } = useUnits()
  const [current, setCurrent] = useState<Submission | null>(submission)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const photoUrl = usePhotoObjectUrl(current)

  useEffect(() => {
    setCurrent(submission)
    setError('')
  }, [submission])

  useEffect(() => {
    if (!submission) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [submission, onClose])

  if (!submission || !current) return null

  async function toggleVerified() {
    if (!current) return
    setBusy(true)
    setError('')
    try {
      const updated = await api.verifySubmission(current.id, !current.verified_at)
      setCurrent(updated)
      onChanged?.(updated)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update verification')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="lightbox-backdrop" onClick={onClose} role="presentation">
      <figure className="lightbox" onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h3>
            {current.task_title ?? 'Submission'}{' '}
            {current.verified_at && (
              <span className="badge done">
                <BadgeCheck size={13} /> verified
              </span>
            )}
          </h3>
          <button type="button" className="btn-ghost icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="lightbox-photo">
          {photoUrl === 'error' ? (
            <div className="photo-thumb muted small">photo unavailable</div>
          ) : photoUrl ? (
            <img src={photoUrl} alt={current.task_title ?? 'submission photo'} />
          ) : (
            <div className="photo-thumb muted small">loading photo…</div>
          )}
        </div>

        <figcaption className="lightbox-meta">
          <p>
            <strong>{current.user_name ?? 'Hunter'}</strong>
            {current.note ? <> · “{current.note}”</> : null}
          </p>
          <p className="muted small">
            Submitted {formatDateTime(current.created_at)}
            {current.exif_taken_at ? <> · Taken (EXIF) {formatDateTime(current.exif_taken_at)}</> : null}
          </p>
          <p className="muted small">
            {current.exif_latitude !== null && current.exif_longitude !== null ? (
              <>
                📍 {current.exif_latitude.toFixed(5)}, {current.exif_longitude.toFixed(5)}
                {current.distance_meters !== null
                  ? ` · ${formatDistance(current.distance_meters, units)} from task`
                  : ''}
              </>
            ) : (
              'No EXIF location in photo'
            )}
          </p>
          <p className="row">
            {(() => {
              const rel = circleRelation(current.distance_meters, current.task_radius_meters)
              if (!rel) return null
              return rel.inside ? (
                <span className="badge done">
                  inside circle by {formatDistance(rel.edgeDistanceMeters, units)} (radius{' '}
                  {formatDistance(current.task_radius_meters, units)})
                </span>
              ) : (
                <span className="badge warn">
                  outside circle by {formatDistance(rel.edgeDistanceMeters, units)} (radius{' '}
                  {formatDistance(current.task_radius_meters, units)})
                </span>
              )
            })()}
            {current.verified_at && (
              <span className="muted small">Verified {formatDateTime(current.verified_at)}</span>
            )}
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            {canVerify &&
              (current.verified_at ? (
                <button type="button" className="danger" disabled={busy} onClick={toggleVerified}>
                  Remove verification
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={toggleVerified}>
                  <BadgeCheck size={15} /> {busy ? 'Saving…' : 'Mark verified'}
                </button>
              ))}
            <button type="button" className="btn-ghost" onClick={onClose}>
              Close
            </button>
          </div>
        </figcaption>
      </figure>
    </div>
  )
}
