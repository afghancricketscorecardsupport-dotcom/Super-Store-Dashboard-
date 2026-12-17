-- Super Store local accounting, returns, and cash-session extension.
-- Additive migration: preserves the original local core schema.
-- Apply inside one transaction with foreign_keys enabled by the migration runner.

CREATE TABLE IF NOT EXISTS sales_returns (
  id TEXT PRIMARY KEY,
  return_no TEXT NOT NULL UNIQUE,
  sale_id TEXT NOT NULL REFERENCES sales(id),
  status TEXT NOT NULL CHECK (status IN ('draft','posted','voided')),
  subtotal_minor INTEGER NOT NULL CHECK (subtotal_minor >= 0),
  refund_minor INTEGER NOT NULL CHECK (refund_minor >= 0),
  reason TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sales_returns_sale_idx ON sales_returns(sale_id, occurred_at);

CREATE TABLE IF NOT EXISTS sales_return_items (
  id TEXT PRIMARY KEY,
  return_id TEXT NOT NULL REFERENCES sales_returns(id),
  sale_item_id TEXT NOT NULL REFERENCES sale_items(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  product_name_snapshot TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0),
  refund_line_minor INTEGER NOT NULL CHECK (refund_line_minor >= 0),
  restock INTEGER NOT NULL DEFAULT 1 CHECK (restock IN (0,1))
);
CREATE INDEX IF NOT EXISTS sales_return_items_return_idx ON sales_return_items(return_id);

CREATE TABLE IF NOT EXISTS cash_sessions (
  id TEXT PRIMARY KEY,
  session_no TEXT NOT NULL UNIQUE,
  opening_float_minor INTEGER NOT NULL CHECK (opening_float_minor >= 0),
  expected_closing_minor INTEGER CHECK (expected_closing_minor >= 0),
  actual_closing_minor INTEGER CHECK (actual_closing_minor >= 0),
  difference_minor INTEGER,
  status TEXT NOT NULL CHECK (status IN ('open','closed')),
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  note TEXT,
  CHECK (
    (status = 'open' AND closed_at IS NULL AND actual_closing_minor IS NULL)
    OR
    (status = 'closed' AND closed_at IS NOT NULL AND actual_closing_minor IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_one_open_idx
  ON cash_sessions(status) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS cash_session_entries (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  payment_id TEXT REFERENCES payments(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('opening_float','sale_receipt','customer_payment','supplier_payment','expense','refund','cash_in','cash_out','closing_adjustment')),
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  reference_type TEXT,
  reference_id TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cash_session_entries_session_idx ON cash_session_entries(session_id, occurred_at);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset','liability','equity','income','expense')),
  parent_id TEXT REFERENCES accounts(id),
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS accounts_parent_idx ON accounts(parent_id);

CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  entry_no TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL CHECK (source_type IN ('manual','sale','purchase','payment','expense','return','opening','reversal')),
  source_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft','posted','reversed')),
  description TEXT,
  occurred_at TEXT NOT NULL,
  posted_at TEXT,
  reversal_of_id TEXT REFERENCES journal_entries(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS journal_entries_source_idx ON journal_entries(source_type, source_id);
CREATE INDEX IF NOT EXISTS journal_entries_date_idx ON journal_entries(status, occurred_at);

CREATE TABLE IF NOT EXISTS journal_lines (
  id TEXT PRIMARY KEY,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  debit_minor INTEGER NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
  credit_minor INTEGER NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
  memo TEXT,
  CHECK (
    (debit_minor > 0 AND credit_minor = 0)
    OR
    (credit_minor > 0 AND debit_minor = 0)
  )
);
CREATE INDEX IF NOT EXISTS journal_lines_entry_idx ON journal_lines(journal_entry_id);
CREATE INDEX IF NOT EXISTS journal_lines_account_idx ON journal_lines(account_id);

-- A posted journal is immutable. Corrections must be new reversal/adjustment entries.
CREATE TRIGGER IF NOT EXISTS journal_entries_prevent_posted_update
BEFORE UPDATE ON journal_entries
WHEN OLD.status IN ('posted','reversed')
BEGIN
  SELECT RAISE(ABORT, 'posted journal entries are immutable');
END;

CREATE TRIGGER IF NOT EXISTS journal_entries_prevent_posted_delete
BEFORE DELETE ON journal_entries
WHEN OLD.status IN ('posted','reversed')
BEGIN
  SELECT RAISE(ABORT, 'posted journal entries cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS journal_lines_prevent_posted_insert
BEFORE INSERT ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE id = NEW.journal_entry_id) IN ('posted','reversed')
BEGIN
  SELECT RAISE(ABORT, 'cannot add lines to a posted journal entry');
END;

CREATE TRIGGER IF NOT EXISTS journal_lines_prevent_posted_update
BEFORE UPDATE ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE id = OLD.journal_entry_id) IN ('posted','reversed')
BEGIN
  SELECT RAISE(ABORT, 'posted journal lines are immutable');
END;

CREATE TRIGGER IF NOT EXISTS journal_lines_prevent_posted_delete
BEFORE DELETE ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE id = OLD.journal_entry_id) IN ('posted','reversed')
BEGIN
  SELECT RAISE(ABORT, 'posted journal lines cannot be deleted');
END;

PRAGMA user_version = 2;
