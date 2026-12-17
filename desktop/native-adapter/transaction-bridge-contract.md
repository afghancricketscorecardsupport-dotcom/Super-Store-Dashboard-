# Native SQLite transaction bridge (Windows)

## Status

The Tauri 2 shell and first Rust IPC command layer are now present on the
`feature/offline-first-desktop-mobile` branch. The native worker owns the
SQLite connection; Tauri commands expose begin/commit/rollback and parameterized
run/get/all plus bundled batch execution. The TypeScript adapter argument names
match the command signatures.

This is an integration milestone, not a release-ready database. The migration
runner is not yet invoked at startup, repositories are not yet wired into the
application, blob parameters are deliberately rejected, and Windows compilation
is being checked by GitHub Actions. Do not claim offline business workflows or
a Windows installer are complete.

## Why the bridge is required

The TypeScript repository interface accepts an asynchronous callback:

`transaction(work)`

A frontend SQL plugin that only exposes individual execute/select calls cannot safely implement this contract by issuing separate IPC calls: another operation could interleave, and a failed later statement could leave earlier writes committed. Business operations such as posting a sale must remain one database transaction.

## Selected implementation shape

Use a single native Rust-owned SQLite connection per app process, opened only from the Tauri app-private data directory. A dedicated worker thread owns that connection and receives typed messages over a channel. The connection must never be shared with JavaScript and must never be exposed as a filesystem path.

The worker serializes every database request. It implements transaction sessions with SQL transaction control on the worker-owned connection:

1. `begin` creates an unpredictable transaction token and runs `BEGIN IMMEDIATE`.
2. `run`, `get`, `all`, and `exec` may include that token. The worker accepts them only for the active transaction.
3. While a transaction is active, unrelated non-transaction database requests are rejected as busy; they must not interleave.
4. `commit` commits and invalidates the token.
5. `rollback` rolls back and invalidates the token.
6. If the frontend disappears or a transaction is idle beyond a short bounded timeout, the worker rolls it back. A new transaction cannot start until cleanup completes.
7. The TypeScript adapter wraps callback execution in try/catch/finally: commit only after callback success; rollback on any error; never swallow rollback errors.

The worker must use one connection and one serialized command loop. Do not store a rusqlite `Transaction<'_>` beyond the lifetime of its borrowed connection. Explicit `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` executed by the connection-owning worker avoids a self-referential Rust state object while retaining SQLite transaction semantics.

## Command boundary

- Expose only the minimum commands needed by the bundled application.
- Bind all values as SQLite parameters; never interpolate user values into SQL.
- The SQL bridge is for trusted bundled frontend code only. Do not load remote HTML, remote scripts, or arbitrary user-provided web content into the privileged Tauri window.
- Configure Tauri capabilities narrowly for the main application window. Do not grant database commands to remote origins or unrelated windows.
- Keep CSP restrictive; do not enable broad remote navigation or wildcard IPC permissions.
- Do not expose arbitrary filesystem read/write commands or the database path to the frontend.
- Use a fixed app-private path, create parent directories with restrictive platform permissions, and reject symlink/path traversal substitutions where applicable.
- Enable and verify `PRAGMA foreign_keys=ON` on connection initialization. Set and verify the selected journal/synchronous settings; do not assume WAL backup behavior without tests.
- Return structured errors without leaking SQL parameter values, credentials, or local filesystem secrets.

## Migration startup

The app must acquire the database worker before constructing repositories. Run the migration runner through the same serialized connection. If migration fails, keep the business UI in a recoverable startup-error state and preserve the existing database; never silently create a second database elsewhere.

## Required automated tests

1. Two concurrent callers cannot interleave statements inside a transaction.
2. A thrown callback rolls back every write, including audit and outbox rows.
3. A commit invalidates its transaction token; stale tokens are rejected.
4. A rollback invalidates its token; stale tokens are rejected.
5. A worker timeout rolls back an abandoned transaction and allows a later transaction.
6. A second transaction cannot begin while one is active.
7. Parameter binding handles quotes and SQL-looking user input as data.
8. Foreign keys are enabled on every opened connection.
9. The database resides in the app-private directory and survives app restart.
10. Migration failure leaves the database recoverable and reports a clear error.
11. App termination during a transaction is recovered by SQLite rollback on next open.
12. Backup snapshot creation coordinates with the worker and produces a consistent database while WAL is enabled.

## Release gate

Do not publish a Windows installer until Rust compilation, frontend type-check/build, adapter integration tests, migration tests, offline restart tests, backup/restore tests, and a clean-machine installation test all pass. Android requires its own private-storage adapter and equivalent tests; Windows success does not certify Android.


## Current IPC implementation notes

- Transaction objects are held in a Rust mutex map by unpredictable worker token.
  A command must present the matching token for transaction-scoped operations.
- Commit and rollback remove the token before finalizing, so it cannot be reused.
- SQLite values currently support null, booleans, finite numbers, and strings.
  Arrays/objects and blobs are rejected rather than silently coerced.
- `sqlite_exec` accepts SQL batches for trusted bundled schema/migration code
  only. It must never receive user-entered SQL. The privileged window must not
  load remote content.
- The frontend can still issue SQL through the native command boundary; before
  release, narrow this further to trusted bundled application code and add
  native integration tests for token expiry, stale tokens, concurrent calls,
  parameter injection, and worker timeout cleanup.
