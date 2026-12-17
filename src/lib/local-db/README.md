# Local SQLite migration runner

The migration registry imports the versioned SQL files from `desktop/database/migrations` as bundled raw text. The runner is platform-neutral; a Windows Tauri adapter and an Android SQLite adapter will implement the small `SqliteDatabase` interface.

## Adapter requirements

- Open the database in the app's private data directory (Windows) or private internal storage (Android).
- Enable `PRAGMA foreign_keys = ON` on every connection before calling the runner.
- Implement `exec`, parameterized `get`, and a transaction that rolls back on any thrown error.
- Do not expose the database file through a public web server or store it in a shared downloads folder.
- Serialize migrations so two app startup paths cannot migrate the same database concurrently.
- Keep SQLite in WAL mode only after the native adapter has configured and tested the checkpoint/backup behavior.

## Runner guarantees

- Requires contiguous migration versions starting at 1.
- Rejects databases created by a newer app version.
- Stores a SHA-256 checksum for each applied migration.
- Refuses to continue if migration history is missing, mismatched, or altered.
- Applies each migration and its history record atomically.
- Verifies `PRAGMA user_version` before and after each migration.

## Current limitation

This runner is an integration layer, not a working database connection by itself. No SQLite driver or Tauri/Android native adapter is installed by this change. The app must not call it until a tested native adapter is added. Migration 0001 and 0002 are still schema foundations; transaction repositories and business workflows are separate implementation work.

## First local repository: products and stock

`product-repository.ts` provides a platform-neutral starting point for local product operations:
- Create a product using parameterized SQL and integer minor-unit prices; product creation and its audit event commit together.
- List active products with bounded pagination and name/SKU/barcode search.
- Calculate stock from the append-only stock movement ledger.
- Record a reasoned stock adjustment, audit event, and movement in one SQLite transaction.
- Reject unsafe integer values and adjustments that would make stock negative.

The repository expects an injected native SQLite adapter implementing `SqliteDatabase`. It is not yet wired into the React screen and cannot run until the Windows or Android adapter is implemented.

## Required adapter and repository tests

Before wiring these modules into the product UI, add automated tests for:
- Fresh database migration from version 0 to 2 and no-op startup on version 2.
- Rollback when any migration statement fails.
- Rejection of missing or modified migration history and a database newer than the app.
- Foreign-key enforcement on every connection.
- Product creation, duplicate SKU/barcode handling, pagination, and search.
- Stock adjustment transaction rollback if the audit insert fails.
- Negative stock prevention under concurrent attempts.
- Correct stock totals after multiple movements and app restarts.
- Windows and Android database files residing in their respective private app-data locations.

No native SQLite adapter, runtime connection, UI wiring, or production database migration is included yet.

## Workspace and category repository

`workspace-repository.ts` adds local-only setup operations:
- Create or update the device's business profile, including base currency, currency precision, and timezone.
- Read the saved business profile without requiring a network request.
- Create parent/child product categories after validating the parent and preventing active duplicate names at the same level.
- List active categories, with an explicit option to include inactive rows.
- Write audit events in the same transaction as profile/category changes.

This repository follows the current single-workspace-per-install schema: it reads and updates the first local business profile. Supporting multiple separate business workspaces inside one installation requires a deliberate schema and tenant-boundary migration before it is enabled.

## Customer and supplier repository

`party-repository.ts` provides local customer/supplier creation and paginated name/phone search. It validates required names, page bounds, and safe-integer opening balances. Each create operation and its audit event are committed together. The repository uses only the fixed `customers` and `suppliers` table names selected by the `PartyKind` union; all user-provided values are SQL parameters.

## Windows Tauri adapter client

`tauri-sqlite-database.ts` now implements the frontend half of the `SqliteDatabase` contract using an injected Tauri `invoke` function. It keeps the repositories independent of Tauri imports and scopes each callback transaction to a native-issued token. It commits only after the callback resolves, attempts rollback on failure, and closes the transaction session so it cannot be reused.

The expected native command surface is:
- `sqlite_begin_transaction` → returns an unpredictable transaction token.
- `sqlite_exec`, `sqlite_run`, `sqlite_get`, `sqlite_all` → accept SQL and bound parameters; transaction calls also carry the token.
- `sqlite_commit_transaction`, `sqlite_rollback_transaction` → accept the active token and invalidate it.

This is a frontend adapter client, not a working database connection. The matching Rust command handlers and worker are not present yet. Do not instantiate this adapter in the app until the native implementation rejects stale/foreign tokens, serializes all access, rolls back abandoned transactions, enables foreign keys, and passes the transaction-bridge test suite.
