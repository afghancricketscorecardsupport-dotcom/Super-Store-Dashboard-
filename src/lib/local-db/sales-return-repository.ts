import type { SqliteDatabase } from "./migration-runner";

export type SalesReturnLineInput = { saleItemId: string; quantityMilli: number; restock?: boolean };
export type CreateSalesReturnInput = {
  returnNo: string;
  saleId: string;
  lines: SalesReturnLineInput[];
  refundMinor: number;
  refundMethod?: string;
  reason?: string | null;
  occurredAt?: string;
};
export type LocalSalesReturn = {
  id: string; return_no: string; sale_id: string; status: "posted";
  subtotal_minor: number; refund_minor: number; reason: string | null;
  occurred_at: string; created_at: string; updated_at: string;
};
export type LocalSalesReturnLine = {
  id: string; return_id: string; sale_item_id: string; product_id: string;
  product_name_snapshot: string; quantity_milli: number; unit_price_minor: number;
  refund_line_minor: number; restock: number;
};
const id=()=>globalThis.crypto.randomUUID();
const now=()=>new Date().toISOString();
const nonNegative=(n:number,label:string)=>{if(!Number.isSafeInteger(n)||n<0)throw new Error(label+" must be a non-negative safe integer.");};

export class LocalSalesReturnRepository {
  constructor(private readonly db:SqliteDatabase){}

  async createPosted(input:CreateSalesReturnInput):Promise<LocalSalesReturn>{
    const returnNo=input.returnNo.trim();
    if(!returnNo||returnNo.length>80)throw new Error("A return number (up to 80 characters) is required.");
    if(!input.saleId.trim())throw new Error("Select the original sale.");
    if(!Array.isArray(input.lines)||input.lines.length<1||input.lines.length>200)throw new Error("A return must contain between 1 and 200 lines.");
    nonNegative(input.refundMinor,"Refund amount");
    const method=input.refundMethod?.trim()??"";
    if(input.refundMinor>0&&!["cash","bank_transfer","card","other"].includes(method))throw new Error("Choose a supported refund method.");
    const stamp=now(),occurredAt=input.occurredAt??stamp,returnId=id();

    return this.db.transaction(async tx=>{
      const sale=await tx.get<{id:string;receipt_no:string;status:string;total_minor:number;paid_minor:number}>(
        "SELECT id,receipt_no,status,total_minor,paid_minor FROM sales WHERE id=?",[input.saleId]);
      if(!sale||sale.status!=="posted")throw new Error("The original posted sale was not found.");
      const previous=await tx.get<{returned_minor:number;refunded_minor:number}>(
        "SELECT COALESCE(SUM(subtotal_minor),0) AS returned_minor,COALESCE(SUM(refund_minor),0) AS refunded_minor FROM sales_returns WHERE sale_id=? AND status='posted'",[sale.id]);
      const normalized:Array<{item:{id:string;product_id:string;product_name_snapshot:string;quantity_milli:number;unit_price_minor:number;discount_minor:number;line_total_minor:number;unit_cost_minor_snapshot:number};qty:number;restock:boolean;lineValue:number;cost:number}>=[];
      const seen=new Set<string>();
      let returnTotal=0,restockCost=0;
      for(const line of input.lines){
        if(!line.saleItemId.trim()||!Number.isSafeInteger(line.quantityMilli)||line.quantityMilli<=0)throw new Error("Each return line needs a sale item and positive quantity.");
        if(seen.has(line.saleItemId))throw new Error("A sale item can appear only once in a return.");
        seen.add(line.saleItemId);
        const item=await tx.get<{id:string;sale_id:string;product_id:string;product_name_snapshot:string;quantity_milli:number;unit_price_minor:number;discount_minor:number;line_total_minor:number;unit_cost_minor_snapshot:number}>(
          "SELECT * FROM sale_items WHERE id=? AND sale_id=?",[line.saleItemId,sale.id]);
        if(!item)throw new Error("A selected item does not belong to the original sale.");
        const already=await tx.get<{qty:number}>(
          "SELECT COALESCE(SUM(sri.quantity_milli),0) AS qty FROM sales_return_items sri JOIN sales_returns sr ON sr.id=sri.return_id WHERE sri.sale_item_id=? AND sr.status='posted'",[item.id]);
        const remaining=item.quantity_milli-(already?.qty??0);
        if(line.quantityMilli>remaining)throw new Error(`Return quantity exceeds the unreturned quantity for ${item.product_name_snapshot}.`);
        const lineValue=Math.round(line.quantityMilli*item.line_total_minor/item.quantity_milli);
        const cost=Math.round(line.quantityMilli*item.unit_cost_minor_snapshot/1000);
        if(!Number.isSafeInteger(lineValue)||!Number.isSafeInteger(cost))throw new Error("Return line amount is outside the supported range.");
        returnTotal+=lineValue;
        if(line.restock!==false)restockCost+=cost;
        normalized.push({item,qty:line.quantityMilli,restock:line.restock!==false,lineValue,cost});
      }
      if(!Number.isSafeInteger(returnTotal)||returnTotal<=0)throw new Error("Return total must be greater than zero.");
      if((previous?.returned_minor??0)+returnTotal>sale.total_minor)throw new Error("Total returns cannot exceed the original sale.");
      const remainingReceivable=sale.total_minor-sale.paid_minor-(previous?.returned_minor??0)+(previous?.refunded_minor??0);
      const remainingCollected=sale.paid_minor-(previous?.refunded_minor??0);
      const minimumRefund=Math.max(0,returnTotal-remainingReceivable);
      if(input.refundMinor<minimumRefund||input.refundMinor>Math.min(returnTotal,remainingCollected)){
        throw new Error("Refund amount must respect the original sale's paid and outstanding balances.");
      }
      if(input.refundMinor>0&&method.toLowerCase()==="cash"){
        const session=await tx.get<{id:string}>("SELECT id FROM cash_sessions WHERE status='open' LIMIT 1");
        if(!session)throw new Error("Open a cash register session before issuing a cash refund.");
      }

      await tx.run("INSERT INTO sales_returns (id,return_no,sale_id,status,subtotal_minor,refund_minor,reason,occurred_at,created_at,updated_at) VALUES (?,?,?,'posted',?,?,?,?,?,?)",
        [returnId,returnNo,sale.id,returnTotal,input.refundMinor,input.reason?.trim()||null,occurredAt,stamp,stamp]);
      for(const line of normalized){
        await tx.run("INSERT INTO sales_return_items (id,return_id,sale_item_id,product_id,product_name_snapshot,quantity_milli,unit_price_minor,refund_line_minor,restock) VALUES (?,?,?,?,?,?,?,?,?)",
          [id(),returnId,line.item.id,line.item.product_id,line.item.product_name_snapshot,line.qty,line.item.unit_price_minor,line.lineValue,line.restock?1:0]);
        if(line.restock){
          await tx.run("INSERT INTO stock_movements (id,product_id,source_type,source_id,quantity_delta_milli,unit_cost_minor_snapshot,reason,occurred_at,created_at) VALUES (?,?,'return',?,?,?,?,?,?)",
            [id(),line.item.product_id,returnId,line.qty,line.item.unit_cost_minor_snapshot,`Return ${returnNo}`,occurredAt,stamp]);
        }
      }
      let paymentId:string|null=null;
      if(input.refundMinor>0){
        paymentId=id();
        await tx.run("INSERT INTO payments (id,direction,party_type,party_id,source_type,source_id,amount_minor,method,occurred_at,created_at) VALUES (?,'out','customer',?,'other',?,?,?,?,?)",
          [paymentId,(await tx.get<{customer_id:string|null}>("SELECT customer_id FROM sales WHERE id=?",[sale.id]))?.customer_id??null,returnId,input.refundMinor,method,occurredAt,stamp]);
        if(method.toLowerCase()==="cash"){
          const session=await tx.get<{id:string}>("SELECT id FROM cash_sessions WHERE status='open' LIMIT 1");
          if(!session)throw new Error("Open a cash register session before issuing a cash refund.");
          await tx.run("INSERT INTO cash_session_entries (id,session_id,payment_id,entry_type,direction,amount_minor,reference_type,reference_id,occurred_at,created_at) VALUES (?,?,?,'refund','out',?,'sales_return',?,?,?)",
            [id(),session.id,paymentId,input.refundMinor,returnId,occurredAt,stamp]);
        }
      }

      const defs=[["1000","Cash and cash equivalents","asset"],["1100","Accounts receivable","asset"],["1200","Inventory","asset"],["4000","Sales revenue","income"],["5000","Cost of goods sold","expense"],["4100","Sales returns","expense"]] as const;
      for(const [code,name,type] of defs)await tx.run("INSERT OR IGNORE INTO accounts (id,code,name,account_type,is_system,created_at,updated_at) VALUES (?,?,?,?,1,?,?)",
        [`system-account-${code}`,code,name,type,stamp,stamp]);
      const accounts=await tx.all<{id:string;code:string;account_type:string}>("SELECT id,code,account_type FROM accounts WHERE code IN ('1000','1100','1200','4000','5000','4100')");
      const byCode=new Map(accounts.map(a=>[a.code,a]));
      const expected:Record<string,string>={"1000":"asset","1100":"asset","1200":"asset","4000":"income","5000":"expense","4100":"expense"};
      for(const [code,type] of Object.entries(expected))if(byCode.get(code)?.account_type!==type)throw new Error(`Account ${code} has an incompatible type.`);
      const journalId=id();
      await tx.run("INSERT INTO journal_entries (id,entry_no,source_type,source_id,status,description,occurred_at,created_at,updated_at) VALUES (?,?,'return',?,'draft',?,?,?,?)",
        [journalId,`RET-${returnNo}`,returnId,`Sales return ${returnNo}`,occurredAt,stamp,stamp]);
      const add=async(code:string,debit:number,credit:number,memo:string)=>{
        if(debit||credit)await tx.run("INSERT INTO journal_lines (id,journal_entry_id,account_id,debit_minor,credit_minor,memo) VALUES (?,?,?,?,?,?)",
          [id(),journalId,byCode.get(code)!.id,debit,credit,memo]);
      };
      await add("4100",returnTotal,0,"Sales returned");
      await add("1000",0,0,"Cash refund");
      await add("1000",0,input.refundMinor, "Refund paid");
      await add("1100",0,returnTotal-input.refundMinor,"Customer receivable reduced");
      await add("1200",restockCost,0,"Returned inventory restocked");
      await add("5000",0,restockCost,"Cost of goods sold reversed");
      const totals=await tx.get<{debits:number;credits:number}>("SELECT COALESCE(SUM(debit_minor),0) AS debits,COALESCE(SUM(credit_minor),0) AS credits FROM journal_lines WHERE journal_entry_id=?",[journalId]);
      if(!totals||totals.debits!==totals.credits||totals.debits===0)throw new Error("Return journal is not balanced; the return was rolled back.");
      await tx.run("UPDATE journal_entries SET status='posted',posted_at=?,updated_at=? WHERE id=?",[stamp,stamp,journalId]);
      await tx.run("INSERT INTO audit_events (id,entity_type,entity_id,action,payload_json,occurred_at,actor) VALUES (?,'sales_return',?,'posted',?,?,'owner')",
        [id(),returnId,JSON.stringify({returnNo,saleId:sale.id,totalMinor:returnTotal,refundMinor:input.refundMinor,restockCostMinor:restockCost,lineCount:normalized.length}),stamp]);
      await tx.run("INSERT INTO sync_outbox (operation_id,entity_type,entity_id,operation_type,payload_json,created_at) VALUES (?,'sales_return',?,'sales_return.posted',?,?)",
        [id(),returnId,JSON.stringify({returnId,returnNo,saleId:sale.id,totalMinor:returnTotal,refundMinor:input.refundMinor,refundMethod:input.refundMinor?method:null,occurredAt,lines:normalized.map(x=>({saleItemId:x.item.id,productId:x.item.product_id,quantityMilli:x.qty,restock:x.restock,refundLineMinor:x.lineValue}))}),stamp]);
      const saved=await tx.get<LocalSalesReturn>("SELECT * FROM sales_returns WHERE id=?",[returnId]);
      if(!saved)throw new Error("Return could not be read after posting.");
      return saved;
    });
  }

  async saleItems(saleId:string):Promise<Array<{id:string;product_id:string;product_name_snapshot:string;quantity_milli:number;unit_price_minor:number;line_total_minor:number;returned_quantity_milli:number}>> {
    return this.db.all("SELECT si.id,si.product_id,si.product_name_snapshot,si.quantity_milli,si.unit_price_minor,si.line_total_minor,COALESCE((SELECT SUM(sri.quantity_milli) FROM sales_return_items sri JOIN sales_returns sr ON sr.id=sri.return_id WHERE sri.sale_item_id=si.id AND sr.status='posted'),0) AS returned_quantity_milli FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE si.sale_id=? AND s.status='posted' ORDER BY si.rowid",[saleId]);
  }

  list(limit=100,offset=0):Promise<LocalSalesReturn[]>{
    if(!Number.isSafeInteger(limit)||limit<1||limit>500||!Number.isSafeInteger(offset)||offset<0)throw new Error("Invalid return page.");
    return this.db.all<LocalSalesReturn>("SELECT * FROM sales_returns WHERE status='posted' ORDER BY occurred_at DESC,created_at DESC LIMIT ? OFFSET ?",[limit,offset]);
  }
  lines(returnId:string):Promise<LocalSalesReturnLine[]>{
    return this.db.all<LocalSalesReturnLine>("SELECT * FROM sales_return_items WHERE return_id=? ORDER BY rowid",[returnId]);
  }
}
