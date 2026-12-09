#!/usr/bin/env bash
set -euo pipefail

cd /mnt/c/Users/USER/vault-agent
export PATH="/home/user_realz/.local/share/solana/install/active_release/bin:/home/user_realz/bin:/home/user_realz/.cargo/bin:$PATH"

RPC="$(grep '^VAULT_RPC_URL=' .env | cut -d= -f2- | tr -d '\r')"
if [ -z "$RPC" ]; then
  echo "VAULT_RPC_URL is missing from .env" >&2
  exit 1
fi

PROGRAM="FptVPSoCZAes8hqZxa7bjByth7NvPoXkQzeCSqViYR5H"

if [ ! -f target/deploy/weir-keypair.json ]; then
  cp .keys/weir-keypair.json target/deploy/weir-keypair.json
fi

echo "authority: $(solana address -k .keys/owner.json)"
solana balance -k .keys/owner.json --url "$RPC"
echo "program:"
solana program show "$PROGRAM" --url "$RPC" 2>&1 | head -12 || true

if [ "${1:-}" = "deploy" ]; then
  anchor deploy -p weir --provider.cluster "$RPC" --provider.wallet .keys/owner.json
  solana program show "$PROGRAM" --url "$RPC" | head -12
fi