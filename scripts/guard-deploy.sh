#!/usr/bin/env bash
set -euo pipefail

cd /mnt/c/Users/USER/vault-agent
export PATH="/home/user_realz/.local/share/solana/install/active_release/bin:/home/user_realz/bin:/home/user_realz/.cargo/bin:$PATH"

RPC="$(grep '^VAULT_RPC_URL=' .env | cut -d= -f2- | tr -d '\r')"
if [ -z "$RPC" ]; then
  echo "VAULT_RPC_URL is missing from .env" >&2
  exit 1
fi

echo "authority: $(solana address -k .keys/owner.json)"
solana balance -k .keys/owner.json --url "$RPC"
solana program show 5cEnqoHFQU4FDKP5hUnqhAJDXFZ5SxW9qBYfFKBjRSqG --url "$RPC" | head -12

if [ "${1:-}" = "deploy" ]; then
  anchor deploy -p guard --provider.cluster "$RPC" --provider.wallet .keys/owner.json
fi