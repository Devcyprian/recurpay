# Contributing

Thank you for helping. Look for [issues labelled `starter`](https://github.com/recur-pay-stellar/recurpay/issues?q=is%3Aissue+is%3Aopen+label%3Astarter), each with files to look at and how to test it. Comment on an issue before starting something large, so two people do not do the same work.

## Set up

Follow the quick start in the [README](README.md). You need Node 22.12+, pnpm and Docker. For the contract you also need Rust (the version is pinned in `rust-toolchain.toml`) and Stellar CLI 30.1.0.

## Before you open a pull request

```bash
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
```

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
pnpm test:e2e
```

The last one builds everything, starts a private network and takes several minutes. After the first run, `REUSE_LOCALNET=1 pnpm test:e2e` skips the network, deployment and build. Run it in full after changing the contract or the web app.

## What we look for

- **Money rules come first.** `docs/ARCHITECTURE.md` lists what must always hold. A change to the contract needs a test for success and one for each refusal.
- **Amounts are `bigint`** in the token's smallest unit. Never floating point.
- **No half-finished features.** No buttons that do nothing and no invented data. Split the work, or leave the unfinished part out.
- **Say it plainly.** Interface text names what happens, in words a subscriber would use.
- **Every screen** works at 360 px wide and by keyboard, and has loading, empty and error states.
- **Record choices** the code cannot explain in `docs/DECISIONS.md`.
- Never commit a secret key, even for testnet.

By contributing you agree that your work is released under the MIT licence.
