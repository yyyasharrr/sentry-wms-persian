#!/usr/bin/env bash
# ============================================================
# SENTRY WMS - Local development runner (no Docker required)
# ============================================================
# Starts the whole stack straight from the checkout:
#
#   - PostgreSQL 16   (bundled binary via `pgserver`, or any
#                      initdb/pg_ctl on PATH, or $SENTRY_DEV_PG_BIN)
#   - Flask API       (gunicorn on 127.0.0.1:5000)
#   - Admin SPA       (Vite dev server on 0.0.0.0:3000)
#
# Authentication is DISABLED by default in this runner
# (SENTRY_DISABLE_AUTH=true) so you land on the dashboard directly.
# That switch is refused by the API when FLASK_ENV=production and
# is intended for local development only. To exercise the real
# login flow instead:
#
#   SENTRY_DISABLE_AUTH=false scripts/local-dev.sh up
#
# The seeded admin login is admin / admin.
#
# Usage:
#   scripts/local-dev.sh up        start db + api + admin (foreground)
#   scripts/local-dev.sh db        start + seed the database only
#   scripts/local-dev.sh api       run the API only (DB must be up)
#   scripts/local-dev.sh admin     run the Vite dev server only
#   scripts/local-dev.sh down      stop the database daemon + children
#   scripts/local-dev.sh status    show what is running
#   scripts/local-dev.sh seed      wipe + reload schema + demo seed
#
# Environment overrides:
#   SENTRY_DEV_STATE_DIR   where pgdata + generated dev secrets live
#                          (default: /tmp/sentry-dev)
#   SENTRY_DEV_PGPORT      Postgres port (default: 5432)
#   SENTRY_DEV_API_PORT    API port (default: 5000)
#   SENTRY_DEV_ADMIN_PORT  Vite port (default: 3000)
#   SENTRY_DEV_PG_BIN      directory containing initdb/pg_ctl/psql
#   SENTRY_DISABLE_AUTH    "true" (default here) disables login
# ============================================================

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="${SENTRY_DEV_STATE_DIR:-/tmp/sentry-dev}"
PGDATA="$STATE_DIR/pgdata"
ENV_FILE="$STATE_DIR/dev.env"
PID_DIR="$STATE_DIR/pids"
LOG_DIR="$STATE_DIR/logs"

PGPORT="${SENTRY_DEV_PGPORT:-5432}"
PGHOST="127.0.0.1"
DB_USER="sentry"
DB_NAME="sentry"
DB_TEST="sentry_test"

API_PORT="${SENTRY_DEV_API_PORT:-5000}"
API_BIND="${SENTRY_DEV_API_BIND:-127.0.0.1}"
ADMIN_PORT="${SENTRY_DEV_ADMIN_PORT:-3000}"
ADMIN_HOST="${SENTRY_DEV_HOST:-0.0.0.0}"

# ------------------------------------------------------------
# Interpreter / binary discovery
# ------------------------------------------------------------

if [ -x "$REPO_ROOT/.venv/bin/python" ]; then
  PYTHON="$REPO_ROOT/.venv/bin/python"
else
  PYTHON="${PYTHON:-python3}"
fi

if [ -n "${SENTRY_DEV_PG_BIN:-}" ]; then
  PG_BIN="$SENTRY_DEV_PG_BIN"
elif command -v pg_ctl >/dev/null 2>&1 && command -v initdb >/dev/null 2>&1; then
  PG_BIN="$(dirname "$(command -v pg_ctl)")"
else
  PG_BIN="$("$PYTHON" - <<'PY' 2>/dev/null || true
try:
    import pathlib, pgserver
    p = pathlib.Path(pgserver.__file__).parent / "pginstall" / "bin"
    print(p if p.is_dir() else "")
except Exception:
    print("")
PY
)"
fi

require_pg_bin() {
  if [ -z "$PG_BIN" ] || [ ! -x "$PG_BIN/pg_ctl" ] || [ ! -x "$PG_BIN/initdb" ]; then
    cat >&2 <<EOF
ERROR: PostgreSQL binaries not found.

Install one of:
  - Docker:          docker compose up -d      (recommended for the full stack)
  - Python pgserver: $PYTHON -m pip install pgserver   (bundles PostgreSQL 16)
  - System packages: apt-get install postgresql-16 postgresql-client-16
                     (or set SENTRY_DEV_PG_BIN=/usr/lib/postgresql/16/bin)
EOF
    exit 1
  fi
}

# Secrets: generated once per state dir so restarts keep sessions valid.
ensure_dev_env() {
  mkdir -p "$STATE_DIR" "$PID_DIR" "$LOG_DIR"
  if [ ! -f "$ENV_FILE" ]; then
    echo "Generating dev secrets in $ENV_FILE"
    {
      echo "JWT_SECRET=$(openssl rand -hex 32 2>/dev/null || "$PYTHON" -c 'import secrets;print(secrets.token_hex(32))')"
      echo "SENTRY_TOKEN_PEPPER=$("$PYTHON" -c 'import secrets;print(secrets.token_hex(32))')"
      echo "SENTRY_PUBSUB_HMAC_KEY=$("$PYTHON" -c 'import secrets;print(secrets.token_hex(32))')"
      echo "SENTRY_ENCRYPTION_KEY=$("$PYTHON" -c 'from cryptography.fernet import Fernet;print(Fernet.generate_key().decode())')"
    } > "$ENV_FILE"
    chmod 600 "$ENV_FILE"
  fi
  # Export every variable from the generated secrets file so children
  # (gunicorn, the Flask app) see them.
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
}

# ------------------------------------------------------------
# PostgreSQL
# ------------------------------------------------------------

pg_is_up() {
  "$PG_BIN/pg_isready" -h "$PGHOST" -p "$PGPORT" -U "$DB_USER" >/dev/null 2>&1
}

db_start() {
  require_pg_bin
  ensure_dev_env
  if pg_is_up; then
    echo "PostgreSQL already running on $PGHOST:$PGPORT"
    return 0
  fi
  if [ ! -f "$PGDATA/PG_VERSION" ]; then
    echo "Initializing Postgres data dir at $PGDATA"
    mkdir -p "$STATE_DIR"
    rm -rf "$PGDATA"
    "$PG_BIN/initdb" -D "$PGDATA" -U "$DB_USER" --auth=trust -E UTF8 >/dev/null
  fi
  echo "Starting PostgreSQL on $PGHOST:$PGPORT"
  "$PG_BIN/pg_ctl" -D "$PGDATA" -l "$LOG_DIR/postgres.log" \
    -o "-p $PGPORT -h $PGHOST -k /tmp" start >/dev/null
  for _ in $(seq 1 30); do
    pg_is_up && break
    sleep 0.5
  done
  pg_is_up || { echo "PostgreSQL failed to start; see $LOG_DIR/postgres.log" >&2; exit 1; }
}

psql_db() {
  local db="$1"; shift
  "$PG_BIN/psql" -h "$PGHOST" -p "$PGPORT" -U "$DB_USER" -d "$db" -v ON_ERROR_STOP=1 -q "$@"
}

db_exists() {
  [ "$("$PG_BIN/psql" -h "$PGHOST" -p "$PGPORT" -U "$DB_USER" -d postgres -Atc \
      "SELECT 1 FROM pg_database WHERE datname = '$1'")" = "1" ]
}

db_seed() {
  local admin_pw="${SENTRY_DEV_ADMIN_PASSWORD:-admin}"
  echo "Loading schema into $DB_NAME"
  psql_db "$DB_NAME" -f "$REPO_ROOT/db/schema.sql"
  echo "Loading demo seed into $DB_NAME"
  psql_db "$DB_NAME" -f "$REPO_ROOT/db/seed-apartment-lab.sql"
  local hash
  hash="$(ADMIN_PW="$admin_pw" "$PYTHON" -c \
    "import bcrypt, os; print(bcrypt.hashpw(os.environ['ADMIN_PW'].encode(), bcrypt.gensalt()).decode())")"
  psql_db "$DB_NAME" -c \
    "UPDATE users SET password_hash = '$hash', must_change_password = FALSE WHERE username = 'admin';"
  echo "Admin login: admin / $admin_pw"
}

# The bundled pgserver Postgres build ships without contrib (no pgcrypto),
# but db/schema.sql needs CREATE EXTENSION pgcrypto (digest() in the
# audit-log trigger). When the build has no pgcrypto and a compatible
# pgcrypto artifact exists under .local-dev/pg_ext, install it into the
# build's extension/lib dirs. System and Docker Postgres already ship it.
db_ensure_pgcrypto() {
  local has_pgcrypto
  has_pgcrypto="$("$PG_BIN/psql" -h "$PGHOST" -p "$PGPORT" -U "$DB_USER" -d postgres -Atc \
    "SELECT 1 FROM pg_available_extensions WHERE name = 'pgcrypto'" 2>/dev/null || true)"
  if [ "$has_pgcrypto" = "1" ]; then
    return 0
  fi
  local ext_src="$REPO_ROOT/.local-dev/pg_ext"
  local sharedir pkglibdir
  sharedir="$("$PG_BIN/pg_config" --sharedir 2>/dev/null || true)"
  pkglibdir="$("$PG_BIN/pg_config" --pkglibdir 2>/dev/null || true)"
  if [ -d "$ext_src" ] && [ -n "$sharedir" ] && [ -n "$pkglibdir" ]; then
    mkdir -p "$sharedir/extension" "$pkglibdir"
    cp -f "$ext_src"/pgcrypto* "$sharedir/extension/" 2>/dev/null || true
    cp -f "$ext_src"/pgcrypto.so "$pkglibdir/" 2>/dev/null || true
    echo "Installed pgcrypto into $pkglibdir from .local-dev/pg_ext"
    return 0
  fi
  cat >&2 <<EOF
ERROR: This PostgreSQL build has no pgcrypto extension and none was found in
$ext_src. Either:
  - use the Docker stack (postgres:16 image includes pgcrypto), or
  - use a system postgresql-16 package (includes contrib/pgcrypto), or
  - build pgcrypto for this build and drop pgcrypto.so + pgcrypto*.sql +
    pgcrypto.control into $ext_src
EOF
  exit 1
}

db_ensure() {
  db_start
  db_ensure_pgcrypto
  if ! db_exists "$DB_NAME"; then
    "$PG_BIN/createdb" -h "$PGHOST" -p "$PGPORT" -U "$DB_USER" "$DB_NAME"
  fi
  local has_users
  has_users="$("$PG_BIN/psql" -h "$PGHOST" -p "$PGPORT" -U "$DB_USER" -d "$DB_NAME" -Atc \
    "SELECT to_regclass('public.users') IS NOT NULL")"
  if [ "$has_users" != "t" ]; then
    db_seed
  else
    echo "Database $DB_NAME already initialized"
  fi
  if ! db_exists "$DB_TEST"; then
    "$PG_BIN/createdb" -h "$PGHOST" -p "$PGPORT" -U "$DB_USER" "$DB_TEST"
    psql_db "$DB_TEST" -f "$REPO_ROOT/db/schema.sql"
  fi
}

db_stop() {
  require_pg_bin
  if [ -f "$PGDATA/PG_VERSION" ]; then
    "$PG_BIN/pg_ctl" -D "$PGDATA" stop -m fast >/dev/null 2>&1 || true
    echo "PostgreSQL stopped"
  fi
}

# ------------------------------------------------------------
# API + Admin
# ------------------------------------------------------------

api_env() {
  ensure_dev_env
  export DATABASE_URL="postgresql://$DB_USER:$DB_USER@$PGHOST:$PGPORT/$DB_NAME"
  export TEST_DATABASE_URL="postgresql://$DB_USER:$DB_USER@$PGHOST:$PGPORT/$DB_TEST"
  export FLASK_ENV="development"
  export FLASK_PORT="$API_PORT"
  # TRUST_PROXY stays false: the API sits behind the Vite proxy on loopback.
  export API_BIND_HOST="$API_BIND"
  export CORS_ORIGINS="http://localhost:3000,http://localhost:5000,http://127.0.0.1:3000"
  # No Redis in the local runner: the dispatcher kill switch skips its
  # required-env boot guard; token cache falls back to its 60s TTL path
  # and the rate limiter to in-memory storage.
  export DISPATCHER_ENABLED="false"
  export SENTRY_INBOUND_MAPPINGS_DIR="$REPO_ROOT/db/mappings"
  # Default-ON dev auth bypass. Never allowed when FLASK_ENV=production.
  export SENTRY_DISABLE_AUTH="${SENTRY_DISABLE_AUTH:-true}"
  export PYTHONPATH="$REPO_ROOT/api"
}

run_api() {
  api_env
  cd "$REPO_ROOT/api"
  local gunicorn="$REPO_ROOT/.venv/bin/gunicorn"
  if [ -x "$gunicorn" ]; then
    exec "$gunicorn" -w 1 --threads 8 --timeout 180 \
      -b "$API_BIND:$API_PORT" "app:create_app()"
  fi
  exec "$PYTHON" -m gunicorn -w 1 --threads 8 --timeout 180 \
    -b "$API_BIND:$API_PORT" "app:create_app()"
}

run_admin() {
  cd "$REPO_ROOT/admin"
  export SENTRY_DEV_API_PROXY="${SENTRY_DEV_API_PROXY:-http://127.0.0.1:$API_PORT}"
  export SENTRY_DEV_HOST="$ADMIN_HOST"
  # Dev-only: accept the sandbox/preview Host header. Localhost is always allowed.
  export SENTRY_DEV_ALLOWED_HOSTS="${SENTRY_DEV_ALLOWED_HOSTS:-true}"
  exec npm run dev -- --port "$ADMIN_PORT" --strictPort
}

cmd_up() {
  db_ensure
  rm -f "$PID_DIR/api.pid" "$PID_DIR/admin.pid"
  api_env
  ( run_api ) > "$LOG_DIR/api.log" 2>&1 &
  local api_pid=$!
  echo "$api_pid" > "$PID_DIR/api.pid"
  ( run_admin ) > "$LOG_DIR/admin.log" 2>&1 &
  local admin_pid=$!
  echo "$admin_pid" > "$PID_DIR/admin.pid"

  echo
  echo "=============================================="
  echo "  Sentry WMS local dev stack"
  echo "=============================================="
  echo "  Admin SPA : http://localhost:$ADMIN_PORT"
  echo "  API       : http://localhost:$API_PORT/api/health"
  echo "  Auth      : $([ "$SENTRY_DISABLE_AUTH" = "true" ] && echo 'DISABLED (SENTRY_DISABLE_AUTH=true) - you land straight in' || echo 'enabled - admin / admin')"
  echo "  Logs      : $LOG_DIR/{api,admin,postgres}.log"
  echo "  Stop      : Ctrl+C or scripts/local-dev.sh down"
  echo "=============================================="

  cleanup() {
    kill "$api_pid" "$admin_pid" 2>/dev/null || true
    wait "$api_pid" "$admin_pid" 2>/dev/null || true
  }
  trap cleanup INT TERM EXIT
  # Exit when either child dies so a crash is visible to the caller.
  wait -n "$api_pid" "$admin_pid" 2>/dev/null || true
  echo "A child process exited; see $LOG_DIR/" >&2
  local rc=1
  wait "$api_pid" 2>/dev/null; rc=$? || true
  exit $rc
}

cmd_down() {
  for p in api admin; do
    if [ -f "$PID_DIR/$p.pid" ]; then
      kill "$(cat "$PID_DIR/$p.pid")" 2>/dev/null || true
      rm -f "$PID_DIR/$p.pid"
    fi
  done
  db_stop
}

cmd_status() {
  require_pg_bin
  pg_is_up && echo "postgres: UP ($PGHOST:$PGPORT)" || echo "postgres: down"
  for p in api admin; do
    if [ -f "$PID_DIR/$p.pid" ] && kill -0 "$(cat "$PID_DIR/$p.pid")" 2>/dev/null; then
      echo "$p: UP (pid $(cat "$PID_DIR/$p.pid"))"
    else
      echo "$p: down"
    fi
  done
}

case "${1:-up}" in
  up)      cmd_up ;;
  db)      db_ensure ;;
  api)     run_api ;;
  admin)   run_admin ;;
  down)    cmd_down ;;
  status)  cmd_status ;;
  seed)
    db_start
    db_ensure_pgcrypto
    db_exists "$DB_NAME" || "$PG_BIN/createdb" -h "$PGHOST" -p "$PGPORT" -U "$DB_USER" "$DB_NAME"
    db_seed
    ;;
  *)
    sed -n '2,40p' "$0"
    exit 1
    ;;
esac
