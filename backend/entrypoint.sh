#!/bin/sh
set -e

echo "Waiting for PostgreSQL..."
python - <<'EOF'
import time
import psycopg2
from app.config import get_settings

settings = get_settings()
# psycopg2 не понимает SQLAlchemy-префикс диалекта (+psycopg2)
dsn = settings.DATABASE_SYNC_URL.replace('postgresql+psycopg2://', 'postgresql://')
for attempt in range(30):
    try:
        conn = psycopg2.connect(dsn)
        conn.close()
        print("PostgreSQL is ready!")
        break
    except Exception as exc:
        print(f"Waiting for DB ({attempt + 1}/30): {exc}")
        time.sleep(2)
else:
    raise SystemExit("PostgreSQL did not become ready in time")
EOF

echo "Running Alembic migrations..."
alembic upgrade head

echo "Seeding initial roles, accounts, and demo project..."
python -m app.seed

echo "Starting FastAPI server..."
exec uvicorn app.main:app --host 0.0.0.0 --port 8000
