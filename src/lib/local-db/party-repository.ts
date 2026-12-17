import type { SqliteDatabase } from "./migration-runner";

export type PartyKind = "customer" | "supplier";

export type LocalParty = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  opening_balance_minor: number;
  created_at: string;
  updated_at: string;
};

export type CreatePartyInput = {
  name: string;
  phone?: string | null;
  address?: string | null;
  openingBalanceMinor?: number;
};

function newId(): string {
  return globalThis.crypto.randomUUID();
}

function nowIso(): string {
  return new Date().toISOString();
}

export class LocalPartyRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async create(kind: PartyKind, input: CreatePartyInput): Promise<LocalParty> {
    const name = input.name.trim();
    const phone = input.phone?.trim() || null;
    const address = input.address?.trim() || null;
    const openingBalanceMinor = input.openingBalanceMinor ?? 0;
    if (!name) throw new Error("Name is required.");
    if (name.length > 160) throw new Error("Name cannot exceed 160 characters.");
    if (!Number.isSafeInteger(openingBalanceMinor)) {
      throw new Error("Opening balance must be a safe integer in currency minor units.");
    }

    // Table names cannot be SQL parameters. This value is restricted to the two
    // literal table names represented by PartyKind; all user values are bound.
    const table = kind === "customer" ? "customers" : "suppliers";
    const id = newId();
    const timestamp = nowIso();

    return this.db.transaction(async tx => {
      await tx.run(
        `INSERT INTO ${table}
         (id, name, phone, address, opening_balance_minor, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, name, phone, address, openingBalanceMinor, timestamp, timestamp],
      );
      await tx.run(
        `INSERT INTO audit_events
         (id, entity_type, entity_id, action, payload_json, occurred_at, actor)
         VALUES (?, ?, ?, 'created', ?, ?, 'owner')`,
        [
          newId(),
          kind,
          id,
          JSON.stringify({ name, phone, address, openingBalanceMinor }),
          timestamp,
        ],
      );
      const created = await tx.get<LocalParty>(
        `SELECT * FROM ${table} WHERE id = ?`,
        [id],
      );
      if (!created) throw new Error(`The ${kind} record could not be read after saving.`);
      return created;
    });
  }

  list(
    kind: PartyKind,
    search = "",
    limit = 100,
    offset = 0,
  ): Promise<LocalParty[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
      throw new Error("Page size must be between 1 and 500.");
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new Error("Offset must be a non-negative integer.");
    }
    const table = kind === "customer" ? "customers" : "suppliers";
    const term = `%${search.trim()}%`;
    return this.db.all<LocalParty>(
      `SELECT * FROM ${table}
       WHERE name LIKE ? OR phone LIKE ?
       ORDER BY name COLLATE NOCASE
       LIMIT ? OFFSET ?`,
      [term, term, limit, offset],
    );
  }
}
