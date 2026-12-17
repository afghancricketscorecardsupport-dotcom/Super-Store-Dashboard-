use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use crossbeam_channel::{bounded, unbounded, Receiver, Sender};
use rusqlite::{params_from_iter, types::{Value as SqlValue, ValueRef}, Connection, Row};
use serde_json::{Map, Number, Value as JsonValue};
use std::{collections::HashSet, path::Path, thread, time::Duration};
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunResult { pub changes: usize, pub last_insert_rowid: i64 }
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorkerError { Sql(String), Busy, InvalidToken, WorkerStopped, DuplicateColumn(String), UnsupportedValue(String) }
impl std::fmt::Display for WorkerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { write!(f, "{self:?}") }
}
impl std::error::Error for WorkerError {}
impl From<rusqlite::Error> for WorkerError {
    fn from(e: rusqlite::Error) -> Self { Self::Sql(e.to_string()) }
}
enum Request {
    Exec(String, Option<String>, Sender<Result<(), WorkerError>>),
    Run(String, Vec<SqlValue>, Option<String>, Sender<Result<RunResult, WorkerError>>),
    Get(String, Vec<SqlValue>, Option<String>, Sender<Result<Option<JsonValue>, WorkerError>>),
    All(String, Vec<SqlValue>, Option<String>, Sender<Result<Vec<JsonValue>, WorkerError>>),
    ScalarI64(String, Vec<SqlValue>, Option<String>, Sender<Result<i64, WorkerError>>),
    Begin(Sender<Result<String, WorkerError>>),
    Commit(String, Sender<Result<(), WorkerError>>),
    Rollback(String, Sender<Result<(), WorkerError>>),
}
#[derive(Clone)]
pub struct SqliteWorker { tx: Sender<Request> }
impl SqliteWorker {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, WorkerError> {
        let path = path.as_ref().to_path_buf();
        let (tx, rx) = unbounded();
        let (ready_tx, ready_rx) = bounded(1);
        thread::Builder::new().name("super-store-sqlite".into()).spawn(move || {
            match Connection::open(path) {
                Err(e) => { let _ = ready_tx.send(Err(WorkerError::from(e))); }
                Ok(mut conn) => {
                    let init = conn.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")
                        .map_err(WorkerError::from)
                        .and_then(|_| {
                            let enabled: i64 = conn.query_row("PRAGMA foreign_keys", [], |r| r.get(0))?;
                            if enabled != 1 { Err(WorkerError::Sql("Foreign keys are disabled".into())) } else { Ok(()) }
                        });
                    let ok = init.is_ok();
                    let _ = ready_tx.send(init);
                    if ok { worker_loop(&mut conn, rx); }
                }
            }
        }).map_err(|e| WorkerError::Sql(e.to_string()))?;
        ready_rx.recv().map_err(|_| WorkerError::WorkerStopped)??;
        Ok(Self { tx })
    }
    fn ask<T>(&self, make: impl FnOnce(Sender<Result<T, WorkerError>>) -> Request) -> Result<T, WorkerError> {
        let (reply, rx) = bounded(1);
        self.tx.send(make(reply)).map_err(|_| WorkerError::WorkerStopped)?;
        rx.recv().map_err(|_| WorkerError::WorkerStopped)?
    }
    pub fn exec(&self, sql: impl Into<String>) -> Result<(), WorkerError> {
        self.ask(|r| Request::Exec(sql.into(), None, r))
    }
    pub fn run(&self, sql: impl Into<String>, params: Vec<SqlValue>) -> Result<RunResult, WorkerError> {
        self.ask(|r| Request::Run(sql.into(), params, None, r))
    }
    pub fn get(&self, sql: impl Into<String>, params: Vec<SqlValue>) -> Result<Option<JsonValue>, WorkerError> {
        self.ask(|r| Request::Get(sql.into(), params, None, r))
    }
    pub fn all(&self, sql: impl Into<String>, params: Vec<SqlValue>) -> Result<Vec<JsonValue>, WorkerError> {
        self.ask(|r| Request::All(sql.into(), params, None, r))
    }
    pub fn scalar_i64(&self, sql: impl Into<String>, params: Vec<SqlValue>) -> Result<i64, WorkerError> {
        self.ask(|r| Request::ScalarI64(sql.into(), params, None, r))
    }
    pub fn begin(&self) -> Result<Transaction, WorkerError> {
        let token = self.ask(Request::Begin)?;
        Ok(Transaction { worker: self.clone(), token: Some(token) })
    }
}
pub struct Transaction { worker: SqliteWorker, token: Option<String> }
impl Transaction {
    pub fn token(&self) -> Result<String, WorkerError> { self.token.clone().ok_or(WorkerError::InvalidToken) }
    pub fn exec(&self, sql: impl Into<String>) -> Result<(), WorkerError> {
        let token = self.token()?;
        self.worker.ask(|r| Request::Exec(sql.into(), Some(token), r))
    }
    pub fn run(&self, sql: impl Into<String>, params: Vec<SqlValue>) -> Result<RunResult, WorkerError> {
        let token = self.token()?;
        self.worker.ask(|r| Request::Run(sql.into(), params, Some(token), r))
    }
    pub fn get(&self, sql: impl Into<String>, params: Vec<SqlValue>) -> Result<Option<JsonValue>, WorkerError> {
        let token = self.token()?;
        self.worker.ask(|r| Request::Get(sql.into(), params, Some(token), r))
    }
    pub fn all(&self, sql: impl Into<String>, params: Vec<SqlValue>) -> Result<Vec<JsonValue>, WorkerError> {
        let token = self.token()?;
        self.worker.ask(|r| Request::All(sql.into(), params, Some(token), r))
    }
    pub fn commit(&mut self) -> Result<(), WorkerError> {
        let token = self.token()?;
        self.worker.ask(|r| Request::Commit(token, r))?;
        self.token = None; Ok(())
    }
    pub fn rollback(&mut self) -> Result<(), WorkerError> {
        let token = self.token()?;
        self.worker.ask(|r| Request::Rollback(token, r))?;
        self.token = None; Ok(())
    }
}
impl Drop for Transaction {
    fn drop(&mut self) {
        if let Some(token) = self.token.take() {
            let _ = self.worker.ask(|r| Request::Rollback(token, r));
        }
    }
}
fn authorize(active: &Option<String>, token: Option<&str>) -> Result<(), WorkerError> {
    match (active, token) {
        (None, None) => Ok(()),
        (Some(a), Some(b)) if a == b => Ok(()),
        (Some(_), _) => Err(WorkerError::Busy),
        (None, Some(_)) => Err(WorkerError::InvalidToken),
    }
}
fn row_to_json(row: &Row<'_>) -> Result<JsonValue, WorkerError> {
    let mut object = Map::new();
    let mut names = HashSet::new();
    for index in 0..row.as_ref().column_count() {
        let name = row.as_ref().column_name(index).map_err(WorkerError::from)?.to_owned();
        if !names.insert(name.clone()) { return Err(WorkerError::DuplicateColumn(name)); }
        let value = match row.get_ref(index)? {
            ValueRef::Null => JsonValue::Null,
            ValueRef::Integer(v) => JsonValue::Number(Number::from(v)),
            ValueRef::Real(v) => Number::from_f64(v).map(JsonValue::Number)
                .ok_or_else(|| WorkerError::UnsupportedValue("non-finite REAL cannot be represented as JSON".into()))?,
            ValueRef::Text(v) => JsonValue::String(String::from_utf8(v.to_vec())
                .map_err(|e| WorkerError::UnsupportedValue(e.to_string()))?),
            ValueRef::Blob(v) => JsonValue::Object(Map::from_iter([
                ("$type".into(), JsonValue::String("base64".into())),
                ("data".into(), JsonValue::String(BASE64.encode(v))),
            ])),
        };
        object.insert(name, value);
    }
    Ok(JsonValue::Object(object))
}
fn query_one(conn: &Connection, sql: &str, params: &[SqlValue]) -> Result<Option<JsonValue>, WorkerError> {
    let mut statement = conn.prepare(sql)?;
    let mut rows = statement.query(params_from_iter(params.iter()))?;
    match rows.next()? { Some(row) => Ok(Some(row_to_json(row)?)), None => Ok(None) }
}
fn query_all(conn: &Connection, sql: &str, params: &[SqlValue]) -> Result<Vec<JsonValue>, WorkerError> {
    let mut statement = conn.prepare(sql)?;
    let mut rows = statement.query(params_from_iter(params.iter()))?;
    let mut output = Vec::new();
    while let Some(row) = rows.next()? { output.push(row_to_json(row)?); }
    Ok(output)
}
fn worker_loop(conn: &mut Connection, rx: Receiver<Request>) {
    let mut active: Option<String> = None;
    loop {
        let request = if active.is_some() {
            match rx.recv_timeout(Duration::from_secs(15)) {
                Ok(r) => r,
                Err(crossbeam_channel::RecvTimeoutError::Timeout) => {
                    let _ = conn.execute_batch("ROLLBACK"); active = None; continue;
                }
                Err(_) => break,
            }
        } else { match rx.recv() { Ok(r) => r, Err(_) => break } };
        match request {
            Request::ScalarI64(sql, params, token, reply) => {
                let result = authorize(&active, token.as_deref()).and_then(|_| {
                    conn.query_row(&sql, params_from_iter(params.iter()), |row| row.get::<_, i64>(0)).map_err(WorkerError::from)
                });
                let _ = reply.send(result);
            }
            Request::Get(sql, params, token, reply) => {
                let result = authorize(&active, token.as_deref()).and_then(|_| query_one(conn, &sql, &params));
                let _ = reply.send(result);
            }
            Request::All(sql, params, token, reply) => {
                let result = authorize(&active, token.as_deref()).and_then(|_| query_all(conn, &sql, &params));
                let _ = reply.send(result);
            }
            Request::Begin(reply) => {
                let result = if active.is_some() { Err(WorkerError::Busy) } else {
                    conn.execute_batch("BEGIN IMMEDIATE").map_err(WorkerError::from).map(|_| {
                        let t = Uuid::new_v4().to_string(); active = Some(t.clone()); t
                    })
                };
                let _ = reply.send(result);
            }
            Request::Exec(sql, token, reply) => {
                let result = authorize(&active, token.as_deref()).and_then(|_| conn.execute_batch(&sql).map_err(WorkerError::from));
                let _ = reply.send(result);
            }
            Request::Run(sql, params, token, reply) => {
                let result = authorize(&active, token.as_deref()).and_then(|_| {
                    let changes = conn.execute(&sql, params_from_iter(params.iter()))?;
                    Ok(RunResult { changes, last_insert_rowid: conn.last_insert_rowid() })
                });
                let _ = reply.send(result);
            }
            Request::Commit(token, reply) => {
                let result = authorize(&active, Some(&token)).and_then(|_| conn.execute_batch("COMMIT").map_err(WorkerError::from));
                if result.is_ok() { active = None; } let _ = reply.send(result);
            }
            Request::Rollback(token, reply) => {
                let result = authorize(&active, Some(&token)).and_then(|_| conn.execute_batch("ROLLBACK").map_err(WorkerError::from));
                if result.is_ok() { active = None; } let _ = reply.send(result);
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    fn db() -> SqliteWorker {
        let dir = tempdir().unwrap(); let path = dir.path().join("db.sqlite");
        let db = SqliteWorker::open(path).unwrap(); std::mem::forget(dir); db
    }
    #[test]
    fn commit_and_rollback_are_atomic() {
        let db = db();
        db.exec("CREATE TABLE t (v TEXT NOT NULL)").unwrap();
        let mut tx = db.begin().unwrap();
        tx.run("INSERT INTO t VALUES (?1)", vec![SqlValue::Text("kept".into())]).unwrap();
        tx.commit().unwrap();
        let mut tx = db.begin().unwrap();
        tx.run("INSERT INTO t VALUES (?1)", vec![SqlValue::Text("discarded".into())]).unwrap();
        tx.rollback().unwrap();
        let count = db.scalar_i64("SELECT COUNT(*) FROM t", vec![]).unwrap();
        assert_eq!(count, 1);
    }
    #[test]
    fn query_get_all_and_json_types_work_with_bound_parameters() {
        let db = db();
        db.exec("CREATE TABLE records (id INTEGER PRIMARY KEY, label TEXT, amount REAL, note TEXT, payload BLOB)").unwrap();
        db.run("INSERT INTO records(label, amount, note, payload) VALUES (?1, ?2, ?3, ?4)",
            vec![SqlValue::Text("tea".into()), SqlValue::Real(2.5), SqlValue::Null, SqlValue::Blob(vec![1, 2, 255])]).unwrap();
        let one = db.get("SELECT id, label, amount, note, payload FROM records WHERE label = ?1",
            vec![SqlValue::Text("tea".into())]).unwrap().unwrap();
        assert_eq!(one["label"], "tea");
        assert_eq!(one["amount"], 2.5);
        assert_eq!(one["note"], JsonValue::Null);
        assert_eq!(one["payload"]["$type"], "base64");
        assert_eq!(one["payload"]["data"], "AQL/");
        assert!(db.get("SELECT id FROM records WHERE id = ?1", vec![SqlValue::Integer(99)]).unwrap().is_none());
        assert_eq!(db.all("SELECT id FROM records", vec![]).unwrap().len(), 1);
    }
    #[test]
    fn reads_see_uncommitted_writes_inside_the_same_transaction() {
        let db = db();
        db.exec("CREATE TABLE t (v TEXT NOT NULL)").unwrap();
        let mut tx = db.begin().unwrap();
        tx.run("INSERT INTO t VALUES (?1)", vec![SqlValue::Text("inside".into())]).unwrap();
        assert_eq!(tx.get("SELECT v FROM t", vec![]).unwrap().unwrap()["v"], "inside");
        tx.commit().unwrap();
        assert_eq!(db.all("SELECT v FROM t", vec![]).unwrap()[0]["v"], "inside");
    }
    #[test]
    fn unrelated_commands_are_rejected_during_transaction() {
        let db = db(); let _tx = db.begin().unwrap();
        assert_eq!(db.exec("CREATE TABLE blocked(id INTEGER)").unwrap_err(), WorkerError::Busy);
    }
}
