import os
import sys
import tempfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

# SQLite for tests (no Postgres needed locally or in CI); production uses Postgres.
_db_file = Path(tempfile.mkdtemp()) / "test.db"
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_db_file}")
os.environ.setdefault("JWT_SECRET", "test-secret")
os.environ.setdefault("INVITE_CODE", "gm-setup-code")
os.environ.setdefault("S3_BUCKET", "")
os.environ.setdefault("UPLOADS_DIR", str(Path(tempfile.mkdtemp()) / "uploads"))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from src.config import settings
from src.database import get_db
from src.main import app
from src.migrations import run_migrations
from src.models import Base


@pytest.fixture(scope="session")
def engine():
    run_migrations()
    eng = create_engine(settings.database_url, connect_args={"check_same_thread": False})
    Base.metadata.create_all(eng)
    yield eng
    eng.dispose()


@pytest.fixture()
def db_session(engine):
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    session = factory()
    yield session
    session.close()


@pytest.fixture(autouse=True)
def _clean_tables(engine):
    with engine.begin() as conn:
        if settings.database_url.startswith("postgresql"):
            conn.execute(
                text(
                    "TRUNCATE TABLE submissions, tasks, game_memberships, games, users "
                    "RESTART IDENTITY CASCADE"
                )
            )
        else:
            for table in ("submissions", "tasks", "game_memberships", "games", "users"):
                conn.execute(text(f"DELETE FROM {table}"))
    yield


@pytest.fixture()
def client(db_session):
    def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture()
def make_gm(client):
    def _make(email="gm@example.com", password="password123"):
        res = client.post(
            "/api/auth/register",
            json={"name": "Game Master", "email": email, "password": password, "invite_code": settings.invite_code},
        )
        assert res.status_code == 201, res.text
        body = res.json()
        return body["user"], {"Authorization": f"Bearer {body['access_token']}"}

    return _make


@pytest.fixture()
def gm(make_gm):
    return make_gm()


@pytest.fixture()
def game(client, gm):
    _, headers = gm
    res = client.post("/api/games", json={"title": "City Hunt", "description": "Find things"}, headers=headers)
    assert res.status_code == 201, res.text
    g = res.json()
    invite = client.post(f"/api/games/{g['id']}/invite", headers=headers)
    assert invite.status_code == 200, invite.text
    g["invite_token"] = invite.json()["signup_token"]
    g["invite_path"] = invite.json()["signup_path"]
    return g


@pytest.fixture()
def make_hunter(client):
    def _make(game, email="hunter@example.com", password="password123", name="Hannah Hunter"):
        res = client.post(
            "/api/auth/register",
            json={
                "name": name,
                "email": email,
                "password": password,
                "invite_token": game["invite_token"],
                "team_name": "Team A",
            },
        )
        assert res.status_code == 201, res.text
        body = res.json()
        assert body["user"]["role"] == "hunter"
        return body["user"], {"Authorization": f"Bearer {body['access_token']}"}

    return _make


@pytest.fixture()
def hunter(make_hunter, game):
    return make_hunter(game)
