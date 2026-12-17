# Windows desktop SQLite adapter decision

Status: implementation design only; this document does not claim a working Tauri shell or database connection.

## Why the generic SQL plugin is not wired directly

The official Tauri v2 SQL plugin exposes frontend `load`, `execute`, and `select` operations and supports SQLite on Windows and Android. Its documented guest API does not expose a transaction callback or a general multi-statement `exec` method. The current application contract requires both:
- an atomic callback transaction shared by repositories (for example, stock movement + audit event);
- execution of complete versioned SQL migrations, including multi-statement trigger definitions.

Using independent frontend `execute` calls and pretending they form one transaction would risk partially written financial/inventory records. Sending migration files as one ordinary query is also not a safe assumption.

## Chosen adapter boundary

Keep `SqliteDatabase` platform-neutral and implement it behind a narrow Tauri Rust command interface using a single app-private SQLite file and a Rust SQLite connection. Rust owns:
- opening the file under Tauri's application data directory, never a user-supplied path;
- enabling foreign keys for each connection;
- serialized database access;
- parameterized query execution;
- a real SQLite transaction for every repository callback/work unit;
- migration execution and schema checks;
- backup/checkpoint coordination.

The frontend must not receive arbitrary filesystem access or a raw database path. Commands should be allow-listed and validate inputs. Any command accepting SQL text must remain internal to the trusted application bundle and must never be exposed as a general-purpose remote API.

## Required implementation sequence

1. Add Tauri v2 shell and Rust SQLite dependency, with a locked dependency graph.
2. Add Rust commands for initialization, typed query operations, and transactional batches.
3. Add a TypeScript adapter that implements the existing `SqliteDatabase` contract and rejects use outside the Tauri runtime.
4. Configure restrictive Tauri capabilities; do not grant broad filesystem or shell permissions.
5. Add tests for migrations, rollback, foreign keys, duplicate SKU/barcode, and concurrent stock adjustments.
6. Run Windows CI/build and verify the database lives under the private app data directory.
7. Only then connect local repositories to the UI.

## Android compatibility

Tauri's official SQL plugin documents SQLite support on Android as well as Windows, but this project has not yet selected or implemented the Android packaging path. The same schema and repository contract can be reused; the Android adapter must independently prove private app storage, transactions, migration safety, and backup behavior.

## Release gate

Do not merge or publish an installer until offline restart, migration rollback, backup/restore, and financial transaction atomicity tests pass. Do not change the existing online API dashboard to claim offline operation until the local adapter is actually active.
