#!/usr/bin/env bash
#
# UC-135 — restore. `pnpm restore data/backups/<timestamp>`
#
# Destrutivo por natureza: ele derruba o conteúdo atual do banco e põe o do
# backup no lugar. Por isso pede confirmação explícita — e por isso a
# confirmação não pode ser pulada com uma variável de ambiente esquecida num
# script de CI.
#
# O NATS não é restaurado: é transporte. O que ficou pendente está no `Outbox`
# restaurado junto com o banco, e o relay de fallback republica em até 30 s.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE="${1:-}"
DB_CONTAINER="${FINA_DB_CONTAINER:-fina-db}"
DB_USER="${FINA_DB_USER:-fina}"
DB_NAME="${FINA_DB_NAME:-fina}"

if [ -z "${SOURCE}" ]; then
  echo "uso: pnpm restore <pasta-do-backup>"
  echo
  echo "backups disponíveis:"
  ls -1 "${ROOT}/data/backups" 2>/dev/null || echo "  (nenhum)"
  exit 1
fi

[ -d "${SOURCE}" ] || SOURCE="${ROOT}/${SOURCE}"
if [ ! -f "${SOURCE}/banco.dump" ]; then
  echo "erro: ${SOURCE}/banco.dump não existe"
  exit 1
fi

echo "Isto APAGA o conteúdo atual do banco ${DB_NAME} e restaura:"
cat "${SOURCE}/manifesto.txt" 2>/dev/null || true
echo
read -r -p "Digite 'restaurar' para confirmar: " CONFIRM
[ "${CONFIRM}" = "restaurar" ] || { echo "cancelado"; exit 1; }

echo "==> Banco"
# `--clean --if-exists`: derruba os objetos antes de recriar, e não reclama
# do que não existe. Sem isso, restaurar por cima de um banco com o schema já
# aplicado falha em cada tabela.
docker exec -i "${DB_CONTAINER}" pg_restore \
  --username "${DB_USER}" \
  --dbname "${DB_NAME}" \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  < "${SOURCE}/banco.dump"

echo "==> Uploads"
if [ -s "${SOURCE}/uploads.tar.gz" ]; then
  mkdir -p "${ROOT}/data"
  tar -xzf "${SOURCE}/uploads.tar.gz" -C "${ROOT}/data"
fi

echo
echo "Restaurado. O NATS não foi tocado: o relay republica o que estiver"
echo "pendente no Outbox em até 30 segundos."
