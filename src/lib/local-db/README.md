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
