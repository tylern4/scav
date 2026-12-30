from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..access import game_by_invite
from ..auth import create_access_token, get_current_user, hash_password, verify_password
from ..config import settings
from ..database import get_db
from ..models import GameMembership, Role, User
from ..schemas import (
    InviteInfoOut,
    LoginRequest,
    RegisterOut,
    RegisterRequest,
    TokenOut,
    UserOut,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=RegisterOut, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Annotated[Session, Depends(get_db)]):
    email = payload.email.lower()
    if db.scalar(select(User).where(User.email == email)) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with that email already exists",
        )

    game = None
    role = Role.hunter.value
    if payload.invite_token:
        game = game_by_invite(db, payload.invite_token)
        if game is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="Invalid or expired signup link"
            )
    elif payload.invite_code and settings.invite_code and payload.invite_code == settings.invite_code:
        role = Role.gm.value
    elif (db.scalar(select(func.count(User.id))) or 0) == 0:
        # First account on a fresh instance bootstraps the GM account.
        role = Role.gm.value
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hunters must join via a game signup link; game masters need the setup code.",
        )

    user = User(
        name=payload.name.strip(),
        email=email,
        password_hash=hash_password(payload.password),
        role=role,
    )
    db.add(user)
    db.flush()
    if game is not None:
        db.add(
            GameMembership(
                game_id=game.id, user_id=user.id, team_name=(payload.team_name or None)
            )
        )
    db.commit()
    db.refresh(user)
    return RegisterOut(user=UserOut.model_validate(user), access_token=create_access_token(user))


@router.post("/login", response_model=TokenOut)
def login(payload: LoginRequest, db: Annotated[Session, Depends(get_db)]):
    user = db.scalar(select(User).where(User.email == payload.email.lower()))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect email or password"
        )
    return TokenOut(access_token=create_access_token(user), user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def me(current_user: Annotated[User, Depends(get_current_user)]):
    return current_user


@router.get("/invite/{token}", response_model=InviteInfoOut)
def invite_info(token: str, db: Annotated[Session, Depends(get_db)]):
    game = game_by_invite(db, token)
    if game is None:
        raise HTTPException(status_code=404, detail="Invalid or expired signup link")
    return InviteInfoOut(game_id=game.id, game_title=game.title)
