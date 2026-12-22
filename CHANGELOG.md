# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.0] - 2026-12-22

First working version, on Stellar testnet. Not audited.

### Added

- Contract: plans, one-signature subscriptions with their own budget, permissionless charging, grace time, top-ups, cancellation, plan switching and refunds.
- SDK: typed transactions and reads, event decoding, webhook checking.
- API: event indexer, keeper, wallet sign-in, merchant data, monthly recurring revenue, CSV export, and signed webhooks with retries and resend.
- Web app: checkout, subscriber portal, merchant dashboard and quick start.
- Embeddable subscribe button.
- Local Stellar network with a clock that can be moved forward, for end-to-end tests.
