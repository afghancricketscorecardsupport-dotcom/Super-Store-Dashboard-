# Local database contract

This directory defines the SQLite schema for Super Store's offline-first Windows and Android products.

## Two-layer storage model

Each installed device owns and uses its own internal local database:
- Windows: SQLite database stored in the application's private data directory on the computer.
- Android: SQLite database stored in the app's private internal storage on the phone.
- Core operations always read and write locally. The app must not require internet or a cloud database to open the business, sell goods, record purchases, change stock, receive payments or view local reports.

An online database and cloud storage are optional services, not mandatory dependencies. If the owner enables cloud backup, the app uploads encrypted backup snapshots and backup metadata when internet is available. The online copy is for disaster recovery and device migration; it is not the live operational database and must never replace local storage as the source of truth.

A device can operate indefinitely without enabling cloud backup. The app should clearly show the last successful local backup and, when enabled, the last successful cloud backup. Never imply a cloud backup exists until the server confirms durable storage.

## Storage rules

- SQLite is the operational source of truth on each device. Sales, purchases, stock, payments and expenses must not require an API request.
- Store money as integer minor units, never binary floating-point. The business profile records the currency and exponent.
- Store quantities as integer milli-units in this initial contract. The UI must format values using each product's unit.
- Generate stable UUID/ULID identifiers on the device. A record must keep the same ID when backed up or restored.
- Create each posted business transaction, its line items, stock movements, payment/journal effects, audit event and outbox operation in one SQLite transaction.
- Drafts may be edited. Posted transactions are immutable: correct them using a linked return, void/reversal or adjustment; do not rewrite historical totals.
- Stock balance is derived from the sum of stock movement deltas. Never maintain a second independently editable stock quantity.
- The app must not silently resolve conflicting posted financial or stock events with last-write-wins.

## Optional cloud backup contract

- Cloud backup is opt-in and must be configurable from app settings. If it is disabled or the network is unavailable, all local features continue working.
- Create a consistent SQLite snapshot, validate it, encrypt it on the device before upload, and transmit it over TLS. Never upload a plaintext database or expose encryption keys to the backup server.
- Store backup metadata: backup ID, business/device identifier, creation time, app/schema version, byte size, checksum, encryption format/key version and upload status. Do not store credentials or encryption keys in backup metadata.
- Keep multiple restore points according to a configurable retention policy. A failed or interrupted upload must not replace the last known-good cloud backup.
- Restore must first verify integrity, decrypt locally, check schema compatibility and require explicit owner confirmation before replacing local data. Prefer restoring into a temporary database and atomically swapping only after validation.
- A cloud backup is a snapshot, not live multi-device synchronization. If multiple devices need to exchange new transactions, implement a separate, conflict-aware sync protocol; do not silently merge snapshots or overwrite newer local data.
- Support local export/import as an alternative when the owner does not want cloud backup.

## Synchronization contract (only if multi-device sync is implemented)

`sync_outbox.operation_id` is the idempotency key. The server must persist processed operation IDs and return the original result for retries. The client marks an operation synced only after receiving a durable acknowledgement. Network failures retain the queued operation and retry with bounded exponential backoff. Conflicts involving posted records require explicit reconciliation; they must not be discarded.

The server derives the authenticated business/device scope from verified credentials. It must not trust a business ID supplied in a request body.

## Current status and limitations

This is a schema foundation only. It does not yet mean that the React UI is connected to SQLite, that Tauri or React Native shells exist, or that backup/restore has been implemented or tested. Before production, add migration execution, repository/data-access layers, accounting journal tables, returns/refunds, cash sessions, encrypted backup/restore implementation and automated integrity/recovery tests. Do not ship this schema as a production database until those are complete.

## Migration 0002: accounting, returns, and cash sessions

The additive migration `0002_accounting_returns_cash.sql` introduces local tables for:
- Sales returns and return line snapshots linked to the original sale lines.
- Cash sessions and their immutable movement/receipt entries.
- A chart of accounts, journal entries, and debit/credit journal lines.
- Database triggers that prevent updates/deletes to posted journal entries and prevent changing their posted lines.

Important application-level invariants remain the responsibility of the transaction/repository layer:
- A journal can be posted only when total debits equal total credits and at least two valid lines exist.
- A posted sale/return/purchase and its stock, payment, cash, journal, audit, and outbox effects must commit atomically.
- Return quantities and cumulative refunds must not exceed the unreturned quantities and refundable amount of the original posted sale.
- Cash expected closing balance must be calculated from the opening float and cash-direction entries inside the same transaction.
- A return that restocks goods must create a stock movement; a non-restock return must not.
- A reversal is a new linked journal entry; never edit or delete the original posted journal.

This migration is a schema addition only. It does not yet implement the migration runner, repository layer, or transaction workflows, and it has not been applied to any production database.
