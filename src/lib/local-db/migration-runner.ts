import { LOCAL_MIGRATIONS, type SqlMigration } from "./migrations";

export interface SqliteRunResult {
  changes: number;
  lastInsertRowId?: number;
}

export interface SqliteTransaction {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly unknown[]): Promise<SqliteRunResult>;
  get<T>(sql: string, params?: readonly unknown[]): Promise<T | undefined>;
  all<T>(sql: string, params?: readonly unknown[]): Promise<T[]>;
}

export interface SqliteDatabase extends SqliteTransaction {
  transaction<T>(work: (tx: SqliteTransaction) => Promise<T>): Promise<T>;
}

type UserVersionRow = { user_version: number };
type MigrationRow = { version: number; name: string; checksum: string };

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationError";
  }
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function readUserVersion(db: SqliteTransaction): Promise<number> {
  const row = await db.get<UserVersionRow>("PRAGMA user_version");
  if (!row || !Number.isInteger(row.user_version) || row.user_version < 0) {
    throw new MigrationError("SQLite returned an invalid user_version.");
  }
  return row.user_version;
}

function validateRegistry(migrations: readonly SqlMigration[]): void {
  let previous = 0;
  for (const migration of migrations) {
    if (!Number.isInteger(migration.version) || migration.version !== previous + 1) {
      throw new MigrationError("Migration versions must be contiguous and start at 1.");
    }
    if (!migration.name.trim() || !migration.sql.trim()) {
      throw new MigrationError(`Migration ${migration.version} is incomplete.`);
    }
    previous = migration.version;
  }
}

export async function migrateLocalDatabase(
  db: SqliteDatabase,
  migrations: readonly SqlMigration[] = LOCAL_MIGRATIONS,
): Promise<{ fromVersion: number; toVersion: number; applied: number[] }> {
  validateRegistry(migrations);

  // The native adapter must enable PRAGMA foreign_keys=ON on every connection
  // before calling this runner. SQLite ignores changes to foreign_keys inside a transaction.
  const foreignKeys = await db.get<{ foreign_keys: number }>("PRAGMA foreign_keys");
  if (foreignKeys?.foreign_keys !== 1) {
    throw new MigrationError("SQLite foreign-key enforcement must be enabled before migrations.");
  }

  const initialVersion = await readUserVersion(db);
  const latestVersion = migrations.at(-1)?.version ?? 0;
  if (initialVersion > latestVersion) {
    throw new MigrationError(
      `Database schema ${initialVersion} is newer than this app supports (${latestVersion}).`,
    );
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `);

  const recorded = await db.get<MigrationRow>(
    "SELECT version, name, checksum FROM schema_migrations ORDER BY version DESC LIMIT 1",
  );
  if (recorded && recorded.version !== initialVersion) {
    throw new MigrationError("Migration history does not match SQLite user_version; refusing to guess.");
  }

  const applied: number[] = [];
  for (const migration of migrations) {
    if (migration.version <= initialVersion) {
      const row = await db.get<MigrationRow>(
        "SELECT version, name, checksum FROM schema_migrations WHERE version = ?",
        [migration.version],
      );
      if (!row) {
        throw new MigrationError(`Migration history is missing version ${migration.version}.`);
      }
      const expected = await sha256(migration.sql);
      if (row.name !== migration.name || row.checksum !== expected) {
        throw new MigrationError(
          `Applied migration ${migration.version} differs from the bundled migration; refusing to continue.`,
        );
      }
      continue;
    }

    const checksum = await sha256(migration.sql);
    await db.transaction(async tx => {
      const current = await readUserVersion(tx);
      if (current !== migration.version - 1) {
        throw new MigrationError(
          `Expected schema version ${migration.version - 1}, found ${current}.`,
        );
      }
      await tx.exec(migration.sql);
      const next = await readUserVersion(tx);
      if (next !== migration.version) {
        throw new MigrationError(
          `Migration ${migration.version} did not set PRAGMA user_version correctly.`,
        );
      }
      await tx.run(
        `INSERT INTO schema_migrations (version, name, checksum, applied_at)
         VALUES (?, ?, ?, datetime('now'))`,
        [migration.version, migration.name, checksum],
      );
    });
    applied.push(migration.version);
  }

  return { fromVersion: initialVersion, toVersion: latestVersion, applied };
}
