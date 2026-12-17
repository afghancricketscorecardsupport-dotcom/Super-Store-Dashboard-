# Native SQLite worker crate

This crate is the Rust-owned SQLite connection and serialized command-worker foundation for the Windows Tauri adapter.

- One SQLite connection is owned by one dedicated worker thread.
- Requests are serialized through a channel.
- BEGIN IMMEDIATE, token-checked statements, COMMIT, and ROLLBACK run on that worker.
- Foreign keys are enabled and verified at startup.
- WAL mode and FULL synchronous durability are selected at connection initialization.
- A transaction with no incoming command for 15 seconds is rolled back.
- Dropping a live transaction attempts rollback.

This is not yet wired to Tauri IPC and does not yet provide row-reading get/all operations. The run method is intended for statements returning change counts. Do not ship until query support, app-private path setup, Tauri command integration, backup coordination, and Windows packaging are complete.

Run cargo test from this directory.
