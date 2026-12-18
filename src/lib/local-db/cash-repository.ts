import type { SqliteDatabase } from "./migration-runner";

export type CashSession = {
  id:string; session_no:string; opening_float_minor:number; expected_closing_minor:number|null;
  actual_closing_minor:number|null; difference_minor:number|null; status:"open"|"closed";
  opened_at:string; closed_at:string|null; note:string|null;
};
export type CashEntry = {
  id:string; entry_type:string; direction:"in"|"out"; amount_minor:number;
  reference_type:string|null; reference_id:string|null; occurred_at:string;
};
const id=()=>globalThis.crypto.randomUUID();
const now=()=>new Date().toISOString();
const valid=(n:number,label:string)=>{if(!Number.isSafeInteger(n)||n<0)throw new Error(label+" must be a non-negative safe integer.");};

export class LocalCashRepository {
  constructor(private db:SqliteDatabase){}
  async current():Promise<CashSession|null>{
    return (await this.db.get<CashSession>("SELECT * FROM cash_sessions WHERE status='open' LIMIT 1"))??null;
  }
  async list(limit=30):Promise<CashSession[]>{
    if(!Number.isSafeInteger(limit)||limit<1||limit>200)throw new Error("Invalid cash session page size.");
    return this.db.all<CashSession>("SELECT * FROM cash_sessions ORDER BY opened_at DESC LIMIT ?",[limit]);
  }
  async entries(sessionId:string):Promise<CashEntry[]>{
    return this.db.all<CashEntry>("SELECT * FROM cash_session_entries WHERE session_id=? ORDER BY occurred_at DESC,created_at DESC",[sessionId]);
  }
  async open(sessionNo:string,openingFloatMinor:number,note?:string):Promise<CashSession>{
    const no=sessionNo.trim(); if(!no||no.length>80)throw new Error("A cash session number is required.");
    valid(openingFloatMinor,"Opening float"); const stamp=now(),sessionId=id();
    return this.db.transaction(async tx=>{
      const open=await tx.get<{id:string}>("SELECT id FROM cash_sessions WHERE status='open' LIMIT 1");
      if(open)throw new Error("A cash register session is already open.");
      await tx.run("INSERT INTO cash_sessions (id,session_no,opening_float_minor,status,opened_at,note) VALUES (?,?,?,'open',?,?)",[sessionId,no,openingFloatMinor,stamp,note?.trim()||null]);
      if(openingFloatMinor>0)await tx.run("INSERT INTO cash_session_entries (id,session_id,entry_type,direction,amount_minor,reference_type,reference_id,occurred_at,created_at) VALUES (?,?,'opening_float','in',?,'cash_session',?,?,?)",[id(),sessionId,openingFloatMinor,sessionId,stamp,stamp]);
      await tx.run("INSERT INTO audit_events (id,entity_type,entity_id,action,payload_json,occurred_at,actor) VALUES (?,'cash_session',?,'opened',?,?,'owner')",[id(),sessionId,JSON.stringify({sessionNo:no,openingFloatMinor}),stamp]);
      await tx.run("INSERT INTO sync_outbox (operation_id,entity_type,entity_id,operation_type,payload_json,created_at) VALUES (?,'cash_session',?,'cash_session.opened',?,?)",[id(),sessionId,JSON.stringify({sessionId,sessionNo:no,openingFloatMinor,openedAt:stamp}),stamp]);
      return (await tx.get<CashSession>("SELECT * FROM cash_sessions WHERE id=?",[sessionId]))!;
    });
  }
  async recordMovement(direction:"in"|"out",amountMinor:number,reason:string):Promise<void>{
    valid(amountMinor,"Amount"); if(amountMinor<=0)throw new Error("Amount must be greater than zero.");
    const memo=reason.trim();if(!memo||memo.length>240)throw new Error("A short reason is required.");
    const stamp=now();
    await this.db.transaction(async tx=>{
      const session=await tx.get<{id:string}>("SELECT id FROM cash_sessions WHERE status='open' LIMIT 1");
      if(!session)throw new Error("Open a cash session before recording cash movements.");
      const entryId=id();
      await tx.run("INSERT INTO cash_session_entries (id,session_id,entry_type,direction,amount_minor,reference_type,reference_id,occurred_at,created_at) VALUES (?,?,? ,?,?, 'manual',?,?,?)",[entryId,session.id,direction==="in"?"cash_in":"cash_out",direction,amountMinor,entryId,stamp,stamp]);
      await tx.run("INSERT INTO audit_events (id,entity_type,entity_id,action,payload_json,occurred_at,actor) VALUES (?,'cash_session_entry',?,'recorded',?,?,'owner')",[id(),entryId,JSON.stringify({sessionId:session.id,direction,amountMinor,reason:memo}),stamp]);
      await tx.run("INSERT INTO sync_outbox (operation_id,entity_type,entity_id,operation_type,payload_json,created_at) VALUES (?,'cash_session_entry',?,'cash.movement',?,?)",[id(),entryId,JSON.stringify({sessionId:session.id,direction,amountMinor,reason:memo,occurredAt:stamp}),stamp]);
    });
  }
  async close(actualClosingMinor:number):Promise<CashSession>{
    valid(actualClosingMinor,"Actual closing amount");const stamp=now();
    return this.db.transaction(async tx=>{
      const session=await tx.get<CashSession>("SELECT * FROM cash_sessions WHERE status='open' LIMIT 1");
      if(!session)throw new Error("There is no open cash session.");
      const totals=await tx.get<{cash_in:number;cash_out:number}>("SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount_minor ELSE 0 END),0) AS cash_in,COALESCE(SUM(CASE WHEN direction='out' THEN amount_minor ELSE 0 END),0) AS cash_out FROM cash_session_entries WHERE session_id=?",[session.id]);
      const expected=(totals?.cash_in??0)-(totals?.cash_out??0);
      if(expected<0)throw new Error("Cash ledger is negative; review entries before closing.");
      const difference=actualClosingMinor-expected;
      await tx.run("UPDATE cash_sessions SET expected_closing_minor=?,actual_closing_minor=?,difference_minor=?,status='closed',closed_at=? WHERE id=? AND status='open'",[expected,actualClosingMinor,difference,stamp,session.id]);
      await tx.run("INSERT INTO audit_events (id,entity_type,entity_id,action,payload_json,occurred_at,actor) VALUES (?,'cash_session',?,'closed',?,?,'owner')",[id(),session.id,JSON.stringify({expectedClosingMinor:expected,actualClosingMinor,differenceMinor:difference}),stamp]);
      await tx.run("INSERT INTO sync_outbox (operation_id,entity_type,entity_id,operation_type,payload_json,created_at) VALUES (?,'cash_session',?,'cash_session.closed',?,?)",[id(),session.id,JSON.stringify({sessionId:session.id,expectedClosingMinor:expected,actualClosingMinor,differenceMinor:difference,closedAt:stamp}),stamp]);
      return (await tx.get<CashSession>("SELECT * FROM cash_sessions WHERE id=?",[session.id]))!;
    });
  }
}
