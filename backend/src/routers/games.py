from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..access import get_accessible_game, get_owned_game, hash_token, is_member
from ..auth import get_current_user, get_gm_user
from ..database import get_db
from ..geo import should_auto_approve
from ..models import Game, GameMembership, Role, Submission, Task, User, new_signup_token
from ..schemas import (
    GameCreate,
    GameOut,
    GameUpdate,
    InviteOut,
    LeaderboardEntry,
    MemberOut,
)

router = APIRouter(prefix="/games", tags=["games"])


def _game_out(db: Session, game: Game, user: User) -> GameOut:
    out = GameOut.model_validate(game)
    out.is_owner = game.gm_id == user.id
    out.task_count = db.scalar(select(func.count(Task.id)).where(Task.game_id == game.id)) or 0
    out.member_count = (
        db.scalar(select(func.count(GameMembership.id)).where(GameMembership.game_id == game.id))
        or 0
    )
    if not out.is_owner:
        out.completed_count = (
            db.scalar(
                select(func.count(Submission.id)).where(
                    Submission.game_id == game.id, Submission.user_id == user.id
                )
            )
            or 0
        )
    return out


@router.post("", response_model=GameOut, status_code=status.HTTP_201_CREATED)
def create_game(
    payload: GameCreate,
    db: Annotated[Session, Depends(get_db)],
    gm: Annotated[User, Depends(get_gm_user)],
):
    game = Game(
        title=payload.title.strip(),
        description=payload.description,
        gm_id=gm.id,
        signup_token_hash=hash_token(new_signup_token()),
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        auto_approve_points=payload.auto_approve_points,
    )
    db.add(game)
    db.commit()
    db.refresh(game)
    return _game_out(db, game, gm)


@router.get("", response_model=list[GameOut])
def list_games(
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    owned = list(db.scalars(select(Game).where(Game.gm_id == user.id).order_by(Game.id.desc())))
    member_ids = list(
        db.scalars(select(GameMembership.game_id).where(GameMembership.user_id == user.id))
    )
    member_of = (
        list(db.scalars(select(Game).where(Game.id.in_(member_ids)).order_by(Game.id.desc())))
        if member_ids
        else []
    )
    seen = {g.id for g in owned}
    return [_game_out(db, g, user) for g in owned + [g for g in member_of if g.id not in seen]]


@router.get("/{game_id}", response_model=GameOut)
def get_game(
    game_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    return _game_out(db, get_accessible_game(db, game_id, user), user)


@router.patch("/{game_id}", response_model=GameOut)
def update_game(
    game_id: int,
    payload: GameUpdate,
    db: Annotated[Session, Depends(get_db)],
    gm: Annotated[User, Depends(get_gm_user)],
):
    game = get_owned_game(db, game_id, gm)
    data = payload.model_dump(exclude_unset=True)
    for field, value in data.items():
        setattr(game, field, value)
    if data.get("auto_approve_points") is True:
        # Switching to auto-approve approves pending submissions that are
        # inside their task's completion circle (or have no circle).
        now = datetime.now(timezone.utc)
        pending = db.scalars(
            select(Submission).where(
                Submission.game_id == game.id, Submission.verified_at.is_(None)
            )
        ).all()
        for sub in pending:
            radius = sub.task.radius_meters if sub.task else None
            if should_auto_approve(sub.distance_meters, radius):
                sub.verified_at = now
                sub.verified_by = gm.id
    db.commit()
    db.refresh(game)
    return _game_out(db, game, gm)


@router.delete("/{game_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_game(
    game_id: int,
    db: Annotated[Session, Depends(get_db)],
    gm: Annotated[User, Depends(get_gm_user)],
):
    game = get_owned_game(db, game_id, gm)
    db.delete(game)
    db.commit()
    return None


@router.post("/{game_id}/invite", response_model=InviteOut)
def create_invite(
    game_id: int,
    db: Annotated[Session, Depends(get_db)],
    gm: Annotated[User, Depends(get_gm_user)],
):
    """Mint (or rotate) the signup link token. The plain token is returned once."""
    game = get_owned_game(db, game_id, gm)
    token = new_signup_token()
    game.signup_token_hash = hash_token(token)
    db.commit()
    return InviteOut(game_id=game.id, signup_token=token, signup_path=f"/join/{token}")


@router.get("/{game_id}/members", response_model=list[MemberOut])
def list_members(
    game_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    get_accessible_game(db, game_id, user)
    rows = db.execute(
        select(GameMembership, User)
        .join(User, User.id == GameMembership.user_id)
        .where(GameMembership.game_id == game_id)
        .order_by(GameMembership.joined_at)
    ).all()
    out = []
    for membership, member in rows:
        subs = db.scalars(
            select(Submission).where(
                Submission.game_id == game_id, Submission.user_id == member.id
            )
        ).all()
        # Points only count once approved (auto-approve or GM verification).
        points = sum(
            (s.task.points if s.task else 0) for s in subs if s.verified_at is not None
        )
        out.append(
            MemberOut(
                user_id=member.id,
                name=member.name,
                email=member.email,
                team_name=membership.team_name,
                joined_at=membership.joined_at,
                completed_count=len(subs),
                points=points,
            )
        )
    return out


@router.get("/{game_id}/leaderboard", response_model=list[LeaderboardEntry])
def leaderboard(
    game_id: int,
    db: Annotated[Session, Depends(get_db)],
    user: Annotated[User, Depends(get_current_user)],
):
    get_accessible_game(db, game_id, user)
    rows = db.execute(
        select(GameMembership, User)
        .join(User, User.id == GameMembership.user_id)
        .where(GameMembership.game_id == game_id)
    ).all()
    entries = []
    for membership, member in rows:
        subs = db.scalars(
            select(Submission).where(
                Submission.game_id == game_id, Submission.user_id == member.id
            )
        ).all()
        entries.append(
            LeaderboardEntry(
                user_id=member.id,
                name=member.name,
                team_name=membership.team_name,
                completed_count=len(subs),
                points=sum(
                    (s.task.points if s.task else 0)
                    for s in subs
                    if s.verified_at is not None
                ),
            )
        )
    return sorted(entries, key=lambda e: (-e.points, -e.completed_count, e.name))
