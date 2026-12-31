# Scav

Build and play **scavenger hunts** with your friends.

- **Game masters (GM)** create games, generate a signup link, and build tasks
  with categories, locations, points, geofence radii, and tags.
- **Hunters** join via the GM's signup link (`/join/<token>`), then search,
  filter, and sort tasks — including *closest to me* — see them on a map
  (Leaflet / OpenStreetMap), and complete tasks by uploading a photo.
- Photo uploads are stored in S3-compatible object storage (RustFS locally,
  any external S3 via env vars). **EXIF GPS coordinates and capture time** are
  extracted from each photo, and the distance from the task location is
  computed and shown to the GM (along with the hunter's leaderboard).

Tech stack (modeled on `baby-tracking-app` / `vynl`): FastAPI + SQLAlchemy +
Alembic + PostgreSQL backend, React + Vite + TypeScript frontend served by
nginx, JWT auth with bcrypt passwords, Docker Compose, and GitHub Actions CI
publishing backend/frontend images to GHCR (`ghcr.io/tylern4/scav/...`).

## Quick start

Interactive setup — generates random passwords/secrets into `.env` and asks
about DB name/user, the GM invite code, storage (bundled RustFS vs external
S3), and host ports:

```sh
./setup.sh            # interactive; add --yes for defaults + generated secrets
docker compose up --build
```

Or manually:

```sh
cp .env.example .env   # adjust secrets (JWT_SECRET, INVITE_CODE, RUSTFS_*)
docker compose up --build
```

- Frontend: http://localhost:8080
- Backend API: http://localhost:8000/api/health
- RustFS S3 API / console: http://localhost:9000 / http://localhost:9001

1. Register as the **game master** (first account, or with `INVITE_CODE`).
2. Create a game → **Signup link** → share the link with hunters.
3. Add tasks (title, category, tags, location name + lat/lng, points).
4. Hunters sign up through the link, browse the map/filters, and upload a
   photo per task to complete it.

## Roles & signup links

|          | Game master                                                | Hunter                                  |
| -------- | ---------------------------------------------------------- | --------------------------------------- |
| Register | First account on the instance, or with `INVITE_CODE`       | Only via a game signup link (`/join/…`) |
| Can      | Create/delete games & tasks, mint/rotate signup links, view all submissions, members, leaderboard | Upload photos to complete tasks, see own submissions & score |

Signup tokens are stored only as SHA-256 hashes; the GM sees the plain link
once per mint. Minting a new link invalidates the old one.

## Photo storage (RustFS / external S3)

By default photos go to the bundled **RustFS** container (`scav-photos`
bucket, auto-created by the backend on startup). To use an external S3
bucket (AWS S3, MinIO, …) set these in `.env` and remove/override the
`rustfs` service, e.g. with `docker-compose.override.yml`:

```ini
S3_BUCKET=my-scav-photos
S3_ENDPOINT_URL=            # empty = AWS default endpoint
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=AKIA...
S3_SECRET_ACCESS_KEY=...
S3_PUBLIC_URL=              # optional public/CDN base URL for photos
```

With no `S3_BUCKET` set, the backend falls back to local-disk storage
(`UPLOADS_DIR`), which is what the test suite uses.

## Testing GPS on a phone over HTTP

Browsers only expose geolocation in secure contexts (HTTPS or `localhost`),
so opening the app at `http://<lan-ip>:8080` on a phone blocks GPS even
though the app itself works fine over HTTP. For local testing you can:

- **Chrome/Android (or desktop Chrome):** visit
  `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, add your exact
  origin (e.g. `http://192.168.1.50:8080`), relaunch the browser, then use
  **Closest to me** — the app always attempts GPS (including over HTTP) and
  works when the origin is treated as secure.
- **USB/localhost:** access via `http://localhost:8080` on the same machine
  (or USB port-forwarding to the phone) — `localhost` is a secure context.
- **No flags:** use the manual-coordinates fallback in the filter bar
  ("Can't use GPS? Enter coordinates"), which sorts tasks nearest-first from
  any lat/lng you type. It also auto-opens when GPS fails.

## Map providers

The map provider is configurable in `.env` (`setup.sh` asks too). The
backend serves the effective config at `GET /api/config/maps` (public
browser keys only; Apple tokens are signed server-side) and falls back to
OpenStreetMap if the selected provider's key/token is missing.

| `MAP_PROVIDER` | What it uses | Needs |
| -------------- | ------------ | ----- |
| `osm` (default) | Leaflet + OpenStreetMap tiles | nothing |
| `mapquest` | Leaflet + MapQuest tiles | `MAPQUEST_API_KEY` |
| `google` | Google Maps JS API | `GOOGLE_MAPS_API_KEY` (browser-restricted key; Google billing enabled) |
| `apple` | Apple MapKit JS | `APPLE_MAPKIT_KEY_ID`, `APPLE_MAPKIT_TEAM_ID`, `APPLE_MAPKIT_PRIVATE_KEY` (the `.p8` key base64-encoded on one line: `base64 -w0 AuthKey_XXXX.p8`) |

Notes: Google requires the official JS API (billing account, referrer-
restricted key). Apple tokens are signed by the backend (ES256, ~25 min
expiry) from the `.p8` key — keep that key server-side only; it never
reaches the browser. MapQuest/OSM share the Leaflet implementation.

## Development

Backend tests run against SQLite (no Postgres needed); production uses
Postgres via the Alembic migration in `backend/alembic`.

```sh
# Backend (locally with venv, or in Docker)
cd backend && pip install -r requirements-dev.txt && pytest

# Docker (matches CI more closely):
docker build -t scav-backend:test ./backend
docker run --rm -v "$PWD/backend/tests:/app/tests:ro" scav-backend:test \
  sh -c "pip install -q pytest==8.3.4 httpx==0.28.1 && python -m pytest tests -q"

# Frontend
cd frontend && npm ci && npm test && npm run build
```

## API overview

- `POST /api/auth/register` · `POST /api/auth/login` · `GET /api/auth/me`
- `GET /api/auth/invite/{token}` — validate a signup link
- `POST/GET /api/games`, `GET/PATCH/DELETE /api/games/{id}`
- `POST /api/games/{id}/invite` (GM) — mint/rotate signup link
- `GET /api/games/{id}/members` · `GET /api/games/{id}/leaderboard`
- `POST/GET /api/games/{id}/tasks` — list supports
  `search, category, tag, completed, sort=newest|nearest|points|title, lat, lng`
- `GET/PATCH/DELETE /api/tasks/{id}`
- `POST /api/tasks/{id}/submissions` (multipart `photo`, optional `note`) —
  extracts EXIF GPS/time, stores the photo in S3, returns distance to task
- `GET /api/games/{id}/submissions` (GM sees all, hunters see their own)
- `GET /api/submissions/{id}/photo` — stream the photo (auth required)
- `DELETE /api/submissions/{id}` — remove your own submission

## CI / containers

`.github/workflows/ci.yml` runs backend + frontend tests on every push/PR,
and on pushes to `main` builds and pushes:

- `ghcr.io/tylern4/scav/backend:latest` (+ `:sha`)
- `ghcr.io/tylern4/scav/frontend:latest` (+ `:sha`)
