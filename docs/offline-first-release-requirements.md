# Offline-first release requirements

## Non-negotiable user experience

Super Store is an installed Windows desktop application and Android application. The application must remain fully useful for daily store operations without internet. Internet is reserved for optional synchronization between authorized devices and backup/restore. Do not add online-only requirements to startup, local owner access, sales, inventory, receipts, purchases, accounting or reports.

## Per-device storage

- Windows stores its own SQLite database under the app's private per-user application data directory.
- Android stores its own SQLite database under private internal app storage.
- Each device has an independent local database. Do not use a shared network database as the operational store.
- The local database is authoritative for that device's day-to-day operations.
- Enable SQLite foreign keys on every connection; use tested transaction, crash recovery and backup/checkpoint behavior. Use WAL only with verified checkpoint/backup coordination.
- Never store the operational database in a public web root, shared downloads folder, or removable storage by default.

## What must work offline

All core features must be local-first: app launch, locally verifiable owner access, products, categories, barcode lookup, POS, sales, receipt creation and PDF/image export, purchases, supplier/customer records, stock movements, returns, cash register, expenses, accounting journals, dashboards, local search and reports, settings, local export and local restore.

A local write must not wait for an API call. A posted transaction and all of its financial/inventory/audit/outbox effects must commit in one SQLite transaction. A receipt must be generated from committed local data.

## Sync is not backup

- **Sync** exchanges new operations between this device and the company's assigned backend so authorized devices can converge. It uses a durable local outbox, stable operation IDs, server acknowledgements, pull cursors, retries and explicit conflict handling.
- **Backup** stores an encrypted point-in-time snapshot for disaster recovery or device migration. Restoring a snapshot replaces a local database only after validation and owner confirmation; it does not merge concurrent device changes.
- Both features are optional and asynchronous. If offline or disabled, the core app continues normally.
- The user interface must clearly distinguish local data, pending sync, sync conflict, last confirmed cloud sync, local backup and last confirmed cloud backup.

## Offline owner/license validation

Cache a signed license/entitlement and verify it locally using pinned public-key material. Do not call the server on every launch or transaction. Define the expiry and grace-period policy in the signed entitlement. Do not make local export/recovery depend on network availability. Never ship a license-signing private key in the app.

## Data integrity and recovery

- Use stable device-generated record IDs and integer minor units for money.
- Posted sales, payments, stock movements and journals are immutable; corrections use linked returns, reversals or adjustments.
- No silent last-write-wins for posted financial or stock records.
- Encrypt cloud backup before upload. The server must never receive the database decryption key or plaintext database.
- Restore to a temporary database, validate checksum/authentication/schema/integrity, preserve a pre-restore copy and atomically swap only after explicit confirmation.
- Keep retryable sync/backup work durable across restarts and interrupted networks.

## Mandatory offline acceptance test

With Wi-Fi and mobile data disabled: launch the app; open the business; search products; complete a sale; create and export a receipt; record purchase/stock/expense/return; close cash; view reports; restart the app; and verify every committed record remains correct. No core workflow may show a network error or wait for a timeout.

Then reconnect: verify queued sync is idempotent and backup reports success only after durable confirmation. Test duplicate/out-of-order delivery, process termination, disk-full handling, restore failure, schema mismatch and financial conflict recovery.

## Current implementation truth

The repository contains local SQLite schema and migration/repository foundations plus a native SQLite worker foundation. These are not proof that the complete app is offline-ready. The React screens, production Windows native adapter, Android native adapter, full business workflows, sync transport, encrypted backup/restore and end-to-end offline tests must each be implemented and verified before release.
