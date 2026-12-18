import type { SqliteDatabase } from "./migration-runner";

export type ProfitLossReport = {
  salesMinor: number;
  salesReturnsMinor: number;
  netSalesMinor: number;
  costOfGoodsSoldMinor: number;
  grossProfitMinor: number;
  operatingExpensesMinor: number;
  netProfitMinor: number;
};
export type InventoryValuationRow = {
  productId: string;
  productName: string;
  unitName: string;
  quantityMilli: number;
  averageCostMinor: number;
  valueMinor: number;
};
export type BalanceSummary = {
  customerReceivablesMinor: number;
  supplierPayablesMinor: number;
};

function validateDateRange(from: string, to: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
      Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to)) || from > to) {
    throw new Error("Choose a valid report date range.");
  }
}

export class LocalReportRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async profitAndLoss(from: string, to: string): Promise<ProfitLossReport> {
    validateDateRange(from, to);
    const row = await this.db.get<{
      sales: number; returns: number; cogs: number; expenses: number;
    }>(
      `SELECT
        COALESCE(SUM(CASE WHEN a.code='4000' THEN jl.credit_minor-jl.debit_minor ELSE 0 END),0) AS sales,
        COALESCE(SUM(CASE WHEN a.code='4100' THEN jl.debit_minor-jl.credit_minor ELSE 0 END),0) AS returns,
        COALESCE(SUM(CASE WHEN a.code='5000' THEN jl.debit_minor-jl.credit_minor ELSE 0 END),0) AS cogs,
        COALESCE(SUM(CASE WHEN a.code='6100' THEN jl.debit_minor-jl.credit_minor ELSE 0 END),0) AS expenses
       FROM journal_lines jl
       JOIN journal_entries je ON je.id=jl.journal_entry_id
       JOIN accounts a ON a.id=jl.account_id
       WHERE je.status='posted' AND date(je.occurred_at) BETWEEN date(?) AND date(?)`,
      [from, to],
    );
    const sales = row?.sales ?? 0;
    const returns = row?.returns ?? 0;
    const cogs = row?.cogs ?? 0;
    const expenses = row?.expenses ?? 0;
    const netSales = sales - returns;
    const grossProfit = netSales - cogs;
    return {
      salesMinor: sales,
      salesReturnsMinor: returns,
      netSalesMinor: netSales,
      costOfGoodsSoldMinor: cogs,
      grossProfitMinor: grossProfit,
      operatingExpensesMinor: expenses,
      netProfitMinor: grossProfit - expenses,
    };
  }

  async inventoryValuation(): Promise<InventoryValuationRow[]> {
    const rows = await this.db.all<{
      id: string; name: string; unit_name: string; purchase_cost_minor: number; quantity_milli: number;
    }>(
      `SELECT p.id,p.name,p.unit_name,p.purchase_cost_minor,
        COALESCE(SUM(sm.quantity_delta_milli),0) AS quantity_milli
       FROM products p
       LEFT JOIN stock_movements sm ON sm.product_id=p.id
       GROUP BY p.id,p.name,p.unit_name,p.purchase_cost_minor
       HAVING COALESCE(SUM(sm.quantity_delta_milli),0) <> 0
       ORDER BY p.name COLLATE NOCASE`,
    );
    return rows.map(row => ({
      productId: row.id,
      productName: row.name,
      unitName: row.unit_name,
      quantityMilli: row.quantity_milli,
      averageCostMinor: row.purchase_cost_minor,
      valueMinor: Math.round(row.quantity_milli * row.purchase_cost_minor / 1000),
    }));
  }

  async balances(): Promise<BalanceSummary> {
    const row = await this.db.get<{ receivables: number; payables: number }>(
      `SELECT
        COALESCE(SUM(CASE WHEN a.code='1100' THEN jl.debit_minor-jl.credit_minor ELSE 0 END),0) AS receivables,
        COALESCE(SUM(CASE WHEN a.code='2000' THEN jl.credit_minor-jl.debit_minor ELSE 0 END),0) AS payables
       FROM journal_lines jl
       JOIN journal_entries je ON je.id=jl.journal_entry_id
       JOIN accounts a ON a.id=jl.account_id
       WHERE je.status='posted'`,
    );
    return {
      customerReceivablesMinor: row?.receivables ?? 0,
      supplierPayablesMinor: row?.payables ?? 0,
    };
  }
}
