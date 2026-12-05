# PHASE 0

**Status: documents complete. Toolchain gap open.**

## Checklist

- [x] Charter
- [x] Envelope
- [x] Threat model
- [x] Repository, ledger, approval log
- [x] `.env.example`, `.gitignore`
- [x] Toolchain check
- [x] Local git, no remote
- [x] Solana CLI and Anchor CLI present in WSL2
- [x] Phase 0 proof gate: owner approved the charter and the envelope with "go"

## Toolchain check, 2026-12-05

Windows:

- Node 24.18.0
- npm 11.16.0
- Rust 1.99.1
- Cargo 1.99.1
- Git 2.55.0

WSL2 Ubuntu:

- Solana CLI 4.3.2
- Anchor CLI 1.2.2
- Rust 1.99.1
- Cargo 1.99.1
- Node and npm through the Windows path

## The gap, resolved

The Windows-side check reported Solana and Anchor missing. The WSL2 check found both already installed. The program builds in WSL2 under `/mnt/c/Users/USER/vault-agent`. The UI can run on Windows. A fresh vault keypair will be generated for the program; the existing `krypt-solana` key is not reused.

## Proof gate

Phase 0 is complete. The owner approved the default envelope with "go" on 2026-12-05.