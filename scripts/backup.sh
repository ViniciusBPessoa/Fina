#!/usr/bin/env bash
#
# UC-134 — backup. Dump do Postgres + tar dos uploads.
#
# Roda `pg_dump` DENTRO do contêiner do banco, e não na máquina: assim não é
# preciso ter o cliente do Postgres instalado, e a versão do dump é sempre a
# mesma do servidor — versões diferentes é a causa clássica de um restore que
# recusa o próprio backup.
#
# O NATS não entra no backup de propósito: ele é transporte, não fonte da
# verdade. O que ficou pendente está no `Outbox`, e o relay republica depois
# do restore (§9.3).

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="${ROOT}/data/backups/${STAMP}"
DB_CONTAINER="${FINA_DB_CONTAINER:-fina-db}"
DB_USER="${FINA_DB_USER:-fina}"
DB_NAME="${FINA_DB_NAME:-fina}"

mkdir -p "${DEST}"

echo "==> Banco (${DB_NAME}) a partir do contêiner ${DB_CONTAINER}"
# `--format=custom`: o restore consegue paralelizar e ignorar objetos que já
# existem, o que um dump em texto puro não permite.
docker exec "${DB_CONTAINER}" pg_dump \
  --username "${DB_USER}" \
  --dbname "${DB_NAME}" \
  --format=custom \
  --no-owner \
  --no-privileges \
  > "${DEST}/banco.dump"

echo "==> Uploads"
if [ -d "${ROOT}/data/uploads" ]; then
  tar -czf "${DEST}/uploads.tar.gz" -C "${ROOT}/data" uploads
else
  echo "    (nenhum arquivo enviado ainda)"
  tar -czf "${DEST}/uploads.tar.gz" -T /dev/null
fi

# O manifesto existe para o restore conferir que está restaurando o que
# pensa que está, e para quem olhar a pasta daqui a um ano saber o que é.
cat > "${DEST}/manifesto.txt" <<MANIFEST
fina-backup
data: ${STAMP}
banco: ${DB_NAME}
tamanho-dump: $(wc -c < "${DEST}/banco.dump") bytes
tamanho-uploads: $(wc -c < "${DEST}/uploads.tar.gz") bytes
MANIFEST

echo
echo "Backup em ${DEST}"
ls -la "${DEST}"
