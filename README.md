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

### Getting a MapQuest key

1. Go to <https://developer.mapquest.com> and sign up / sign in.
2. Verify your email address, then open **My Keys** (developer dashboard).
3. Create a new key (you may need to create an "app" first, depending on
   the current dashboard layout) and copy the API key.
4. Put it in `.env`: `MAP_PROVIDER=mapquest`, `MAPQUEST_API_KEY=<key>`.
   MapQuest's free tier is generous for a hobby/self-hosted app; watch the
   usage shown in the dashboard.

### Getting a Google Maps key

1. Go to the [Google Cloud Console](https://console.cloud.google.com) and
   create (or select) a project.
2. **Billing must be enabled** on the project (add a billing account under
   **Billing**) — the Maps JavaScript API requires it, even within the
   free-usage allowance. Set a budget alert so you can't be surprised.
3. **APIs & Services → Library**: search for **Maps JavaScript API** and
   click **Enable**.
4. **APIs & Services → Credentials → Create credentials → API key**.
5. Restrict the key (strongly recommended — it ships to browsers):
   - **API restrictions:** restrict to *Maps JavaScript API* only.
   - **Application restrictions:** *Websites*, then add your referrers,
     e.g. `localhost:8080/*`, `localhost/*`, and your real domain
     (`your-domain/*`) if you serve Scav from one.
6. Put it in `.env`: `MAP_PROVIDER=google`,
   `GOOGLE_MAPS_API_KEY=<key>`, then restart the backend
   (`docker compose up -d backend`) and hard-refresh the page.

### Getting an Apple Maps (MapKit JS) key

Apple requires a paid **Apple Developer Program** membership for MapKit keys.

1. At <https://developer.apple.com>, sign in with your developer account.
2. **Certificates, Identifiers & Profiles → Keys → +** to create a key.
   Enable **MapKit JS**, give it a name, and save.
3. Download the **`.p8` private key file** — Apple only lets you download
   it once; store it somewhere safe (it never leaves your server).
4. Note your **Key ID** (shown in the key's details) and your **Team ID**
   (top-right of the developer portal under your name / Membership page).
5. Encode the private key as one line of base64 for `.env` (Linux/macOS):
   `python3 -c "import base64,sys;print(base64.b64encode(open(sys.argv[1],'rb').read()).decode())" AuthKey_XXXXXXX.p8`
6. Fill in `.env`:
   `MAP_PROVIDER=apple`, `APPLE_MAPKIT_KEY_ID=<key id>`,
   `APPLE_MAPKIT_TEAM_ID=<team id>`,
   `APPLE_MAPKIT_PRIVATE_KEY=<base64 from step 5>` — then restart the
   backend. The backend signs a fresh token per request
   (`GET /api/config/maps`); the `.p8` key itself is never sent to browsers.

If any provider is misconfigured (missing key/token), the app silently
falls back to OpenStreetMap tiles so the maps always render.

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

## iOS app (Capacitor)

The iOS app is a Capacitor shell (`frontend/ios/App`) around the same web
frontend, talking to the same backend API. It uses Capacitor 9 (Swift
Package Manager, no CocoaPods) and requires **Node 24** for the Capacitor
CLI. Building/running it requires a Mac with Xcode for signing/device
runs (CI builds it on a macOS runner — see below).

```sh
cd frontend
npm install
# Bundle mode: bake your backend URL into the web build, then sync into ios/
VITE_API_BASE=https://your-scav-host:8000 VITE_PUBLIC_WEB_URL=https://your-scav-host:8080 npm run cap:sync
npm run cap:open   # opens frontend/ios/App/App.xcworkspace in Xcode
```

- In Xcode: select your development team under **Signing & Capabilities**
  for the `App` target, then run on a simulator or a connected iPhone
  (camera capture only works on a real device).
- The app id is `io.github.tylern4.scav`; change it in
  `frontend/capacitor.config.ts` before submitting anywhere.
- Camera/photo/location permission strings are already in
  `frontend/ios/App/App/Info.plist` (`NSCameraUsageDescription`,
  `NSPhotoLibraryUsageDescription`, `NSLocationWhenInUseUsageDescription`).
- Dev alternative: skip bundling and point the shell at your running
  frontend instead —
  `CAPACITOR_SERVER_URL=https://your-scav-host:8080 npx cap sync ios`
  (see `frontend/capacitor.config.ts`). With a remote server URL the
  relative `/api` calls work through the frontend's nginx proxy, so
  `VITE_API_BASE` isn't needed in that mode.
- After any frontend change: re-run `npm run cap:sync` (with the same
  `VITE_API_BASE`) to refresh the bundled assets. `frontend/ios/App/App/public`
  is generated by sync and gitignored.
- CI also builds it: the `ios-build` job in `.github/workflows/ci.yml` runs
  on a macOS runner (npm ci → web build → `cap sync ios` → `xcodebuild`
  simulator build) and uploads the resulting `.app` as the
  `scav-ios-simulator-build` artifact. Set the repo variable
  `VITE_API_BASE` (Settings → Secrets and variables → Actions → Variables)
  to bake your backend URL into CI builds.

## CI / containers

`.github/workflows/ci.yml` runs backend + frontend tests on every push/PR,
and on pushes to `main` builds and pushes:

- `ghcr.io/tylern4/scav/backend:latest` (+ `:sha`)
- `ghcr.io/tylern4/scav/frontend:latest` (+ `:sha`)
