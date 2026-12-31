import uuid
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..access import get_accessible_game
from ..auth import get_current_user
from ..database import get_db
from ..exif_utils import decode_heic_to_jpeg, is_heic, parse_exif
from ..geo import haversine_m, should_auto_approve
from ..models import Game, Submission, Task, User
from ..schemas import SubmissionOut
from ..storage import storage

router = APIRouter(tags=["submissions"])

MAX_PHOTO_BYTES = 20 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}


def _out(sub: Submission) -> SubmissionOut:
    out = SubmissionOut.model_validate(sub)
    out.user_name = sub.user.name if sub.user else None
    out.task_title = sub.task.title if sub.task else None
    if sub.task is not None:
        out.task_radius_meters = sub.task.radius_meters
        if sub.task.radius_meters is not None and sub.distance_meters is not None:
            out.within_geofence = sub.distance_meters <= sub.task.radius_meters
    public = storage.url(sub.photo_key)
    out.photo_url = public or f"/api/submissions/{sub.id}/photo"
    return out


@router.post(
    "/tasks/{task_id}/submissions",
    response_model=SubmissionOut,
    status_code=status.HTTP_201_CREATED,
)
async def submit_photo(
    task_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
    photo: UploadFile = File(...),
    note: str | None = Form(default=None),
    latitude: float | None = Form(default=None),
    longitude: float | None = Form(default=None),
):
    """Complete a task by uploading a photo. EXIF GPS/time are extracted and
    the distance from the task location is computed when both are known."""
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    # Owner or member only (raises 403 otherwise).
    get_accessible_game(db, task.game_id, user)

    if (latitude is not None and not -90 <= latitude <= 90) or (
        longitude is not None and not -180 <= longitude <= 180
    ):
        raise HTTPException(status_code=400, detail="Invalid latitude/longitude")

    content_type = (photo.content_type or "").lower()
    data = await photo.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty photo upload")
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(status_code=413, detail="Photo exceeds 20 MB limit")
    if content_type and content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported photo type: {content_type}")

    exif = parse_exif(data)
    # iOS WKWebView strips EXIF GPS from live camera captures, so the client
    # may send its current position with the upload as a fallback location.
    photo_lat = exif.latitude if exif.latitude is not None else latitude
    photo_lng = exif.longitude if exif.longitude is not None else longitude
    # iPhone HEIC: store a JPEG conversion so browsers can display thumbnails.
    stored_data = decode_heic_to_jpeg(data)
    stored_type = "image/jpeg" if stored_data is not data and is_heic(data) else (content_type or "image/jpeg")
    ext = (photo.filename or "photo.jpg").rsplit(".", 1)[-1].lower() if "." in (photo.filename or "") else "jpg"
    if ext not in ("jpg", "jpeg", "png", "webp", "heic", "heif"):
        ext = "jpg"
    if stored_type == "image/jpeg" and ext in ("heic", "heif"):
        ext = "jpg"
    key = f"games/{task.game_id}/tasks/{task.id}/users/{user.id}/{uuid.uuid4().hex}.{ext}"
    storage.put(key, stored_data, stored_type)

    distance = None
    if (
        photo_lat is not None
        and photo_lng is not None
        and task.latitude is not None
        and task.longitude is not None
    ):
        distance = haversine_m(task.latitude, task.longitude, photo_lat, photo_lng)

    game = db.get(Game, task.game_id)
    auto_approve = (
        bool(game.auto_approve_points) if game is not None else True
    ) and should_auto_approve(distance, task.radius_meters)
    approved_at = datetime.now(timezone.utc) if auto_approve else None
    approved_by = game.gm_id if (auto_approve and game is not None) else None

    sub = db.scalar(
        select(Submission).where(Submission.task_id == task.id, Submission.user_id == user.id)
    )
    if sub is not None:
        old_key = sub.photo_key
        sub.photo_key = key
        sub.content_type = stored_type
        sub.size_bytes = len(stored_data)
        sub.note = note
        sub.exif_latitude = photo_lat
        sub.exif_longitude = photo_lng
        sub.exif_taken_at = exif.taken_at
        sub.distance_meters = distance
        # A replaced photo needs re-verification unless points auto-approve.
        sub.verified_at = approved_at
        sub.verified_by = approved_by
        db.commit()
        db.refresh(sub)
        if old_key != key:
            storage.delete(old_key)
    else:
        sub = Submission(
            task_id=task.id,
            game_id=task.game_id,
            user_id=user.id,
            photo_key=key,
            content_type=stored_type,
            size_bytes=len(stored_data),
            note=note,
            exif_latitude=photo_lat,
            exif_longitude=photo_lng,
            exif_taken_at=exif.taken_at,
            distance_meters=distance,
            verified_at=approved_at,
            verified_by=approved_by,
        )
        db.add(sub)
        db.commit()
        db.refresh(sub)
    return _out(sub)


@router.get("/games/{game_id}/submissions", response_model=list[SubmissionOut])
def list_game_submissions(
    game_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    game = get_accessible_game(db, game_id, user)
    subs = list(
        db.scalars(
            select(Submission).where(Submission.game_id == game_id).order_by(Submission.id.desc())
        ).all()
    )
    # Hunters only see their own submissions in list view; the GM sees all.
    if game.gm_id != user.id:
        subs = [s for s in subs if s.user_id == user.id]
    return [_out(s) for s in subs]


@router.get("/submissions/mine", response_model=list[SubmissionOut])
def my_submissions(
    game_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    get_accessible_game(db, game_id, user)
    subs = db.scalars(
        select(Submission)
        .where(Submission.game_id == game_id, Submission.user_id == user.id)
        .order_by(Submission.id.desc())
    ).all()
    return [_out(s) for s in subs]


@router.get("/submissions/{submission_id}/photo")
def get_photo(
    submission_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    sub = db.get(Submission, submission_id)
    if sub is None:
        raise HTTPException(status_code=404, detail="Submission not found")
    game = get_accessible_game(db, sub.game_id, user)
    if user.id != sub.user_id and game.gm_id != user.id:
        raise HTTPException(status_code=403, detail="You cannot view this photo")
    try:
        data = storage.get(sub.photo_key)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Photo file not found")
    return Response(content=data, media_type=sub.content_type)


@router.post("/submissions/{submission_id}/verify", response_model=SubmissionOut)
def verify_submission(
    submission_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    """Game master marks a submission in their game as verified."""
    sub = db.get(Submission, submission_id)
    if sub is None:
        raise HTTPException(status_code=404, detail="Submission not found")
    game = get_accessible_game(db, sub.game_id, user)
    if game.gm_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Only the game master may verify submissions"
        )
    sub.verified_at = datetime.now(timezone.utc)
    sub.verified_by = user.id
    db.commit()
    db.refresh(sub)
    return _out(sub)


@router.delete("/submissions/{submission_id}/verify", response_model=SubmissionOut)
def unverify_submission(
    submission_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    sub = db.get(Submission, submission_id)
    if sub is None:
        raise HTTPException(status_code=404, detail="Submission not found")
    game = get_accessible_game(db, sub.game_id, user)
    if game.gm_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Only the game master may verify submissions"
        )
    sub.verified_at = None
    sub.verified_by = None
    db.commit()
    db.refresh(sub)
    return _out(sub)


@router.delete("/submissions/{submission_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_submission(
    submission_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    sub = db.get(Submission, submission_id)
    if sub is None:
        raise HTTPException(status_code=404, detail="Submission not found")
    if sub.user_id != user.id:
        raise HTTPException(status_code=403, detail="You can only remove your own submissions")
    key = sub.photo_key
    db.delete(sub)
    db.commit()
    storage.delete(key)
    return None
