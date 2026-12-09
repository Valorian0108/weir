#!/usr/bin/env bash
set -u
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
cd /mnt/c/Users/USER/vault-agent
KEY=$(grep '^HELIUS_API_KEY=' .env | cut -d= -f2 | tr -d '\r')
URL="https://mainnet.helius-rpc.com/?api-key=$KEY"
mkdir -p programs/weir/tests/fixtures/programs

dump() {
  local id="$1" name="$2"
  echo "dumping $id"
  solana program dump -u "$URL" "$id" "programs/weir/tests/fixtures/programs/$name.so" || echo "FAILED $id"
}

dump JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 jupiter
dump 675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8 raydium_amm
dump whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc whirlpool
dump HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq pancake
dump BiSoNHVpsVZW2F7rx2eQ59yQwKxzU5NvBcmKshCSUypi bisonfi
dump MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr memo
node /mnt/c/Users/USER/vault-agent/scripts/trim-program-dumps.mjs
ls -l programs/weir/tests/fixtures/programs/