# Super Store Client Direction

The product is no longer a browser-based dashboard or customer-facing website.

## Target deliverables
- Windows: installable desktop application (Tauri 2 + React + TypeScript), backed by a local SQLite database.
- Android: installable Android application (React Native), backed by a local SQLite database.
- Both clients must provide core point-of-sale, inventory, purchasing, customers, suppliers, cash register, expenses, accounting, returns, and reporting while offline.

## Development rules
- Do not ship or deploy this repository as a public website.
- Reuse UI/domain components where practical inside the Windows desktop shell; a Vite development server is only a build-time tool, not a product deliverable.
- Keep local persistence independent from the online API.
- Online API calls are optional and limited to sync, encrypted backup/restore, licensing/subscription validation, and updates.
- Offline transactions must be durable, idempotent, and safe to sync later.
- Do not assume an always-on internet connection.

## Current status
The existing React/Vite dashboard is an early UI prototype, not a completed desktop app. It must be adapted into a Tauri desktop application and must not be represented as a shipped website. Android is a separate native client and is not yet implemented here.
