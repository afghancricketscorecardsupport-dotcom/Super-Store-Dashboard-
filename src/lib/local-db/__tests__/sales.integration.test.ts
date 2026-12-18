import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { migrateLocalDatabase, type SqliteDatabase, type SqliteRunResult, type SqliteTransaction } from "../migration-runner";
import { LocalWorkspaceRepository } from "../workspace-repository";
import { LocalProductRepository } from "../product-repository";
import { LocalCashRepository } from "../cash-repository";
import { LocalSalesRepository } from "../sales-repository";

class SqlJsAdapter implements SqliteDatabase {
  constructor(private readonly raw: Database) {}

  async exec(sql: string): Promise<void> {
    this.raw.exec(sql);
  }

  async run(sql: string, params: readonly unknown[] = []): Promise<SqliteRunResult> {
    this.raw.run(sql, params as never[]);
    const changes = this.raw.getRowsModified();
    const row = this.raw.exec("SELECT last_insert_rowid() AS id");
    const lastInsertRowId = row[0]?.values[0]?.[0];
    return { changes, lastInsertRowId: typeof lastInsertRowId === "number" ? lastInsertRowId : undefined };
  }

  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    const statement = this.raw.prepare(sql);
    try {
      statement.bind(params as never[]);
      return statement.step() ? statement.getAsObject() as T : undefined;
    } finally {
      statement.free();
    }
  }

  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const statement = this.raw.prepare(sql);
    try {
      statement.bind(params as never[]);
      const rows: T[] = [];
      while (statement.step()) rows.push(statement.getAsObject() as T);
      return rows;
    } finally {
      statement.free();
    }
  }

  async transaction<T>(work: (tx: SqliteTransaction) => Promise<T>): Promise<T> {
    this.raw.run("BEGIN IMMEDIATE");
    try {
      const result = await work(this);
      this.raw.run("COMMIT");
      return result;
    } catch (error) {
      this.raw.run("ROLLBACK");
      throw error;
    }
  }
}

describe("local SQLite sales integration", () => {
  let SQL: SqlJsStatic;
  let raw: Database;
  let db: SqlJsAdapter;

  beforeAll(async () => {
    SQL = await initSqlJs();
  });

  beforeEach(async () => {
    raw = new SQL.Database();
    db = new SqlJsAdapter(raw);
    await db.exec("PRAGMA foreign_keys = ON");
    const migration = await migrateLocalDatabase(db);
    expect(migration.applied).toEqual([1, 2]);
  });

  afterAll(() => {
    raw?.close();
  });

  it("rolls back a cash sale completely when no cash session is open", async () => {
    const workspace = new LocalWorkspaceRepository(db);
    const products = new LocalProductRepository(db);
    const sales = new LocalSalesRepository(db);
    await workspace.saveBusinessProfile({ businessName: "Integration Test Shop" });
    const product = await products.create({ name: "Test item", salePriceMinor: 2500, purchaseCostMinor: 1000 });
    await products.adjustStock(product.id, 5000, "Opening test stock");

    await expect(sales.createPosted({
      receiptNo: "TEST-CASH-ROLLBACK",
      paidMinor: 2500,
      paymentMethod: "cash",
      lines: [{ productId: product.id, quantityMilli: 1000 }],
    })).rejects.toThrow(/cash register session/i);

    expect(await db.get("SELECT id FROM sales WHERE receipt_no = ?", ["TEST-CASH-ROLLBACK"])).toBeUndefined();
    expect(await db.get("SELECT id FROM payments WHERE source_type='sale' AND source_id IN (SELECT id FROM sales WHERE receipt_no = ?)", ["TEST-CASH-ROLLBACK"])).toBeUndefined();
    expect((await products.stockBalance(product.id)).quantityMilli).toBe(5000);
    expect(await db.get("SELECT id FROM journal_entries WHERE source_type='sale'")).toBeUndefined();
    expect(await db.get("SELECT operation_id FROM sync_outbox WHERE entity_type='sale'")).toBeUndefined();
  });

  it("posts a cash sale and records the matching cash-register receipt", async () => {
    const workspace = new LocalWorkspaceRepository(db);
    const products = new LocalProductRepository(db);
    const cash = new LocalCashRepository(db);
    const sales = new LocalSalesRepository(db);
    await workspace.saveBusinessProfile({ businessName: "Cash Sale Test Shop" });
    const product = await products.create({ name: "Cash item", salePriceMinor: 3000, purchaseCostMinor: 1200 });
    await products.adjustStock(product.id, 4000, "Opening test stock");
    await cash.open("SESSION-TEST-1", 10000);

    const sale = await sales.createPosted({
      receiptNo: "TEST-CASH-POSTED",
      paidMinor: 3000,
      paymentMethod: "cash",
      lines: [{ productId: product.id, quantityMilli: 1000 }],
    });

    expect(sale.status).toBe("posted");
    expect((await products.stockBalance(product.id)).quantityMilli).toBe(3000);
    const entry = await db.get<{ direction: string; amount_minor: number }>(
      "SELECT direction, amount_minor FROM cash_session_entries WHERE reference_type='sale' AND reference_id=?",
      [sale.id],
    );
    expect(entry).toEqual({ direction: "in", amount_minor: 3000 });
    const journal = await db.get<{ debits: number; credits: number }>(
      "SELECT SUM(debit_minor) AS debits, SUM(credit_minor) AS credits FROM journal_lines WHERE journal_entry_id=(SELECT id FROM journal_entries WHERE source_type='sale' AND source_id=?)",
      [sale.id],
    );
    expect(journal?.debits).toBe(journal?.credits);
  });
});
