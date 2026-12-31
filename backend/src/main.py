from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .migrations import run_migrations
from .routers import auth, config, games, submissions, tasks
from .storage import storage


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.jwt_secret in ("dev-secret-change-me", "change-me"):
        raise RuntimeError(
            "JWT_SECRET is set to a weak default. Set a strong random value in .env before running."
        )
    run_migrations()
    storage.ensure_bucket()
    yield


app = FastAPI(title="Scavenger Hunt API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api")
app.include_router(config.router, prefix="/api")
app.include_router(games.router, prefix="/api")
app.include_router(tasks.router, prefix="/api")
app.include_router(submissions.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"status": "ok", "storage": "s3" if storage.configured else "local"}
