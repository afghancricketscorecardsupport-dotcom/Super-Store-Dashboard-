use rusqlite::types::Value as SqlValue;
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use std::{collections::HashMap, fs, path::PathBuf, sync::Mutex};
use super_store_sqlite_worker::{RunResult, SqliteWorker, Transaction};
use tauri::{Manager, State};

struct DesktopState {
    database_path: PathBuf,
    worker: SqliteWorker,
    transactions: Mutex<HashMap<String, Transaction>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StorageStatus {
    ready: bool,
    storage: &'static str,
    database_file: &'static str,
    schema_migrations_applied: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TransactionToken {
    token: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct IpcRunResult {
    changes: usize,
    last_insert_rowid: i64,
}

impl From<RunResult> for IpcRunResult {
    fn from(value: RunResult) -> Self {
        Self { changes: value.changes, last_insert_rowid: value.last_insert_rowid }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SqlRequest {
    sql: String,
    #[serde(default)]
    params: Vec<JsonValue>,
    transaction_token: Option<String>,
}

fn db_error(error: impl std::fmt::Display) -> String {
    // Worker errors intentionally omit bound parameter values and local paths.
    error.to_string()
}

fn sqlite_params(values: Vec<JsonValue>) -> Result<Vec<SqlValue>, String> {
    values.into_iter().map(|value| match value {
        JsonValue::Null => Ok(SqlValue::Null),
        JsonValue::Bool(value) => Ok(SqlValue::Integer(i64::from(value))),
        JsonValue::Number(value) => {
            if let Some(integer) = value.as_i64() { Ok(SqlValue::Integer(integer)) }
            else if let Some(real) = value.as_f64() {
                if real.is_finite() { Ok(SqlValue::Real(real)) }
                else { Err("Non-finite SQLite numeric parameter.".into()) }
            } else { Err("Unsupported numeric SQLite parameter.".into()) }
        }
        JsonValue::String(value) => Ok(SqlValue::Text(value)),
        JsonValue::Array(_) | JsonValue::Object(_) =>
            Err("SQLite parameters must be null, boolean, number, or string; encode blobs in a dedicated API.".into()),
    }).collect()
}

fn with_transaction<T>(
    state: &DesktopState,
    token: Option<&str>,
    operation: impl FnOnce(&Transaction) -> Result<T, super_store_sqlite_worker::WorkerError>,
) -> Result<T, String> {
    match token {
        Some(token) => {
            let transactions = state.transactions.lock().map_err(|_| "Transaction registry unavailable.")?;
            let transaction = transactions.get(token).ok_or("Invalid or expired SQLite transaction token.")?;
            operation(transaction).map_err(db_error)
        }
        None => Err("This SQLite operation requires a transaction token.".into()),
    }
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

#[tauri::command]
fn sqlite_begin_transaction(state: State<'_, DesktopState>) -> Result<TransactionToken, String> {
    let transaction = state.worker.begin().map_err(db_error)?;
    let token = transaction.token().map_err(db_error)?;
    let mut transactions = state.transactions.lock().map_err(|_| "Transaction registry unavailable.")?;
    if transactions.insert(token.clone(), transaction).is_some() {
        return Err("Unexpected duplicate transaction token.".into());
    }
    Ok(TransactionToken { token })
}

#[tauri::command]
fn sqlite_commit_transaction(transaction_token: String, state: State<'_, DesktopState>) -> Result<(), String> {
    let mut transactions = state.transactions.lock().map_err(|_| "Transaction registry unavailable.")?;
    let mut transaction = transactions.remove(&transaction_token)
        .ok_or("Invalid or expired SQLite transaction token.")?;
    transaction.commit().map_err(db_error)
}

#[tauri::command]
fn sqlite_rollback_transaction(transaction_token: String, state: State<'_, DesktopState>) -> Result<(), String> {
    let mut transactions = state.transactions.lock().map_err(|_| "Transaction registry unavailable.")?;
    let mut transaction = transactions.remove(&transaction_token)
        .ok_or("Invalid or expired SQLite transaction token.")?;
    transaction.rollback().map_err(db_error)
}

#[tauri::command]
fn sqlite_exec(sql: String, transaction_token: Option<String>, state: State<'_, DesktopState>) -> Result<(), String> {
    // Batch SQL is reserved for bundled migrations and schema setup. Never pass
    // user-entered SQL to this command.
    match transaction_token {
        Some(token) => with_transaction(&state, Some(&token), |tx| tx.exec(sql)),
        None => state.worker.exec(sql).map_err(db_error),
    }
}

#[tauri::command]
fn sqlite_run(request: SqlRequest, state: State<'_, DesktopState>) -> Result<IpcRunResult, String> {
    let params = sqlite_params(request.params)?;
    let result = match request.transaction_token.as_deref() {
        Some(token) => with_transaction(&state, Some(token), |tx| tx.run(request.sql, params))?,
        None => state.worker.run(request.sql, params).map_err(db_error)?,
    };
    Ok(result.into())
}

#[tauri::command]
fn sqlite_get(request: SqlRequest, state: State<'_, DesktopState>) -> Result<Option<JsonValue>, String> {
    let params = sqlite_params(request.params)?;
    match request.transaction_token.as_deref() {
        Some(token) => with_transaction(&state, Some(token), |tx| tx.get(request.sql, params)),
        None => state.worker.get(request.sql, params).map_err(db_error),
    }
}

#[tauri::command]
fn sqlite_all(request: SqlRequest, state: State<'_, DesktopState>) -> Result<Vec<JsonValue>, String> {
    let params = sqlite_params(request.params)?;
    match request.transaction_token.as_deref() {
        Some(token) => with_transaction(&state, Some(token), |tx| tx.all(request.sql, params)),
        None => state.worker.all(request.sql, params).map_err(db_error),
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
                worker,
                transactions: Mutex::new(HashMap::new()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            desktop_storage_status,
            sqlite_begin_transaction,
            sqlite_commit_transaction,
            sqlite_rollback_transaction,
            sqlite_exec,
            sqlite_run,
            sqlite_get,
            sqlite_all
        ])
        .run(tauri::generate_context!())
        .expect("error while running Super Store desktop application");
}
