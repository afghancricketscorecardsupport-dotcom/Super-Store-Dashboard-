import { invoke, isTauri } from "@tauri-apps/api/core";

export type DesktopStorageStatus = {
  ready: boolean;
  storage: "app-private-local-sqlite";
  databaseFile: string;
  schemaMigrationsApplied: boolean;
};

/**
 * Reports the native desktop storage bootstrap state.
 * This does not run migrations or enable repositories; those are gated on
 * the complete, tested SQLite IPC bridge.
 */
export async function getDesktopStorageStatus(): Promise<DesktopStorageStatus | null> {
  if (!isTauri()) return null;
  return invoke<DesktopStorageStatus>("desktop_storage_status");
}
