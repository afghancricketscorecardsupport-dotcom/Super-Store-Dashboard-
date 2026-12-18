import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import initSqlJs, { type Database } from "sql.js";
import { LocalProductRepository } from "../src/lib/local-db/product-repository";
import { LocalPartyRepository } from "../src/lib/local-db/party-repository";
import { LocalPurchaseRepository } from "../src/lib/local-db/purchase-repository";
import { LocalSalesRepository } from "../src/lib/local-db/sales-repository";
import { LocalCashRepository } from "../src/lib/local-db/cash-repository";
import { LocalExpenseRepository } from "../src/lib/local-db/expense-repository";
import { LocalSalesReturnRepository } from "../src/lib/local-db/sales-return-repository";
import { LocalReportRepository } from "../src/lib/local-db/report-repository";

class SqlJsAdapter {
  constructor(private readonly raw: Database) {}
  async exec(sql: string): Promise<void> { this.raw.exec(sql); }
  async run(sql: string, params: readonly unknown[] = []) {
    this.raw.run(sql, [...params] as never[]);
    const row = this.raw.exec("SELECT changes() AS changes, last_insert_rowid() AS lastInsertRowId")[0]?.values[0];
    return { changes: Number(row?.[0] ?? 0), lastInsertRowId: Number(row?.[1] ?? 0) };
  }
  async get<T>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    const statement = this.raw.prepare(sql);
    try {
      statement.bind([...params] as never[]);
      if (!statement.step()) return undefined;
      return statement.getAsObject() as T;
    } finally { statement.free(); }
  }
  async all<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const statement = this.raw.prepare(sql);
    try {
      statement.bind([...params] as never[]);
      const rows: T[] = [];
      while (statement.step()) rows.push(statement.getAsObject() as T);
      return rows;
    } finally { statement.free(); }
  }
  async transaction<T>(work: (tx: SqlJsAdapter) => Promise<T>): Promise<T> {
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

async function fixture() {
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  raw.run("PRAGMA foreign_keys = ON");
  raw.exec(readFileSync("desktop/database/migrations/0001_local_core.sql", "utf8"));
  raw.exec(readFileSync("desktop/database/migrations/0002_accounting_returns_cash.sql", "utf8"));
  const db = new SqlJsAdapter(raw);
  const products = new LocalProductRepository(db);
  const parties = new LocalPartyRepository(db);
  const purchases = new LocalPurchaseRepository(db);
  const sales = new LocalSalesRepository(db);
  const cash = new LocalCashRepository(db);
  const expenses = new LocalExpenseRepository(db);
  const salesReturns = new LocalSalesReturnRepository(db);
  const reports = new LocalReportRepository(db);
  const product = await products.create({ name: "Test item", salePriceMinor: 1000, purchaseCostMinor: 500 });
  const supplier = await parties.create("supplier", { name: "Test supplier" });
  return { db, raw, products, parties, purchases, sales, cash, expenses, salesReturns, reports, product, supplier };
}

test("SQLite migrations create the expected schema and enforce foreign keys", async () => {
  const f = await fixture();
  assert.equal((await f.db.get<{ user_version: number }>("PRAGMA user_version"))?.user_version, 2);
  assert.equal((await f.db.get<{ foreign_keys: number }>("PRAGMA foreign_keys"))?.foreign_keys, 1);
  assert.ok(await f.db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='journal_entries'"));
  f.raw.close();
});

test("cash purchases, sales and expenses roll back without an open cash session", async () => {
  const f = await fixture();
  await assert.rejects(
    f.purchases.createPosted({ referenceNo: "P-CASH-FAIL", paidMinor: 500, paymentMethod: "cash",
      lines: [{ productId: f.product.id, quantityMilli: 1000, unitCostMinor: 500 }] }),
    /Open a cash register session/,
  );
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM purchases"))?.n, 0);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM payments"))?.n, 0);
  assert.equal((await f.products.stockBalance(f.product.id)).quantityMilli, 0);

  await f.purchases.createPosted({ referenceNo: "P-SEED",
    lines: [{ productId: f.product.id, quantityMilli: 10000, unitCostMinor: 500 }] });
  await assert.rejects(
    f.sales.createPosted({ receiptNo: "S-CASH-FAIL", paidMinor: 1000, paymentMethod: "cash",
      lines: [{ productId: f.product.id, quantityMilli: 1000 }] }),
    /Open a cash register session/,
  );
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sales"))?.n, 0);
  assert.equal((await f.products.stockBalance(f.product.id)).quantityMilli, 10000);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_outbox WHERE entity_type='sale'"))?.n, 0);

  await assert.rejects(f.expenses.createPosted({ title: "Rent", category: "Office", amountMinor: 200, method: "cash" }),
    /Open a cash register session/);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM expenses"))?.n, 0);
  f.raw.close();
});

test("posted sale, purchase and expense keep stock, cash and journals consistent", async () => {
  const f = await fixture();
  await f.purchases.createPosted({ referenceNo: "P-SEED",
    lines: [{ productId: f.product.id, quantityMilli: 10000, unitCostMinor: 500 }] });
  await f.cash.open("C-001", 5000);
  const sale = await f.sales.createPosted({ receiptNo: "S-001", paidMinor: 1000, paymentMethod: "cash",
    lines: [{ productId: f.product.id, quantityMilli: 1000 }] });
  assert.equal(sale.total_minor, 1000);
  assert.equal((await f.products.stockBalance(f.product.id)).quantityMilli, 9000);

  await f.purchases.createPosted({ referenceNo: "P-002", paidMinor: 500, paymentMethod: "cash",
    lines: [{ productId: f.product.id, quantityMilli: 1000, unitCostMinor: 500 }] });
  await f.expenses.createPosted({ title: "Office expense", category: "Office", amountMinor: 200, method: "cash" });

  const journal = await f.db.get<{ debits: number; credits: number }>(
    "SELECT SUM(debit_minor) AS debits, SUM(credit_minor) AS credits FROM journal_lines");
  assert.equal(journal?.debits, journal?.credits);
  assert.ok((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM journal_entries WHERE status='posted'"))?.n === 4);

  const closed = await f.cash.close(5300);
  assert.equal(closed.expected_closing_minor, 5300);
  assert.equal(closed.difference_minor, 0);
  assert.equal((await f.products.stockBalance(f.product.id)).quantityMilli, 10000);
  f.raw.close();
});

test("duplicate cart lines cannot oversell available inventory", async () => {
  const f = await fixture();
  await f.purchases.createPosted({ referenceNo: "P-ONE",
    lines: [{ productId: f.product.id, quantityMilli: 1000, unitCostMinor: 500 }] });
  await assert.rejects(f.sales.createPosted({ receiptNo: "S-OVER", paidMinor: 0,
    lines: [
      { productId: f.product.id, quantityMilli: 700 },
      { productId: f.product.id, quantityMilli: 700 },
    ] }), /Insufficient stock/);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sales"))?.n, 0);
  assert.equal((await f.products.stockBalance(f.product.id)).quantityMilli, 1000);
  f.raw.close();
});


test("sales returns cap quantities, restock inventory and post balanced refund journals", async () => {
  const f = await fixture();
  await f.purchases.createPosted({ referenceNo: "P-RETURN-SEED",
    lines: [{ productId: f.product.id, quantityMilli: 2000, unitCostMinor: 500 }] });
  await f.cash.open("C-RETURN", 5000);
  const sale = await f.sales.createPosted({ receiptNo: "S-RETURN", paidMinor: 2000, paymentMethod: "cash",
    lines: [{ productId: f.product.id, quantityMilli: 2000 }] });
  const item = await f.db.get<{ id: string }>("SELECT id FROM sale_items WHERE sale_id=?", [sale.id]);
  assert.ok(item?.id);
  const first = await f.salesReturns.createPosted({ returnNo: "R-001", saleId: sale.id, refundMinor: 1000,
    refundMethod: "cash", lines: [{ saleItemId: item.id, quantityMilli: 1000, restock: true }] });
  assert.equal(first.subtotal_minor, 1000);
  assert.equal((await f.products.stockBalance(f.product.id)).quantityMilli, 1000);
  await assert.rejects(f.salesReturns.createPosted({ returnNo: "R-OVER", saleId: sale.id, refundMinor: 1000,
    refundMethod: "cash", lines: [{ saleItemId: item.id, quantityMilli: 1500 }] }), /unreturned quantity/);
  const second = await f.salesReturns.createPosted({ returnNo: "R-002", saleId: sale.id, refundMinor: 1000,
    refundMethod: "cash", lines: [{ saleItemId: item.id, quantityMilli: 1000, restock: false }] });
  assert.equal(second.subtotal_minor, 1000);
  assert.equal((await f.products.stockBalance(f.product.id)).quantityMilli, 1000);
  const totals = await f.db.get<{ debits: number; credits: number }>(
    "SELECT SUM(debit_minor) AS debits, SUM(credit_minor) AS credits FROM journal_lines");
  assert.equal(totals?.debits, totals?.credits);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sales_returns WHERE status='posted'"))?.n, 2);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM payments WHERE source_id IN (?,?)", [first.id, second.id]))?.n, 2);
  f.raw.close();
});


test("sales returns enforce collected cash limits and roll back without an open cash session", async () => {
  const f = await fixture();
  await f.purchases.createPosted({ referenceNo: "P-RETURN-GUARD",
    lines: [{ productId: f.product.id, quantityMilli: 3000, unitCostMinor: 500 }] });
  const sale = await f.sales.createPosted({ receiptNo: "S-RETURN-GUARD", paidMinor: 1000, paymentMethod: "bank_transfer",
    lines: [{ productId: f.product.id, quantityMilli: 2000 }] });
  const item = await f.db.get<{ id: string }>("SELECT id FROM sale_items WHERE sale_id=?", [sale.id]);
  assert.ok(item?.id);

  await assert.rejects(f.salesReturns.createPosted({ returnNo: "R-TOO-MUCH", saleId: sale.id, refundMinor: 1001,
    refundMethod: "bank_transfer", lines: [{ saleItemId: item.id, quantityMilli: 1000 }] }),
    /paid and outstanding balances/);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sales_returns"))?.n, 0);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM payments WHERE source_type='other'"))?.n, 0);

  await assert.rejects(f.salesReturns.createPosted({ returnNo: "R-CASH-NO-SESSION", saleId: sale.id, refundMinor: 500,
    refundMethod: "cash", lines: [{ saleItemId: item.id, quantityMilli: 1000 }] }),
    /Open a cash register session/);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sales_returns"))?.n, 0);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM payments WHERE source_type='other'"))?.n, 0);
  assert.equal((await f.products.stockBalance(f.product.id)).quantityMilli, 1000);
  f.raw.close();
});

test("unpaid sale returns reduce receivables without issuing a cash refund", async () => {
  const f = await fixture();
  await f.purchases.createPosted({ referenceNo: "P-UNPAID-RETURN",
    lines: [{ productId: f.product.id, quantityMilli: 2000, unitCostMinor: 500 }] });
  const sale = await f.sales.createPosted({ receiptNo: "S-UNPAID-RETURN", paidMinor: 0,
    lines: [{ productId: f.product.id, quantityMilli: 2000 }] });
  const item = await f.db.get<{ id: string }>("SELECT id FROM sale_items WHERE sale_id=?", [sale.id]);
  assert.ok(item?.id);
  const returned = await f.salesReturns.createPosted({ returnNo: "R-UNPAID", saleId: sale.id, refundMinor: 0,
    lines: [{ saleItemId: item.id, quantityMilli: 1000, restock: false }] });
  assert.equal(returned.refund_minor, 0);
  const entry = await f.db.get<{ debit: number; credit: number }>(
    "SELECT SUM(CASE WHEN a.code='4100' THEN jl.debit_minor ELSE 0 END) AS debit, SUM(CASE WHEN a.code='1100' THEN jl.credit_minor ELSE 0 END) AS credit FROM journal_lines jl JOIN journal_entries je ON je.id=jl.journal_entry_id JOIN accounts a ON a.id=jl.account_id WHERE je.source_id=?",
    [returned.id]);
  assert.equal(entry?.debit, 1000);
  assert.equal(entry?.credit, 1000);
  assert.equal((await f.products.stockBalance(f.product.id)).quantityMilli, 0);
  assert.equal((await f.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM payments WHERE source_id=?", [returned.id]))?.n, 0);
  f.raw.close();
});

test("cash refund is reflected in the cash session closing balance", async () => {
  const f = await fixture();
  await f.purchases.createPosted({ referenceNo: "P-CASH-RETURN",
    lines: [{ productId: f.product.id, quantityMilli: 2000, unitCostMinor: 500 }] });
  await f.cash.open("CASH-RETURN-SESSION", 5000);
  const sale = await f.sales.createPosted({ receiptNo: "S-CASH-RETURN", paidMinor: 2000, paymentMethod: "cash",
    lines: [{ productId: f.product.id, quantityMilli: 2000 }] });
  const item = await f.db.get<{ id: string }>("SELECT id FROM sale_items WHERE sale_id=?", [sale.id]);
  assert.ok(item?.id);
  await f.salesReturns.createPosted({ returnNo: "R-CASH-LEDGER", saleId: sale.id, refundMinor: 500,
    refundMethod: "cash", lines: [{ saleItemId: item.id, quantityMilli: 500 }] });
  const closed = await f.cash.close(6500);
  assert.equal(closed.expected_closing_minor, 6500);
  assert.equal(closed.difference_minor, 0);
  f.raw.close();
});


test("financial reports reconcile posted sales, returns, cost and expenses by date", async () => {
  const f = await fixture();
  await f.purchases.createPosted({ referenceNo: "P-REPORT",
    occurredAt: "2026-12-01T10:00:00.000Z",
    lines: [{ productId: f.product.id, quantityMilli: 4000, unitCostMinor: 500 }] });
  await f.cash.open("C-REPORT", 0);
  const sale = await f.sales.createPosted({ receiptNo: "S-REPORT", paidMinor: 2000,
    paymentMethod: "cash", occurredAt: "2026-12-10T10:00:00.000Z",
    lines: [{ productId: f.product.id, quantityMilli: 2000, unitPriceMinor: 1000 }] });
  const item = await f.db.get<{ id: string }>("SELECT id FROM sale_items WHERE sale_id=?", [sale.id]);
  assert.ok(item?.id);
  await f.salesReturns.createPosted({ returnNo: "R-REPORT", saleId: sale.id, refundMinor: 500,
    refundMethod: "cash", occurredAt: "2026-12-11T10:00:00.000Z",
    lines: [{ saleItemId: item.id, quantityMilli: 500, restock: true }] });
  await f.expenses.createPosted({ title: "Rent", category: "Office", amountMinor: 200,
    method: "cash", occurredAt: "2026-12-12T10:00:00.000Z" });

  const report = await f.reports.profitAndLoss("2026-12-10", "2026-12-12");
  assert.equal(report.salesMinor, 2000);
  assert.equal(report.salesReturnsMinor, 500);
  assert.equal(report.netSalesMinor, 1500);
  assert.equal(report.costOfGoodsSoldMinor, 750);
  assert.equal(report.grossProfitMinor, 750);
  assert.equal(report.operatingExpensesMinor, 200);
  assert.equal(report.netProfitMinor, 550);

  const inventory = await f.reports.inventoryValuation();
  assert.equal(inventory.length, 1);
  assert.equal(inventory[0].quantityMilli, 2500);
  assert.equal(inventory[0].averageCostMinor, 500);
  assert.equal(inventory[0].valueMinor, 1250);
  f.raw.close();
});

test("financial report rejects invalid date ranges and reports outstanding balances", async () => {
  const f = await fixture();
  await assert.rejects(f.reports.profitAndLoss("2026-12-20", "2026-12-01"), /valid report date range/);
  await f.purchases.createPosted({ referenceNo: "P-DEBT", supplierId: f.supplier.id, paidMinor: 200,
    paymentMethod: "bank_transfer", lines: [{ productId: f.product.id, quantityMilli: 1000, unitCostMinor: 500 }] });
  const sale = await f.sales.createPosted({ receiptNo: "S-DEBT", paidMinor: 300, paymentMethod: "bank_transfer",
    lines: [{ productId: f.product.id, quantityMilli: 1000, unitPriceMinor: 1000 }] });
  const balances = await f.reports.balances();
  assert.equal(balances.customerReceivablesMinor, 700);
  assert.equal(balances.supplierPayablesMinor, 300);
  f.raw.close();
});


test("individual party balances include opening amounts, unpaid sales, returns and supplier purchases", async () => {
  const f = await fixture();
  const customer = await f.parties.create("customer", { name: "Report Customer", openingBalanceMinor: 100 });
  const supplier = await f.parties.create("supplier", { name: "Report Supplier", openingBalanceMinor: 50 });
  await f.purchases.createPosted({ referenceNo: "P-PARTY", supplierId: supplier.id, paidMinor: 200,
    paymentMethod: "bank_transfer", lines: [{ productId: f.product.id, quantityMilli: 2000, unitCostMinor: 500 }] });
  const sale = await f.sales.createPosted({ receiptNo: "S-PARTY", customerId: customer.id,
    paidMinor: 300, paymentMethod: "bank_transfer",
    lines: [{ productId: f.product.id, quantityMilli: 1000, unitPriceMinor: 1000 }] });
  const item = await f.db.get<{ id: string }>("SELECT id FROM sale_items WHERE sale_id=?", [sale.id]);
  assert.ok(item?.id);
  await f.salesReturns.createPosted({ returnNo: "R-PARTY", saleId: sale.id, refundMinor: 0,
    lines: [{ saleItemId: item.id, quantityMilli: 200, restock: true }] });
  const report = await f.reports.partyBalances();
  const customerBalance = report.customers.find(p => p.partyId === customer.id);
  const supplierBalance = report.suppliers.find(p => p.partyId === supplier.id);
  assert.equal(customerBalance?.openingBalanceMinor, 100);
  assert.equal(customerBalance?.transactionBalanceMinor, 1000 - 300 - 200);
  assert.equal(customerBalance?.balanceMinor, 600);
  assert.equal(supplierBalance?.openingBalanceMinor, 50);
  assert.equal(supplierBalance?.transactionBalanceMinor, 1000 - 200);
  assert.equal(supplierBalance?.balanceMinor, 850);
  f.raw.close();
});
