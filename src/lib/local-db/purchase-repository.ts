import type { SqliteDatabase } from "./migration-runner";

export type PurchaseLineInput = {
  productId: string;
  quantityMilli: number;
  unitCostMinor: number;
};

export type CreatePurchaseInput = {
  referenceNo: string;
  supplierId?: string | null;
  discountMinor?: number;
  paidMinor?: number;
  paymentMethod?: string;
  note?: string | null;
  occurredAt?: string;
  lines: PurchaseLineInput[];
};

export type LocalPurchase = {
  id: string;
  reference_no: string;
  supplier_id: string | null;
  status: "posted";
  subtotal_minor: number;
  discount_minor: number;
  total_minor: number;
  paid_minor: number;
  occurred_at: string;
  note: string | null;
  created_at: string;
  updated_at: string;
};

function id(): string { return globalThis.crypto.randomUUID(); }
function now(): string { return new Date().toISOString(); }
function nonNegative(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${label} must be a non-negative safe integer.`);
}

export class LocalPurchaseRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async createPosted(input: CreatePurchaseInput): Promise<LocalPurchase> {
    const referenceNo = input.referenceNo.trim();
    if (!referenceNo || referenceNo.length > 80) throw new Error("A purchase reference (up to 80 characters) is required.");
    if (!Array.isArray(input.lines) || input.lines.length === 0 || input.lines.length > 500) {
      throw new Error("A purchase must contain between 1 and 500 lines.");
    }
    const discount = input.discountMinor ?? 0;
    const paid = input.paidMinor ?? 0;
    nonNegative(discount, "Discount");
    nonNegative(paid, "Paid amount");
    const normalized = input.lines.map(line => {
      if (!line.productId.trim()) throw new Error("Every purchase line needs a product.");
      if (!Number.isSafeInteger(line.quantityMilli) || line.quantityMilli <= 0) throw new Error("Purchase quantities must be positive milli-units.");
      nonNegative(line.unitCostMinor, "Unit cost");
      const lineTotal = Math.round(line.quantityMilli * line.unitCostMinor / 1000);
      if (!Number.isSafeInteger(lineTotal)) throw new Error("Purchase line total is outside the supported range.");
      return { ...line, lineTotal };
    });
    const subtotal = normalized.reduce((sum, line) => sum + line.lineTotal, 0);
    if (!Number.isSafeInteger(subtotal)) throw new Error("Purchase subtotal is outside the supported range.");
    if (discount > subtotal) throw new Error("Discount cannot exceed the purchase subtotal.");
    const total = subtotal - discount;
    if (total <= 0) throw new Error("Purchase total must be greater than zero.");
    if (paid > total) throw new Error("Paid amount cannot exceed the purchase total.");
    if (paid > 0 && !input.paymentMethod?.trim()) throw new Error("Choose a payment method when recording a payment.");

    const purchaseId = id();
    const timestamp = now();
    const occurredAt = input.occurredAt ?? timestamp;
    const note = input.note?.trim() || null;

    return this.db.transaction(async tx => {
      if (input.supplierId) {
        const supplier = await tx.get<{ id: string }>("SELECT id FROM suppliers WHERE id = ?", [input.supplierId]);
        if (!supplier) throw new Error("Selected supplier was not found.");
      }

      const accountDefinitions = [
        ["1200", "Inventory", "asset"],
        ["1000", "Cash and cash equivalents", "asset"],
        ["2000", "Accounts payable", "liability"],
      ] as const;
      for (const [code, name, type] of accountDefinitions) {
        await tx.run(
          `INSERT OR IGNORE INTO accounts (id, code, name, account_type, is_system, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`,
          [`system-account-${code}`, code, name, type, timestamp, timestamp],
        );
      }
      const accounts = await tx.all<{ id: string; code: string; account_type: string }>(
        "SELECT id, code, account_type FROM accounts WHERE code IN ('1200','1000','2000')",
      );
      const accountId = new Map(accounts.map(account => [account.code, account.id]));
      const inventoryAccount = accountId.get("1200");
      const cashAccount = accountId.get("1000");
      const payableAccount = accountId.get("2000");
      if (!inventoryAccount || !cashAccount || !payableAccount) throw new Error("Required purchase accounts could not be initialized.");
      const accountTypes = new Map(accounts.map(account => [account.code, account.account_type]));
      if (accountTypes.get("1200") !== "asset" || accountTypes.get("1000") !== "asset" || accountTypes.get("2000") !== "liability") {
        throw new Error("The existing chart of accounts uses incompatible types for purchase system accounts.");
      }

      await tx.run(
        `INSERT INTO purchases
         (id, reference_no, supplier_id, status, subtotal_minor, discount_minor, total_minor, paid_minor, occurred_at, note, created_at, updated_at)
         VALUES (?, ?, ?, 'posted', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [purchaseId, referenceNo, input.supplierId ?? null, subtotal, discount, total, paid, occurredAt, note, timestamp, timestamp],
      );

      for (const line of normalized) {
        const product = await tx.get<{ id: string; name: string; purchase_cost_minor: number }>(
          "SELECT id, name, purchase_cost_minor FROM products WHERE id = ? AND is_active = 1",
          [line.productId],
        );
        if (!product) throw new Error("A selected product was not found or is inactive.");
        const lineId = id();
        await tx.run(
          `INSERT INTO purchase_items
           (id, purchase_id, product_id, product_name_snapshot, quantity_milli, unit_cost_minor, line_total_minor)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [lineId, purchaseId, product.id, product.name, line.quantityMilli, line.unitCostMinor, line.lineTotal],
        );
        const movementId = id();
        await tx.run(
          `INSERT INTO stock_movements
           (id, product_id, source_type, source_id, quantity_delta_milli, unit_cost_minor_snapshot, reason, occurred_at, created_at)
           VALUES (?, ?, 'purchase', ?, ?, ?, ?, ?, ?)`,
          [movementId, product.id, purchaseId, line.quantityMilli, line.unitCostMinor, `Purchase ${referenceNo}`, occurredAt, timestamp],
        );
        const previousStock = await tx.get<{ quantity_milli: number }>(
          "SELECT COALESCE(SUM(quantity_delta_milli),0) AS quantity_milli FROM stock_movements WHERE product_id = ? AND id <> ?",
          [product.id, movementId],
        );
        const previousQuantity = previousStock?.quantity_milli ?? 0;
        const nextQuantity = previousQuantity + line.quantityMilli;
        if (nextQuantity <= 0 || !Number.isSafeInteger(nextQuantity)) throw new Error("Purchase would produce an invalid stock balance.");
        const weightedCost = Math.round(
          (previousQuantity * product.purchase_cost_minor + line.quantityMilli * line.unitCostMinor) / nextQuantity,
        );
        if (!Number.isSafeInteger(weightedCost) || weightedCost < 0) throw new Error("Weighted purchase cost is outside the supported range.");
        await tx.run("UPDATE products SET purchase_cost_minor = ?, updated_at = ? WHERE id = ?", [weightedCost, timestamp, product.id]);
      }

      if (paid > 0) {
        const paymentId = id();
        await tx.run(
          `INSERT INTO payments
           (id, direction, party_type, party_id, source_type, source_id, amount_minor, method, occurred_at, created_at)
           VALUES (?, 'out', 'supplier', ?, 'purchase', ?, ?, ?, ?, ?)`,
          [paymentId, input.supplierId ?? null, purchaseId, paid, input.paymentMethod!.trim(), occurredAt, timestamp],
        );
        if (input.paymentMethod!.trim().toLowerCase() === "cash") {
          const session = await tx.get<{ id: string }>("SELECT id FROM cash_sessions WHERE status = 'open' LIMIT 1");
          if (!session) {
            throw new Error("Open a cash register session before recording a cash purchase payment.");
          }
          await tx.run(
            `INSERT INTO cash_session_entries
             (id, session_id, payment_id, entry_type, direction, amount_minor, reference_type, reference_id, occurred_at, created_at)
             VALUES (?, ?, ?, 'supplier_payment', 'out', ?, 'purchase', ?, ?, ?)`,
            [id(), session.id, paymentId, paid, purchaseId, occurredAt, timestamp],
          );
        }
      }

      const journalId = id();
      await tx.run(
        `INSERT INTO journal_entries
         (id, entry_no, source_type, source_id, status, description, occurred_at, posted_at, created_at, updated_at)
         VALUES (?, ?, 'purchase', ?, 'draft', ?, ?, ?, ?, ?)`,
        [journalId, `PUR-${referenceNo}`, purchaseId, `Purchase ${referenceNo}`, occurredAt, timestamp, timestamp, timestamp],
      );
      if (total > 0) {
        await tx.run(
          "INSERT INTO journal_lines (id, journal_entry_id, account_id, debit_minor, credit_minor, memo) VALUES (?, ?, ?, ?, 0, ?)",
          [id(), journalId, inventoryAccount, total, "Inventory received"],
        );
        if (paid > 0) {
          await tx.run(
            "INSERT INTO journal_lines (id, journal_entry_id, account_id, debit_minor, credit_minor, memo) VALUES (?, ?, ?, 0, ?, ?)",
            [id(), journalId, cashAccount, paid, "Supplier payment"],
          );
        }
        if (total - paid > 0) {
          await tx.run(
            "INSERT INTO journal_lines (id, journal_entry_id, account_id, debit_minor, credit_minor, memo) VALUES (?, ?, ?, 0, ?, ?)",
            [id(), journalId, payableAccount, total - paid, "Supplier payable"],
          );
        }
      }
      const journalTotals = await tx.get<{ debits: number; credits: number; line_count: number }>(
        "SELECT COALESCE(SUM(debit_minor),0) AS debits, COALESCE(SUM(credit_minor),0) AS credits, COUNT(*) AS line_count FROM journal_lines WHERE journal_entry_id = ?",
        [journalId],
      );
      if (total > 0 && (!journalTotals || journalTotals.debits !== journalTotals.credits || journalTotals.line_count < 2)) {
        throw new Error("Purchase journal is not balanced; the purchase was rolled back.");
      }
      await tx.run("UPDATE journal_entries SET status = 'posted', posted_at = ?, updated_at = ? WHERE id = ?", [timestamp, timestamp, journalId]);

      await tx.run(
        `INSERT INTO audit_events (id, entity_type, entity_id, action, payload_json, occurred_at, actor)
         VALUES (?, 'purchase', ?, 'posted', ?, ?, 'owner')`,
        [id(), purchaseId, JSON.stringify({ referenceNo, subtotalMinor: subtotal, discountMinor: discount, totalMinor: total, paidMinor: paid, lineCount: normalized.length }), timestamp],
      );
      await tx.run(
        `INSERT INTO sync_outbox (operation_id, entity_type, entity_id, operation_type, payload_json, created_at)
         VALUES (?, 'purchase', ?, 'purchase.posted', ?, ?)`,
        [id(), purchaseId, JSON.stringify({ purchaseId, referenceNo, supplierId: input.supplierId ?? null, subtotalMinor: subtotal, discountMinor: discount, totalMinor: total, paidMinor: paid, paymentMethod: paid > 0 ? input.paymentMethod!.trim() : null, occurredAt, note, lines: normalized.map(line => ({ productId: line.productId, quantityMilli: line.quantityMilli, unitCostMinor: line.unitCostMinor, lineTotalMinor: line.lineTotal })) }), timestamp],
      );
      const purchase = await tx.get<LocalPurchase>("SELECT * FROM purchases WHERE id = ?", [purchaseId]);
      if (!purchase) throw new Error("Purchase was posted but could not be read back.");
      return purchase;
    });
  }

  list(limit = 100, offset = 0): Promise<LocalPurchase[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw new Error("Purchase page size must be between 1 and 500.");
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Purchase offset must be non-negative.");
    return this.db.all<LocalPurchase>(
      "SELECT * FROM purchases ORDER BY occurred_at DESC, created_at DESC LIMIT ? OFFSET ?",
      [limit, offset],
    );
  }
}
