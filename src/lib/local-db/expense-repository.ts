import type { SqliteDatabase } from "./migration-runner";
export type LocalExpense={id:string;title:string;category:string;amount_minor:number;note:string|null;occurred_at:string;created_at:string};
export type CreateExpenseInput={title:string;category:string;amountMinor:number;method:string;note?:string|null;occurredAt?:string};
const id=()=>globalThis.crypto.randomUUID();const now=()=>new Date().toISOString();
export class LocalExpenseRepository{
 constructor(private db:SqliteDatabase){}
 async createPosted(input:CreateExpenseInput):Promise<LocalExpense>{
  const title=input.title.trim(),category=input.category.trim(),method=input.method.trim();
  if(!title||title.length>160||!category||category.length>100)throw new Error("Expense title and category are required.");
  if(!Number.isSafeInteger(input.amountMinor)||input.amountMinor<=0)throw new Error("Expense amount must be a positive safe integer.");
  if(!["cash","bank_transfer","card","other"].includes(method))throw new Error("Choose a supported payment method.");
  const stamp=now(),occurredAt=input.occurredAt??stamp,expenseId=id(),paymentId=id(),journalId=id();
  return this.db.transaction(async tx=>{
   if(method==="cash"){
    const session=await tx.get<{id:string}>("SELECT id FROM cash_sessions WHERE status='open' LIMIT 1");
    if(session===undefined)throw new Error("Open a cash register session before recording a cash expense.");
   }
   const cashSession=method==="cash"?await tx.get<{id:string}>("SELECT id FROM cash_sessions WHERE status='open' LIMIT 1"):null;
   await tx.run("INSERT INTO expenses (id,title,category,amount_minor,note,occurred_at,created_at) VALUES (?,?,?,?,?,?,?)",[expenseId,title,category,input.amountMinor,input.note?.trim()||null,occurredAt,stamp]);
   await tx.run("INSERT INTO payments (id,direction,party_type,party_id,source_type,source_id,amount_minor,method,occurred_at,created_at) VALUES (?,'out','other',NULL,'expense',?,?,?, ?,?)",[paymentId,expenseId,input.amountMinor,method,occurredAt,stamp]);
   if(cashSession)await tx.run("INSERT INTO cash_session_entries (id,session_id,payment_id,entry_type,direction,amount_minor,reference_type,reference_id,occurred_at,created_at) VALUES (?,?,?,'expense','out',?,'expense',?,?,?)",[id(),cashSession.id,paymentId,input.amountMinor,expenseId,occurredAt,stamp]);
   const accounts=[["1000","Cash and cash equivalents","asset"],["6100","Operating expenses","expense"]] as const;
   for(const [code,name,type] of accounts)await tx.run("INSERT OR IGNORE INTO accounts (id,code,name,account_type,is_system,created_at,updated_at) VALUES (?,?,?,?,1,?,?)",[`system-account-${code}`,code,name,type,stamp,stamp]);
   const rows=await tx.all<{id:string;code:string;account_type:string}>("SELECT id,code,account_type FROM accounts WHERE code IN ('1000','6100')");
   const byCode=new Map(rows.map(row=>[row.code,row]));
   if(byCode.get("1000")?.account_type!=="asset"||byCode.get("6100")?.account_type!=="expense")throw new Error("Expense accounts have incompatible types.");
   await tx.run("INSERT INTO journal_entries (id,entry_no,source_type,source_id,status,description,occurred_at,created_at,updated_at) VALUES (?,?,'expense',?,'draft',?,?,?,?)",[journalId,`EXP-${expenseId}`,expenseId,title,occurredAt,stamp,stamp]);
   await tx.run("INSERT INTO journal_lines (id,journal_entry_id,account_id,debit_minor,credit_minor,memo) VALUES (?,?,?, ?,0,?)",[id(),journalId,byCode.get("6100")!.id,input.amountMinor,title]);
   await tx.run("INSERT INTO journal_lines (id,journal_entry_id,account_id,debit_minor,credit_minor,memo) VALUES (?,?,?,0,?,?)",[id(),journalId,byCode.get("1000")!.id,input.amountMinor,method]);
   const totals=await tx.get<{debits:number;credits:number}>("SELECT COALESCE(SUM(debit_minor),0) AS debits,COALESCE(SUM(credit_minor),0) AS credits FROM journal_lines WHERE journal_entry_id=?",[journalId]);
   if(!totals||totals.debits!==totals.credits)throw new Error("Expense journal is not balanced.");
   await tx.run("UPDATE journal_entries SET status='posted',posted_at=?,updated_at=? WHERE id=?",[stamp,stamp,journalId]);
   await tx.run("INSERT INTO audit_events (id,entity_type,entity_id,action,payload_json,occurred_at,actor) VALUES (?,'expense',?,'posted',?,?,'owner')",[id(),expenseId,JSON.stringify({title,category,amountMinor:input.amountMinor,method}),stamp]);
   await tx.run("INSERT INTO sync_outbox (operation_id,entity_type,entity_id,operation_type,payload_json,created_at) VALUES (?,'expense',?,'expense.posted',?,?)",[id(),expenseId,JSON.stringify({expenseId,title,category,amountMinor:input.amountMinor,method,note:input.note??null,occurredAt}),stamp]);
   const saved=await tx.get<LocalExpense>("SELECT * FROM expenses WHERE id=?",[expenseId]);
   if(!saved)throw new Error("Expense could not be read after posting.");
   return saved;
  });
 }
 list(limit=100,offset=0):Promise<LocalExpense[]>{
  if(!Number.isSafeInteger(limit)||limit<1||limit>500||!Number.isSafeInteger(offset)||offset<0)throw new Error("Invalid expense page.");
  return this.db.all<LocalExpense>("SELECT * FROM expenses ORDER BY occurred_at DESC,created_at DESC LIMIT ? OFFSET ?",[limit,offset]);
 }
}
