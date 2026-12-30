from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..access import get_accessible_game, get_owned_game
from ..auth import get_current_user, get_gm_user
from ..database import get_db
from ..geo import haversine_m
from ..models import Submission, Task, User
from ..schemas import TaskCreate, TaskOut, TaskUpdate

router = APIRouter(tags=["tasks"])


def _clean_tags(tags: list[str] | None) -> list[str]:
    seen, out = set(), []
    for t in tags or []:
        v = t.strip().lower()
        if v and v not in seen:
            seen.add(v)
            out.append(v)
    return out


def _task_out(task: Task, completed_ids: dict[int, int], lat: float | None, lng: float | None) -> TaskOut:
    out = TaskOut.model_validate(task)
    out.completed = task.id in completed_ids
    out.submission_id = completed_ids.get(task.id)
    if lat is not None and lng is not None and task.latitude is not None and task.longitude is not None:
        out.distance_meters = haversine_m(lat, lng, task.latitude, task.longitude)
    return out


@router.post("/games/{game_id}/tasks", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(
    game_id: int,
    payload: TaskCreate,
    db: Annotated[Session, Depends(get_db)],
    gm: Annotated[User, Depends(get_gm_user)],
):
    get_owned_game(db, game_id, gm)
    task = Task(
        game_id=game_id,
        title=payload.title.strip(),
        description=payload.description,
        category=payload.category.strip().lower() or "general",
        tags=_clean_tags(payload.tags),
        location_name=payload.location_name,
        latitude=payload.latitude,
        longitude=payload.longitude,
        points=payload.points,
        radius_meters=payload.radius_meters,
        created_by=gm.id,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return _task_out(task, {}, None, None)


@router.get("/games/{game_id}/tasks", response_model=list[TaskOut])
def list_tasks(
    game_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    completed: bool | None = Query(default=None),
    sort: str = Query(default="newest"),
    lat: float | None = Query(default=None, ge=-90, le=90),
    lng: float | None = Query(default=None, ge=-180, le=180),
):
    get_accessible_game(db, game_id, user)
    tasks = list(db.scalars(select(Task).where(Task.game_id == game_id)).all())
    subs = db.scalars(
        select(Submission).where(Submission.game_id == game_id, Submission.user_id == user.id)
    ).all()
    completed_ids = {s.task_id: s.id for s in subs}

    if search:
        q = search.lower()
        def matches(t: Task) -> bool:
            hay = " ".join(
                str(x or "")
                for x in (t.title, t.description, t.category, t.location_name, *(t.tags or []))
            ).lower()
            return q in hay
        tasks = [t for t in tasks if matches(t)]
    if category:
        tasks = [t for t in tasks if t.category == category.lower()]
    if tag:
        tasks = [t for t in tasks if tag.lower() in (t.tags or [])]
    if completed is True:
        tasks = [t for t in tasks if t.id in completed_ids]
    elif completed is False:
        tasks = [t for t in tasks if t.id not in completed_ids]

    if sort == "nearest" and lat is not None and lng is not None:
        tasks.sort(
            key=lambda t: (
                haversine_m(lat, lng, t.latitude, t.longitude)
                if t.latitude is not None and t.longitude is not None
                else float("inf")
            )
        )
    elif sort == "points":
        tasks.sort(key=lambda t: -t.points)
    elif sort == "title":
        tasks.sort(key=lambda t: t.title.lower())
    else:
        tasks.sort(key=lambda t: -t.id)

    return [_task_out(t, completed_ids, lat, lng) for t in tasks]


@router.get("/tasks/{task_id}", response_model=TaskOut)
def get_task(
    task_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
    lat: float | None = Query(default=None),
    lng: float | None = Query(default=None),
):
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    get_accessible_game(db, task.game_id, user)
    sub = db.scalar(
        select(Submission).where(Submission.task_id == task.id, Submission.user_id == user.id)
    )
    return _task_out(task, {task.id: sub.id} if sub else {}, lat, lng)


@router.patch("/tasks/{task_id}", response_model=TaskOut)
def update_task(
    task_id: int,
    payload: TaskUpdate,
    db: Annotated[Session, Depends(get_db)],
    gm: Annotated[User, Depends(get_gm_user)],
):
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    get_owned_game(db, task.game_id, gm)
    data = payload.model_dump(exclude_unset=True)
    if "tags" in data:
        data["tags"] = _clean_tags(data["tags"])
    if "category" in data and data["category"]:
        data["category"] = data["category"].strip().lower()
    for field, value in data.items():
        setattr(task, field, value)
    db.commit()
    db.refresh(task)
    return _task_out(task, {}, None, None)


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: int,
    db: Annotated[Session, Depends(get_db)],
    gm: Annotated[User, Depends(get_gm_user)],
):
    task = db.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    get_owned_game(db, task.game_id, gm)
    db.delete(task)
    db.commit()
    return None
