import type { SqliteDatabase } from "./migration-runner";

export type LocalBusinessProfile = {
  id: string;
  business_name: string;
  base_currency: string;
  currency_exponent: number;
  timezone: string;
  created_at: string;
  updated_at: string;
};

export type SaveBusinessProfileInput = {
  businessName: string;
  baseCurrency?: string;
  currencyExponent?: number;
  timezone?: string;
};

export type LocalCategory = {
  id: string;
  name: string;
  parent_id: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
};

function newId(): string {
  return globalThis.crypto.randomUUID();
}

function nowIso(): string {
  return new Date().toISOString();
}

export class LocalWorkspaceRepository {
  constructor(private readonly db: SqliteDatabase) {}

  getBusinessProfile(): Promise<LocalBusinessProfile | undefined> {
    return this.db.get<LocalBusinessProfile>(
      "SELECT * FROM business_profile ORDER BY created_at LIMIT 1",
    );
  }

  async saveBusinessProfile(input: SaveBusinessProfileInput): Promise<LocalBusinessProfile> {
    const businessName = input.businessName.trim();
    const baseCurrency = (input.baseCurrency ?? "AFN").trim().toUpperCase();
    const currencyExponent = input.currencyExponent ?? 2;
    const timezone = (input.timezone ?? "Asia/Kabul").trim();

    if (!businessName) throw new Error("Business name is required.");
    if (!/^[A-Z]{3}$/.test(baseCurrency)) {
      throw new Error("Base currency must be a three-letter currency code.");
    }
    if (!Number.isInteger(currencyExponent) || currencyExponent < 0 || currencyExponent > 4) {
      throw new Error("Currency exponent must be an integer between 0 and 4.");
    }
    if (!timezone) throw new Error("Business timezone is required.");

    return this.db.transaction(async tx => {
      const existing = await tx.get<LocalBusinessProfile>(
        "SELECT * FROM business_profile ORDER BY created_at LIMIT 1",
      );
      const timestamp = nowIso();
      if (existing) {
        await tx.run(
          `UPDATE business_profile
           SET business_name = ?, base_currency = ?, currency_exponent = ?,
               timezone = ?, updated_at = ?
           WHERE id = ?`,
          [businessName, baseCurrency, currencyExponent, timezone, timestamp, existing.id],
        );
        await tx.run(
          `INSERT INTO audit_events
           (id, entity_type, entity_id, action, payload_json, occurred_at, actor)
           VALUES (?, 'business_profile', ?, 'updated', ?, ?, 'owner')`,
          [newId(), existing.id, JSON.stringify({ businessName, baseCurrency, currencyExponent, timezone }), timestamp],
        );
        const updated = await tx.get<LocalBusinessProfile>(
          "SELECT * FROM business_profile WHERE id = ?",
          [existing.id],
        );
        if (!updated) throw new Error("Business profile update could not be verified.");
        return updated;
      }

      const id = newId();
      await tx.run(
        `INSERT INTO business_profile
         (id, business_name, base_currency, currency_exponent, timezone, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, businessName, baseCurrency, currencyExponent, timezone, timestamp, timestamp],
      );
      await tx.run(
        `INSERT INTO audit_events
         (id, entity_type, entity_id, action, payload_json, occurred_at, actor)
         VALUES (?, 'business_profile', ?, 'created', ?, ?, 'owner')`,
        [newId(), id, JSON.stringify({ businessName, baseCurrency, currencyExponent, timezone }), timestamp],
      );
      const created = await tx.get<LocalBusinessProfile>(
        "SELECT * FROM business_profile WHERE id = ?",
        [id],
      );
      if (!created) throw new Error("Business profile was saved but could not be read back.");
      return created;
    });
  }

  async createCategory(nameInput: string, parentId: string | null = null): Promise<LocalCategory> {
    const name = nameInput.trim();
    if (!name) throw new Error("Category name is required.");
    if (name.length > 100) throw new Error("Category name cannot exceed 100 characters.");

    return this.db.transaction(async tx => {
      if (parentId) {
        const parent = await tx.get<{ id: string }>(
          "SELECT id FROM categories WHERE id = ? AND is_active = 1",
          [parentId],
        );
        if (!parent) throw new Error("Parent category was not found or is inactive.");
      }
      const duplicate = await tx.get<{ id: string }>(
        "SELECT id FROM categories WHERE parent_id IS ? AND name = ? COLLATE NOCASE AND is_active = 1",
        [parentId, name],
      );
      if (duplicate) throw new Error("An active category with this name already exists at this level.");

      const id = newId();
      const timestamp = nowIso();
      await tx.run(
        `INSERT INTO categories (id, name, parent_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [id, name, parentId, timestamp, timestamp],
      );
      await tx.run(
        `INSERT INTO audit_events
         (id, entity_type, entity_id, action, payload_json, occurred_at, actor)
         VALUES (?, 'category', ?, 'created', ?, ?, 'owner')`,
        [newId(), id, JSON.stringify({ name, parentId }), timestamp],
      );
      const created = await tx.get<LocalCategory>(
        "SELECT * FROM categories WHERE id = ?",
        [id],
      );
      if (!created) throw new Error("Category was created but could not be read back.");
      return created;
    });
  }

  listCategories(includeInactive = false): Promise<LocalCategory[]> {
    return this.db.all<LocalCategory>(
      `SELECT * FROM categories
       ${includeInactive ? "" : "WHERE is_active = 1"}
       ORDER BY name COLLATE NOCASE`,
    );
  }
}
