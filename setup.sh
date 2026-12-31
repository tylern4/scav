#!/usr/bin/env bash
# Interactive first-time setup: writes .env from the defaults in
# .env.example, generating random secrets for passwords/keys and asking
# about the values only you can choose (names, ports, invite code, storage).
#
#   ./setup.sh          interactive
#   ./setup.sh --yes    non-interactive: all defaults + generated secrets
set -eu

cd "$(dirname "$0")"
ASSUME_YES=0
[ "${1:-}" = "--yes" ] && ASSUME_YES=1

ENV_FILE=".env"
OVERRIDE_FILE="docker-compose.override.yml"

random_hex() { # bytes -> hex string x2 length
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$1"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c "import secrets,sys; print(secrets.token_hex(int(sys.argv[1])))" "$1"
  else
    od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'
  fi
}

ask() { # ask "Prompt" "default" -> answer on stdout (default if blank / --yes)
  local prompt="$1" default="${2:-}" reply=""
  if [ "$ASSUME_YES" -eq 1 ]; then
    printf '%s' "${default}"
    return
  fi
  if [ -n "$default" ]; then
    printf '%s [%s]: ' "$prompt" "$default" >&2
  else
    printf '%s: ' "$prompt" >&2
  fi
  read -r reply < /dev/tty || reply=""
  printf '%s' "${reply:-$default}"
}

ask_secret() { # ask_secret "Prompt" -> hidden input on stdout
  local prompt="$1" reply=""
  if [ "$ASSUME_YES" -eq 1 ]; then
    printf '%s' ""
    return
  fi
  printf '%s: ' "$prompt" >&2
  read -rs reply < /dev/tty || reply=""
  printf '\n' >&2
  printf '%s' "$reply"
}

say() { printf '\n%s\n' "$*"; }

echo "=== Scav first-time setup ==="
echo "Values are written to $ENV_FILE (gitignored). Press Enter to accept defaults."
echo "Blank password/code answers generate a strong random value."

if [ -f "$ENV_FILE" ] && [ "$ASSUME_YES" -eq 0 ]; then
  if [ "$(ask "$ENV_FILE already exists. Overwrite it?" "n")" != "y" ]; then
    echo "Aborted: keeping existing $ENV_FILE"
    exit 0
  fi
fi

# --- Postgres -----------------------------------------------------------------
POSTGRES_USER=$(ask "Postgres user" "scav")
POSTGRES_DB=$(ask "Postgres database name" "scav")
POSTGRES_PASSWORD=$(ask_secret "Postgres password (blank = generate random)")
[ -n "$POSTGRES_PASSWORD" ] || POSTGRES_PASSWORD=$(random_hex 24)

# --- Auth -----------------------------------------------------------------------
JWT_SECRET=$(random_hex 32)

INVITE_CODE=$(ask "Game-master setup code INVITE_CODE (blank = generate random)" "")
INVITE_GENERATED=0
if [ -z "$INVITE_CODE" ]; then
  INVITE_CODE=$(random_hex 12)
  INVITE_GENERATED=1
fi

# --- Storage: bundled RustFS or external S3 -------------------------------------
STORAGE=$(ask "Photo storage: 1 = bundled RustFS (local), 2 = external S3" "1")
RUSTFS_ACCESS_KEY=""; RUSTFS_SECRET_KEY=""
S3_BUCKET=""; S3_ENDPOINT_URL=""; S3_REGION="us-east-1"
S3_ACCESS_KEY_ID=""; S3_SECRET_ACCESS_KEY=""; S3_PUBLIC_URL=""
RUSTFS_PORT="9000"; RUSTFS_CONSOLE_PORT="9001"

if [ "$STORAGE" = "2" ]; then
  say "--- External S3 ---"
  S3_BUCKET=$(ask "S3 bucket name" "scav-photos")
  S3_ENDPOINT_URL=$(ask "S3 endpoint URL (blank = AWS default)" "")
  S3_REGION=$(ask "S3 region" "us-east-1")
  S3_ACCESS_KEY_ID=$(ask "S3 access key ID" "")
  S3_SECRET_ACCESS_KEY=$(ask_secret "S3 secret access key")
  S3_PUBLIC_URL=$(ask "S3 public base URL (blank = none, photos stream via backend)" "")
  # Dummy local creds keep the (disabled) rustfs service definition valid.
  RUSTFS_ACCESS_KEY="rustfsadmin"
  RUSTFS_SECRET_KEY=$(random_hex 24)
else
  RUSTFS_ACCESS_KEY=$(ask "RustFS access key" "rustfsadmin")
  RUSTFS_SECRET_KEY=$(ask_secret "RustFS secret key (blank = generate random)")
  [ -n "$RUSTFS_SECRET_KEY" ] || RUSTFS_SECRET_KEY=$(random_hex 24)
  S3_BUCKET="scav-photos"
  S3_ENDPOINT_URL="http://rustfs:9000"
  S3_ACCESS_KEY_ID="$RUSTFS_ACCESS_KEY"
  S3_SECRET_ACCESS_KEY="$RUSTFS_SECRET_KEY"
  RUSTFS_PORT=$(ask "RustFS S3 API port (host)" "9000")
  RUSTFS_CONSOLE_PORT=$(ask "RustFS console port (host)" "9001")
fi

# --- Map provider -------------------------------------------------------------------
MAP_PROVIDER=$(ask "Map provider: 1 = OpenStreetMap (free), 2 = MapQuest, 3 = Google Maps, 4 = Apple Maps" "1")
MAPQUEST_API_KEY=""; GOOGLE_MAPS_API_KEY=""
APPLE_MAPKIT_KEY_ID=""; APPLE_MAPKIT_TEAM_ID=""; APPLE_MAPKIT_PRIVATE_KEY=""
case "$MAP_PROVIDER" in
  2|mapquest)
    MAP_PROVIDER="mapquest"
    MAPQUEST_API_KEY=$(ask "MapQuest API key" "")
    ;;
  3|google)
    MAP_PROVIDER="google"
    GOOGLE_MAPS_API_KEY=$(ask "Google Maps API key (browser-restricted; needs billing enabled)" "")
    ;;
  4|apple)
    MAP_PROVIDER="apple"
    APPLE_MAPKIT_KEY_ID=$(ask "Apple MapKit key ID" "")
    APPLE_MAPKIT_TEAM_ID=$(ask "Apple team ID" "")
    APPLE_MAPKIT_PRIVATE_KEY=$(ask_secret "Apple .p8 private key, base64 one line: base64 -w0 AuthKey_XXXX.p8 (blank = skip)")
    ;;
  *)
    MAP_PROVIDER="osm"
    ;;
esac

# --- Ports ------------------------------------------------------------------------
FRONTEND_PORT=$(ask "Frontend port (host)" "8080")
BACKEND_PORT=$(ask "Backend port (host)" "8000")

# --- Write .env -------------------------------------------------------------------
cat > "$ENV_FILE" <<EOF
# Generated by setup.sh — contains secrets, gitignored. Do not commit.
POSTGRES_USER=$POSTGRES_USER
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
POSTGRES_DB=$POSTGRES_DB
JWT_SECRET=$JWT_SECRET
INVITE_CODE=$INVITE_CODE
MAP_PROVIDER=$MAP_PROVIDER
MAPQUEST_API_KEY=$MAPQUEST_API_KEY
GOOGLE_MAPS_API_KEY=$GOOGLE_MAPS_API_KEY
APPLE_MAPKIT_KEY_ID=$APPLE_MAPKIT_KEY_ID
APPLE_MAPKIT_TEAM_ID=$APPLE_MAPKIT_TEAM_ID
APPLE_MAPKIT_PRIVATE_KEY=$APPLE_MAPKIT_PRIVATE_KEY
RUSTFS_ACCESS_KEY=$RUSTFS_ACCESS_KEY
RUSTFS_SECRET_KEY=$RUSTFS_SECRET_KEY
S3_BUCKET=$S3_BUCKET
S3_ENDPOINT_URL=$S3_ENDPOINT_URL
S3_REGION=$S3_REGION
S3_ACCESS_KEY_ID=$S3_ACCESS_KEY_ID
S3_SECRET_ACCESS_KEY=$S3_SECRET_ACCESS_KEY
S3_PUBLIC_URL=$S3_PUBLIC_URL
FRONTEND_PORT=$FRONTEND_PORT
BACKEND_PORT=$BACKEND_PORT
RUSTFS_PORT=$RUSTFS_PORT
RUSTFS_CONSOLE_PORT=$RUSTFS_CONSOLE_PORT
EOF
chmod 600 "$ENV_FILE" 2>/dev/null || true
say "Wrote $ENV_FILE (mode 600)."

# --- External S3: stop compose from starting the bundled RustFS -------------------
if [ "$STORAGE" = "2" ]; then
  if [ ! -f "$OVERRIDE_FILE" ] || [ "$ASSUME_YES" -eq 1 ] || [ "$(ask "Write $OVERRIDE_FILE to disable bundled RustFS?" "y")" = "y" ]; then
    cat > "$OVERRIDE_FILE" <<'EOF'
# Generated by setup.sh: photo storage is external S3, so the bundled
# RustFS service is disabled and the backend no longer depends on it.
services:
  rustfs:
    profiles: ["disabled"]
  backend:
    depends_on: !reset
      db:
        condition: service_healthy
EOF
    say "Wrote $OVERRIDE_FILE (bundled RustFS disabled)."
  fi
fi

# --- Summary ------------------------------------------------------------------------
say "=== Setup summary ==="
echo "  Postgres:      user=$POSTGRES_USER db=$POSTGRES_DB password=<generated/stored in .env>"
echo "  Frontend:      http://localhost:$FRONTEND_PORT"
echo "  Backend API:   http://localhost:$BACKEND_PORT/api/health"
if [ "$STORAGE" = "2" ]; then
  echo "  Photo storage: external S3 bucket=$S3_BUCKET region=$S3_REGION endpoint=${S3_ENDPOINT_URL:-<AWS default>}"
else
  echo "  Photo storage: bundled RustFS on port $RUSTFS_PORT (console http://localhost:$RUSTFS_CONSOLE_PORT)"
fi
if [ "$INVITE_GENERATED" -eq 1 ]; then
  echo "  INVITE_CODE:   $INVITE_CODE  <- save this; the first GM account uses it (or just register first)"
else
  echo "  INVITE_CODE:   (the value you entered)"
fi

if [ "$ASSUME_YES" -eq 0 ] && [ "$(ask "Start the stack now with docker compose?" "n")" = "y" ]; then
  docker compose up -d --build
  echo "Started. Frontend: http://localhost:$FRONTEND_PORT"
else
  echo "Start it with:  docker compose up --build"
fi
