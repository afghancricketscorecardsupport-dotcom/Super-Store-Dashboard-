import type {
  SqliteDatabase,
  SqliteRunResult,
  SqliteTransaction,
} from "./migration-runner";

/**
 * Minimal Tauri invoke shape. The native Rust command handlers are a separate
 * implementation and must enforce the transaction-token rules in the bridge
 * contract before this adapter is enabled in the application.
 */
export type TauriInvoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

type TransactionToken = { token: string };

type SqlArgs = {
  sql: string;
  params?: readonly unknown[];
  transactionToken?: string;
};

class TauriSqliteSession implements SqliteTransaction {
  private open = true;

  constructor(
    private readonly invoke: TauriInvoke,
    private readonly token: string,
  ) {}

  close(): void {
    this.open = false;
  }

  private assertOpen(): void {
    if (!this.open) {
      throw new Error("This SQLite transaction is already closed.");
    }
  }

  async exec(sql: string): Promise<void> {
    this.assertOpen();
    await this.invoke<void>("sqlite_exec", {
      sql,
      transactionToken: this.token,
    } satisfies SqlArgs);
  }

  async run(sql: string, params: readonly unknown[] = []): Promise<SqliteRunResult> {
    this.assertOpen();
    return this.invoke<SqliteRunResult>("sqlite_run", {
      sql,
      params,
      transactionToken: this.token,
    } satisfies SqlArgs);
  }

  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    this.assertOpen();
    return this.invoke<T | undefined>("sqlite_get", {
      sql,
      params,
      transactionToken: this.token,
    } satisfies SqlArgs);
  }

  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    this.assertOpen();
    return this.invoke<T[]>("sqlite_all", {
      sql,
      params,
      transactionToken: this.token,
    } satisfies SqlArgs);
  }
}

/**
 * Frontend half of the Windows SQLite bridge.
 *
 * This class is deliberately dependency-injected so the domain repositories
 * do not import Tauri APIs. Do not instantiate it until the matching Rust
 * commands, worker serialization, private-path handling and native tests
 * have been implemented.
 */
export class TauriSqliteDatabase implements SqliteDatabase {
  constructor(private readonly invoke: TauriInvoke) {}

  async exec(sql: string): Promise<void> {
    await this.invoke<void>("sqlite_exec", { sql });
  }

  async run(sql: string, params: readonly unknown[] = []): Promise<SqliteRunResult> {
    return this.invoke<SqliteRunResult>("sqlite_run", { sql, params });
  }

  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    return this.invoke<T | undefined>("sqlite_get", { sql, params });
  }

  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    return this.invoke<T[]>("sqlite_all", { sql, params });
  }

  async transaction<T>(work: (tx: SqliteTransaction) => Promise<T>): Promise<T> {
    const started = await this.invoke<TransactionToken>("sqlite_begin_transaction");
    if (!started || typeof started.token !== "string" || started.token.length < 16) {
      throw new Error("The native SQLite bridge returned an invalid transaction token.");
    }

    const session = new TauriSqliteSession(this.invoke, started.token);
    let committed = false;
    try {
      const result = await work(session);
      await this.invoke<void>("sqlite_commit_transaction", {
        transactionToken: started.token,
      });
      committed = true;
      return result;
    } catch (error) {
      if (!committed) {
        try {
          await this.invoke<void>("sqlite_rollback_transaction", {
            transactionToken: started.token,
          });
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            "SQLite operation failed and the native rollback also failed.",
          );
        }
      }
      throw error;
    } finally {
      session.close();
    }
  }
}
