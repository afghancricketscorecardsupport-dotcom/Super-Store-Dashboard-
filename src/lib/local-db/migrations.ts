import coreV1 from "../../../desktop/database/migrations/0001_local_core.sql?raw";
import accountingV2 from "../../../desktop/database/migrations/0002_accounting_returns_cash.sql?raw";

export type SqlMigration = {
  version: number;
  name: string;
  sql: string;
};

export const LOCAL_MIGRATIONS: readonly SqlMigration[] = [
  { version: 1, name: "local_core", sql: coreV1 },
  { version: 2, name: "accounting_returns_cash", sql: accountingV2 },
] as const;
