# Super Store Client Direction

Super Store is an offline-first product delivered only as installed applications. It is not a public website.

## Target deliverables
- Windows: installable desktop application (Tauri 2 + React + TypeScript), using a local SQLite database in the computer's private application data directory.
- Android: installable Android application (React Native), using a local SQLite database in the phone's private internal app storage.
- Both clients must provide core point-of-sale, inventory, purchasing, customers, suppliers, cash register, expenses, accounting, returns, and reporting while offline.

## Local-first and optional online backup
- Each computer and each phone stores and uses its own local database. Core business operations always use that local database.
- An online database/cloud backup service is optional and owner-controlled. It is not required to install, start, or use the app.
- When enabled and internet is available, the app creates a consistent encrypted backup snapshot and uploads it to the owner's protected cloud backup space.
- The cloud database stores backup metadata and recovery records; it is not the live operational database. The local SQLite database remains the source of truth for day-to-day work.
- If the owner disables cloud backup, loses internet, or the online service is unavailable, local work continues without interruption.
- Provide manual local export/import as an alternative. Restore must verify, decrypt and validate the backup before replacing local data.
- Cloud backup snapshots do not automatically synchronize simultaneous changes between multiple devices. Multi-device live sync is a separate optional feature requiring explicit conflict handling.

## Development rules
- Do not ship or deploy this repository as a public website.
- Reuse UI/domain components where practical inside the Windows desktop shell; a Vite development server is only a build-time tool, not a product deliverable.
- Keep local persistence independent from the online API.
- Never upload plaintext business databases or store encryption keys on the backup server.
- Show honest backup status and timestamps; never report success until durable server confirmation.
- Offline transactions must be durable, immutable once posted, and safe to back up or sync later.
- Do not assume an always-on internet connection.

## Current status
The existing React/Vite dashboard is an early UI prototype, not a completed desktop app. It must be adapted into a Tauri desktop application and must not be represented as a shipped website. Android is a separate native client and is not yet implemented here. Local SQLite integration and cloud backup/restore are not yet implemented.
