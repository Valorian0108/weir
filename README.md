# Vault

**Status: Phase 0. No app code yet. Devnet only.**

A non-custodial protection mandate for Solana tokens. The user keeps the token, approves a limited delegate, and sets a trailing stop and a liquidity guard. When the rule fires, the program can only swap the approved amount to USDC and send it back to the user.

The first user is the owner. The proof story is a memecoin wallet that fell from over 1,000,000 naira to 150,000 naira.

## Documents

- `docs/CHARTER.md`: the user, the promise, the envelope, the refusal.
- `docs/ENVELOPE.md`: the supported token and the exact numbers.
- `docs/THREAT-MODEL.md`: the assets, actors, trust boundaries and attack vectors.
- `docs/PHASE-0.md`: the checklist, the toolchain check and the proof gate.
- `DECISIONS.md`: the ledger.
- `C:\Users\USER\call the world\VAULT-ARCHITECTURE-PLAN.md`: the full phased architecture.

## Status

- Phase 0: charter, envelope, threat model, repository, ledger, approval log.
- Toolchain: WSL2 Ubuntu with Solana CLI 4.3.2, Anchor CLI 1.2.2, Rust 1.99.1, Cargo 1.99.1. Windows has Node 24.18.0, npm 11.16.0, Git 2.55.0.
- The program builds in WSL2. The UI can run on Windows.
- No code. No keys. No transactions.