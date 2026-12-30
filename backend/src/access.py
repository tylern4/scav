"""Shared game access helpers."""

import hashlib

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Game, GameMembership, User


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def game_by_invite(db: Session, token: str) -> Game | None:
    if not token:
        return None
    return db.scalar(select(Game).where(Game.signup_token_hash == hash_token(token)))


def is_member(db: Session, game_id: int, user_id: int) -> bool:
    return (
        db.scalar(
            select(GameMembership).where(
                GameMembership.game_id == game_id, GameMembership.user_id == user_id
            )
        )
        is not None
    )


def get_accessible_game(db: Session, game_id: int, user: User) -> Game:
    game = db.get(Game, game_id)
    if game is None:
        raise HTTPException(status_code=404, detail="Game not found")
    if game.gm_id != user.id and not is_member(db, game_id, user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="You are not part of this game"
        )
    return game


def get_owned_game(db: Session, game_id: int, user: User) -> Game:
    game = db.get(Game, game_id)
    if game is None:
        raise HTTPException(status_code=404, detail="Game not found")
    if game.gm_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Only the game master may do this"
        )
    return game
