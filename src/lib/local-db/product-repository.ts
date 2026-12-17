import type { SqliteDatabase, SqliteTransaction } from "./migration-runner";

export type LocalProduct = {
  id: string;
  sku: string | null;
  barcode: string | null;
  name: string;
  category_id: string | null;
  unit_name: string;
  sale_price_minor: number;
  purchase_cost_minor: number;
  reorder_level_milli: number;
  is_active: number;
  created_at: string;
  updated_at: string;
};

export type CreateProductInput = {
  name: string;
  sku?: string | null;
  barcode?: string | null;
  categoryId?: string | null;
  unitName?: string;
  salePriceMinor: number;
  purchaseCostMinor?: number;
  reorderLevelMilli?: number;
};

export type StockBalance = {
  productId: string;
  quantityMilli: number;
};

function requireNonNegativeInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative safe integer.`);
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  return globalThis.crypto.randomUUID();
}

export class LocalProductRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async create(input: CreateProductInput): Promise<LocalProduct> {
    const name = input.name.trim();
    if (!name) throw new Error("Product name is required.");
    requireNonNegativeInteger(input.salePriceMinor, "Sale price");
    const purchaseCostMinor = input.purchaseCostMinor ?? 0;
    const reorderLevelMilli = input.reorderLevelMilli ?? 0;
    requireNonNegativeInteger(purchaseCostMinor, "Purchase cost");
    requireNonNegativeInteger(reorderLevelMilli, "Reorder level");

    const id = newId();
    const timestamp = nowIso();
    return this.db.transaction(async tx => {
      await tx.run(
        `INSERT INTO products (
          id, sku, barcode, name, category_id, unit_name,
          sale_price_minor, purchase_cost_minor, reorder_level_milli,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.sku?.trim() || null,
          input.barcode?.trim() || null,
          name,
          input.categoryId ?? null,
          input.unitName?.trim() || "piece",
          input.salePriceMinor,
          purchaseCostMinor,
          reorderLevelMilli,
          timestamp,
          timestamp,
        ],
      );
      await tx.run(
        `INSERT INTO audit_events
          (id, entity_type, entity_id, action, payload_json, occurred_at, actor)
         VALUES (?, 'product', ?, 'created', ?, ?, 'owner')`,
        [
          newId(),
          id,
          JSON.stringify({
            name,
            sku: input.sku?.trim() || null,
            barcode: input.barcode?.trim() || null,
            categoryId: input.categoryId ?? null,
            salePriceMinor: input.salePriceMinor,
            purchaseCostMinor,
          }),
          timestamp,
        ],
      );
      const product = await tx.get<LocalProduct>(
        "SELECT * FROM products WHERE id = ?",
        [id],
      );
      if (!product) throw new Error("Product was inserted but could not be read back.");
      return product;
    });
  }

  list(search = "", limit = 100, offset = 0): Promise<LocalProduct[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
      throw new Error("Product page size must be between 1 and 500.");
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new Error("Product offset must be a non-negative integer.");
    }
    const term = `%${search.trim()}%`;
    return this.db.all<LocalProduct>(
      `SELECT * FROM products
       WHERE is_active = 1 AND (name LIKE ? OR sku LIKE ? OR barcode LIKE ?)
       ORDER BY name COLLATE NOCASE
       LIMIT ? OFFSET ?`,
      [term, term, term, limit, offset],
    );
  }

  async stockBalance(productId: string): Promise<StockBalance> {
    const row = await this.db.get<{ quantity_milli: number }>(
      "SELECT COALESCE(SUM(quantity_delta_milli), 0) AS quantity_milli FROM stock_movements WHERE product_id = ?",
      [productId],
    );
    if (!row) throw new Error("Could not calculate stock balance.");
    return { productId, quantityMilli: row.quantity_milli };
  }

  async adjustStock(
    productId: string,
    quantityDeltaMilli: number,
    reason: string,
  ): Promise<StockBalance> {
    if (!Number.isSafeInteger(quantityDeltaMilli) || quantityDeltaMilli === 0) {
      throw new Error("Stock adjustment must be a non-zero safe integer in milli-units.");
    }
    const explanation = reason.trim();
    if (!explanation) throw new Error("A reason is required for stock adjustment.");

    const result = await this.db.transaction(async tx => {
      const product = await tx.get<{ id: string }>(
        "SELECT id FROM products WHERE id = ? AND is_active = 1",
        [productId],
      );
      if (!product) throw new Error("Product was not found or is inactive.");

      const current = await tx.get<{ quantity_milli: number }>(
        "SELECT COALESCE(SUM(quantity_delta_milli), 0) AS quantity_milli FROM stock_movements WHERE product_id = ?",
        [productId],
      );
      const next = (current?.quantity_milli ?? 0) + quantityDeltaMilli;
      if (!Number.isSafeInteger(next) || next < 0) {
        throw new Error("Stock adjustment cannot make the stock balance negative.");
      }

      const movementId = newId();
      const timestamp = nowIso();
      await tx.run(
        `INSERT INTO stock_movements
          (id, product_id, source_type, source_id, quantity_delta_milli, reason, occurred_at, created_at)
         VALUES (?, ?, 'adjustment', ?, ?, ?, ?, ?)`,
        [movementId, productId, movementId, quantityDeltaMilli, explanation, timestamp, timestamp],
      );
      await tx.run(
        `INSERT INTO audit_events
          (id, entity_type, entity_id, action, payload_json, occurred_at, actor)
         VALUES (?, 'product', ?, 'stock_adjusted', ?, ?, 'owner')`,
        [
          newId(),
          productId,
          JSON.stringify({ movementId, quantityDeltaMilli, reason: explanation }),
          timestamp,
        ],
      );
      return { productId, quantityMilli: next };
    });
    return result;
  }
}

export function withLocalTransaction<T>(
  db: SqliteDatabase,
  work: (tx: SqliteTransaction) => Promise<T>,
): Promise<T> {
  return db.transaction(work);
}
