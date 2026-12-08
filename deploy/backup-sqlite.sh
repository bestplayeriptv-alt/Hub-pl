#!/usr/bin/env bash
set -euo pipefail

# Carrega variáveis do .env se existir
ENV_FILE="${ENV_FILE:-/opt/hub-de-plataformas/.env}"
if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

DATA_DIR="${DATA_DIR:-/opt/hub-de-plataformas/data}"
DB_PATH="${SQLITE_PATH:-$DATA_DIR/hub.sqlite}"
UPLOAD_DIR="${UPLOAD_DIR:-$DATA_DIR/uploads}"
BACKUP_DIR="${BACKUP_DIR:-/opt/hub-de-plataformas/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

mkdir -p "$BACKUP_DIR"

if [ ! -f "$DB_PATH" ]; then
  echo "[backup] Arquivo SQLite não encontrado em: $DB_PATH" >&2
  exit 1
fi

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
DB_TARGET="$BACKUP_DIR/hub-${TIMESTAMP}.sqlite"
UPLOADS_TARGET="$BACKUP_DIR/uploads-${TIMESTAMP}.tar.gz"

# Backup online consistente do SQLite (compatível com modo WAL)
if command -v sqlite3 >/dev/null 2>&1; then
  sqlite3 "$DB_PATH" ".backup '$DB_TARGET'"
else
  node -e "const { DatabaseSync } = require('node:sqlite'); const src = new DatabaseSync(process.argv[1]); src.exec(\"VACUUM INTO '\" + process.argv[2].replace(/'/g, \"''\") + \"'\"); src.close();" "$DB_PATH" "$DB_TARGET"
fi

gzip -f "$DB_TARGET"
gzip -t "${DB_TARGET}.gz"

# Backup dos ícones enviados em uploads/
if [ -d "$UPLOAD_DIR" ]; then
  tar -czf "$UPLOADS_TARGET" -C "$(dirname "$UPLOAD_DIR")" "$(basename "$UPLOAD_DIR")"
  tar -tzf "$UPLOADS_TARGET" >/dev/null
fi

# Retenção automática
find "$BACKUP_DIR" -type f \( -name 'hub-*.sqlite.gz' -o -name 'uploads-*.tar.gz' \) -mtime +"$RETENTION_DAYS" -delete

echo "[backup] Concluído com sucesso: ${DB_TARGET}.gz"
if [ -f "$UPLOADS_TARGET" ]; then
  echo "[backup] Uploads salvos: $UPLOADS_TARGET"
fi
