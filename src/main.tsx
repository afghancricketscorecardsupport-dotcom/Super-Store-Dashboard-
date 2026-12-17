import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { migrateLocalDatabase } from "./lib/local-db/migration-runner";
import { TauriSqliteDatabase } from "./lib/local-db/tauri-sqlite-database";

async function bootstrap(): Promise<void> {
  if (isTauri()) {
    // The native worker owns the app-private SQLite connection and enables
    // foreign keys before the UI is allowed to access local repositories.
    const database = new TauriSqliteDatabase(invoke);
    await migrateLocalDatabase(database);
  }

  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode><App /></React.StrictMode>,
  );
}

void bootstrap().catch((error: unknown) => {
  const root = document.getElementById("root");
  if (root) {
    const message = error instanceof Error ? error.message : "Unknown local database startup error.";
    root.textContent = `Super Store could not safely initialize its local database. No business screen was opened. Details: ${message}`;
  }
});
