# Local database contract

This directory defines the first SQLite schema for the offline-first Super Store desktop/mobile products.

## Storage rules

- SQLite is the operational source of truth on each device. Sales, purchases, stock, payments and expenses must not require an API request.
- Store money as integer minor units, never binary floating-point. The business profile records the currency and exponent.
- Store quantities as integer milli-units in this initial contract. The UI must format values using each product's unit.
- Generate stable UUID/ULID identifiers on the device. A record must keep the same ID when synchronized.
- Create each posted business transaction, its line items, stock movements, payment/journal effects, audit event and outbox operation in one SQLite transaction.
- Drafts may be edited. Posted transactions are immutable: correct them using a linked return, void/reversal or adjustment; do not rewrite historical totals.
- Stock balance is derived from the sum of stock movement deltas. Never maintain a second independently editable stock quantity.
- The app must not silently resolve conflicting posted financial or stock events with last-write-wins.

## Synchronization contract

`sync_outbox.operation_id` is the idempotency key. The server must persist processed operation IDs and return the original result for retries. The client marks an operation synced only after receiving a durable acknowledgement. Network failures retain the queued operation and retry with bounded exponential backoff. Conflicts involving posted records require explicit reconciliation; they must not be discarded.

The server derives the authenticated organization/device scope from verified credentials. It must not trust an organization ID supplied in a request body.

## Backup and recovery

A local backup must be a consistent SQLite snapshot, include schema version and a SHA-256 checksum, and be verified before restore. Restore must be tested on a clean installation. Cloud backup, if enabled later, must be encrypted before upload; local backup remains available without internet.

## Current status and limitations

This is a schema foundation only. It does not yet mean that the React UI is connected to SQLite, that Tauri or React Native shells exist, or that offline workflows have passed tests. Before production, add migration execution, repository/data-access layers, accounting journal tables, returns/refunds, cash sessions, backup/restore implementation and automated integrity tests. Do not ship this schema as a production database until those are complete.
