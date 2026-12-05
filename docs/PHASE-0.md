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
- [ ] Solana CLI and Anchor CLI install
- [ ] Phase 0 proof gate: owner signs the charter and the envelope

## Toolchain check, 2026-12-05

- Node 24.18.0
- npm 11.16.0
- Rust 1.99.1
- Cargo 1.99.1
- Git 2.55.0
- Solana CLI: missing
- Anchor CLI: missing

## The gap

The vault needs the Solana CLI and the Anchor CLI to build and deploy the program. On Windows, the official Solana tooling is Linux-first. The options:

1. WSL2 with Ubuntu, then install Solana CLI and Anchor inside WSL.
2. A Docker devcontainer with the Solana and Anchor toolchains.
3. A native Windows install, if the current installers support it.

Recommended: WSL2 or Docker. The decision is open.

## Proof gate

The owner has approved the default envelope with "go" on 2026-12-05. The only open item is the toolchain. No vault code starts until the toolchain is ready.