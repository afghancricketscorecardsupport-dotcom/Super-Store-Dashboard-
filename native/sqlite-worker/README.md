# Native SQLite worker crate

This crate is the Rust-owned SQLite connection and serialized command-worker foundation for the Windows Tauri adapter.

- One SQLite connection is owned by one dedicated worker thread.
- Requests are serialized through a channel; transaction operations require the active opaque token.
- BEGIN IMMEDIATE, parameterized statements, COMMIT, and ROLLBACK run on that worker.
- Read operations support one optional row (`get`) and ordered row collections (`all`).
- SQLite NULL, INTEGER, finite REAL, and UTF-8 TEXT map to JSON values. BLOB maps to `{"$type":"base64","data":"..."}`.
- Duplicate result-column names and non-finite REAL values are rejected rather than silently overwritten or corrupted.
- Foreign keys are enabled and verified at startup; WAL mode and FULL synchronous durability are selected.
- A transaction with no incoming command for 15 seconds is rolled back. Dropping a live transaction attempts rollback.

The worker is not yet wired to Tauri IPC. It does not yet provide app-private path setup, safe SQL capability restrictions, backup coordination, or Windows packaging. The TypeScript adapter must only be enabled after native IPC handlers and value conversion are implemented and tested.

Run `cargo test` from this directory.
