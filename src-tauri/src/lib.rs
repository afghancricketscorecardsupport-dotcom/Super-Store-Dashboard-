use serde::Serialize;
use std::{fs, path::PathBuf, sync::Mutex};
use super_store_sqlite_worker::SqliteWorker;
use tauri::{Manager, State};

struct DesktopState {
    database_path: PathBuf,
    worker: Mutex<SqliteWorker>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StorageStatus {
    ready: bool,
    storage: &'static str,
    database_file: &'static str,
    schema_migrations_applied: bool,
}

#[tauri::command]
fn desktop_storage_status(state: State<'_, DesktopState>) -> StorageStatus {
    StorageStatus {
        ready: state.database_path.exists(),
        storage: "app-private-local-sqlite",
        database_file: "super-store.sqlite3",
        schema_migrations_applied: false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            fs::create_dir_all(&app_data_dir)?;
            let database_path = app_data_dir.join("super-store.sqlite3");
            let worker = SqliteWorker::open(&database_path)
                .map_err(|error| std::io::Error::other(error.to_string()))?;
            app.manage(DesktopState {
                database_path,
                worker: Mutex::new(worker),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![desktop_storage_status])
        .run(tauri::generate_context!())
        .expect("error while running Super Store desktop application");
}
