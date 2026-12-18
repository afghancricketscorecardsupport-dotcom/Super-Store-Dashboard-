import { invoke, isTauri } from "@tauri-apps/api/core";
import { TauriSqliteDatabase } from "./tauri-sqlite-database";
import { LocalProductRepository } from "./product-repository";
import { LocalPartyRepository } from "./party-repository";
import { LocalWorkspaceRepository } from "./workspace-repository";
import { LocalPurchaseRepository } from "./purchase-repository";
import { LocalSalesRepository } from "./sales-repository";
import { LocalCashRepository } from "./cash-repository";
import { LocalExpenseRepository } from "./expense-repository";
import { LocalSalesReturnRepository } from "./sales-return-repository";
import { LocalReportRepository } from "./report-repository";
import type { SqliteDatabase } from "./migration-runner";

export type LocalStore = {
  database: SqliteDatabase;
  products: LocalProductRepository;
  parties: LocalPartyRepository;
  workspace: LocalWorkspaceRepository;
  purchases: LocalPurchaseRepository;
  sales: LocalSalesRepository;
  cash: LocalCashRepository;
  expenses: LocalExpenseRepository;
  salesReturns: LocalSalesReturnRepository;
  reports: LocalReportRepository;
};

let storePromise: Promise<LocalStore> | undefined;

/**
 * Returns the app-private SQLite repositories on the native desktop runtime.
 * Browser mode deliberately has no fallback to the remote API or browser storage.
 * Startup migrations are completed by src/main.tsx before React is mounted.
 */
export function getLocalStore(): Promise<LocalStore> {
  if (!isTauri()) {
    return Promise.reject(
      new Error("Local business data is available only in the installed desktop application."),
    );
  }

  if (!storePromise) {
    const database = new TauriSqliteDatabase(invoke);
    storePromise = Promise.resolve({
      database,
      products: new LocalProductRepository(database),
      parties: new LocalPartyRepository(database),
      workspace: new LocalWorkspaceRepository(database),
      purchases: new LocalPurchaseRepository(database),
      sales: new LocalSalesRepository(database),
      cash: new LocalCashRepository(database),
      expenses: new LocalExpenseRepository(database),
      salesReturns: new LocalSalesReturnRepository(database),
      reports: new LocalReportRepository(database),
    }).catch(error => {
      storePromise = undefined;
      throw error;
    });
  }

  return storePromise;
}
