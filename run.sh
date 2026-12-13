#!/usr/bin/env bash
set -e

MODE="${1:-dev}"

if [ ! -f ".env" ]; then
  echo "[INFO] .env tidak ditemukan, menyalin dari .env.example..."
  cp .env.example .env
fi

case "$MODE" in
  dev)
    echo "[DEV] Menyalakan PostgreSQL, MinIO, & Mailpit via Docker Compose..."
    docker compose up -d postgres minio mailpit

    echo "[DEV] Menjalankan Backend FastAPI (hot-reload)..."
    cd backend
    if [ -d ".venv" ]; then
      source .venv/bin/activate
    fi
    uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
    ;;
  prod)
    echo "[PROD] Menjalankan seluruh stack (postgres, minio, backend, frontend)..."
    docker compose up -d --build
    echo "[PROD] Berjalan! Backend: http://localhost:8000/docs | Frontend: http://localhost:3000"
    ;;
  down)
    echo "[DOWN] Menghentikan seluruh container..."
    docker compose down
    ;;
  *)
    echo "Penggunaan: ./run.sh [dev|prod|down]"
    exit 1
    ;;
esac
