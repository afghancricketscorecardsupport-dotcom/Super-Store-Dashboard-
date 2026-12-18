import type { SqliteDatabase } from "./migration-runner";

export type SaleLineInput = { productId: string; quantityMilli: number; unitPriceMinor?: number; discountMinor?: number };
export type CreateSaleInput = {
  receiptNo: string;
  customerId?: string | null;
  paidMinor?: number;
  paymentMethod?: string;
  note?: string | null;
  occurredAt?: string;
  lines: SaleLineInput[];
};
export type LocalSale = {
  id: string; receipt_no: string; customer_id: string | null; status: "posted";
  subtotal_minor: number; discount_minor: number; tax_minor: number; total_minor: number;
  paid_minor: number; note: string | null; occurred_at: string; created_at: string; updated_at: string;
};

const newId = () => globalThis.crypto.randomUUID();
const now = () => new Date().toISOString();
function integer(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${name} must be a non-negative safe integer.`);
}

export class LocalSalesRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async createPosted(input: CreateSaleInput): Promise<LocalSale> {
    const receiptNo = input.receiptNo.trim();
    if (!receiptNo || receiptNo.length > 80) throw new Error("A receipt number (up to 80 characters) is required.");
    if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 200) throw new Error("A sale must contain between 1 and 200 lines.");
    const paid = input.paidMinor ?? 0;
    integer(paid, "Paid amount");
    if (paid > 0 && !input.paymentMethod?.trim()) throw new Error("Choose a payment method for the payment.");
    const timestamp = now();
    const occurredAt = input.occurredAt ?? timestamp;
    const saleId = newId();

    return this.db.transaction(async tx => {
      if (input.customerId) {
        const customer = await tx.get<{id:string}>("SELECT id FROM customers WHERE id = ?", [input.customerId]);
        if (!customer) throw new Error("Selected customer was not found.");
      }
      const normalized = [];
      const reservedByProduct = new Map<string, number>();
      for (const line of input.lines) {
        if (!line.productId.trim() || !Number.isSafeInteger(line.quantityMilli) || line.quantityMilli <= 0) throw new Error("Each sale line needs a product and positive milli-unit quantity.");
        const product = await tx.get<{id:string;name:string;sale_price_minor:number;purchase_cost_minor:number;is_active:number}>(
          "SELECT id,name,sale_price_minor,purchase_cost_minor,is_active FROM products WHERE id = ?", [line.productId]);
        if (!product || product.is_active !== 1) throw new Error("A selected product was not found or is inactive.");
        const unitPrice = line.unitPriceMinor ?? product.sale_price_minor;
        const lineDiscount = line.discountMinor ?? 0;
        integer(unitPrice, "Unit sale price"); integer(lineDiscount, "Line discount");
        const gross = Math.round(line.quantityMilli * unitPrice / 1000);
        if (!Number.isSafeInteger(gross) || lineDiscount > gross) throw new Error("Sale line total or discount is invalid.");
        const lineTotal = gross - lineDiscount;
        const current = await tx.get<{quantity_milli:number}>(
          "SELECT COALESCE(SUM(quantity_delta_milli),0) AS quantity_milli FROM stock_movements WHERE product_id = ?", [product.id]);
        const alreadyReserved = reservedByProduct.get(product.id) ?? 0;
        const requestedTotal = alreadyReserved + line.quantityMilli;
        if ((current?.quantity_milli ?? 0) < requestedTotal) throw new Error(`Insufficient stock for ${product.name}.`);
        reservedByProduct.set(product.id, requestedTotal);
        normalized.push({product, quantityMilli:line.quantityMilli, unitPrice, lineDiscount, lineTotal,
          costTotal:Math.round(line.quantityMilli * product.purchase_cost_minor / 1000)});
      }
      const subtotal = normalized.reduce((sum,line)=>sum + line.lineTotal + line.lineDiscount,0);
      const discount = normalized.reduce((sum,line)=>sum + line.lineDiscount,0);
      const total = subtotal - discount;
      const cogs = normalized.reduce((sum,line)=>sum + line.costTotal,0);
      if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(cogs)) throw new Error("Sale totals must be valid and greater than zero.");
      if (paid > total) throw new Error("Paid amount cannot exceed the sale total.");

      await tx.run(`INSERT INTO sales
        (id,receipt_no,customer_id,status,subtotal_minor,discount_minor,tax_minor,total_minor,paid_minor,note,occurred_at,created_at,updated_at)
        VALUES (?,?,?,'posted',?,?,0,?,?,?,?,?,?)`,
        [saleId,receiptNo,input.customerId ?? null,subtotal,discount,total,paid,input.note?.trim() || null,occurredAt,timestamp,timestamp]);

      for (const line of normalized) {
        await tx.run(`INSERT INTO sale_items
          (id,sale_id,product_id,product_name_snapshot,quantity_milli,unit_price_minor,discount_minor,line_total_minor,unit_cost_minor_snapshot)
          VALUES (?,?,?,?,?,?,?,?,?)`,
          [newId(),saleId,line.product.id,line.product.name,line.quantityMilli,line.unitPrice,line.lineDiscount,line.lineTotal,line.product.purchase_cost_minor]);
        await tx.run(`INSERT INTO stock_movements
          (id,product_id,source_type,source_id,quantity_delta_milli,unit_cost_minor_snapshot,reason,occurred_at,created_at)
          VALUES (?,?,'sale',?,?,?,?,?,?)`,
          [newId(),line.product.id,saleId,-line.quantityMilli,line.product.purchase_cost_minor,`Sale ${receiptNo}`,occurredAt,timestamp]);
      }

      let paymentId: string | null = null;
      if (paid > 0) {
        paymentId = newId();
        await tx.run(`INSERT INTO payments
          (id,direction,party_type,party_id,source_type,source_id,amount_minor,method,occurred_at,created_at)
          VALUES (?,'in','customer',?,'sale',?,?,?, ?,?)`,
          [paymentId,input.customerId ?? null,saleId,paid,input.paymentMethod!.trim(),occurredAt,timestamp]);
        if (input.paymentMethod!.trim().toLowerCase() === "cash") {
          const session = await tx.get<{id:string}>("SELECT id FROM cash_sessions WHERE status='open' LIMIT 1");
          if (!session) throw new Error("Open a cash register session before recording a cash sale payment.");
          await tx.run(`INSERT INTO cash_session_entries
            (id,session_id,payment_id,entry_type,direction,amount_minor,reference_type,reference_id,occurred_at,created_at)
            VALUES (?,?,?,'sale_receipt','in',?,'sale',?,?,?)`,
            [newId(),session.id,paymentId,paid,saleId,occurredAt,timestamp]);
        }
      }

      const accountDefs = [
        ["1000","Cash and cash equivalents","asset"],["1100","Accounts receivable","asset"],
        ["1200","Inventory","asset"],["4000","Sales revenue","income"],["5000","Cost of goods sold","expense"],
      ] as const;
      for (const [code,name,type] of accountDefs) await tx.run(
        `INSERT OR IGNORE INTO accounts (id,code,name,account_type,is_system,created_at,updated_at) VALUES (?,?,?,?,1,?,?)`,
        [`system-account-${code}`,code,name,type,timestamp,timestamp]);
      const accounts = await tx.all<{id:string;code:string;account_type:string}>(
        "SELECT id,code,account_type FROM accounts WHERE code IN ('1000','1100','1200','4000','5000')");
      const byCode = new Map(accounts.map(a=>[a.code,a]));
      const expected: Record<string,string> = {"1000":"asset","1100":"asset","1200":"asset","4000":"income","5000":"expense"};
      for (const [code,type] of Object.entries(expected)) if (byCode.get(code)?.account_type !== type) throw new Error(`Account ${code} has an incompatible type.`);
      const journalId = newId();
      await tx.run(`INSERT INTO journal_entries
        (id,entry_no,source_type,source_id,status,description,occurred_at,created_at,updated_at)
        VALUES (?,?, 'sale',?,'draft',?,?,?,?)`,
        [journalId,`SAL-${receiptNo}`,saleId,`Sale ${receiptNo}`,occurredAt,timestamp,timestamp]);
      const addLine = async (code:string,debit:number,credit:number,memo:string) => {
        if (debit || credit) await tx.run(
          "INSERT INTO journal_lines (id,journal_entry_id,account_id,debit_minor,credit_minor,memo) VALUES (?,?,?,?,?,?)",
          [newId(),journalId,byCode.get(code)!.id,debit,credit,memo]);
      };
      await addLine("1000",paid,0,"Payment received");
      await addLine("1100",total-paid,0,"Customer receivable");
      await addLine("4000",0,total,"Sales revenue");
      await addLine("5000",cogs,0,"Cost of goods sold");
      await addLine("1200",0,cogs,"Inventory issued");
      const totals = await tx.get<{debits:number;credits:number}>(
        "SELECT COALESCE(SUM(debit_minor),0) AS debits,COALESCE(SUM(credit_minor),0) AS credits FROM journal_lines WHERE journal_entry_id=?",[journalId]);
      if (!totals || totals.debits !== totals.credits || totals.debits === 0) throw new Error("Sale journal is not balanced; the sale was rolled back.");
      await tx.run("UPDATE journal_entries SET status='posted',posted_at=?,updated_at=? WHERE id=?",[timestamp,timestamp,journalId]);
      await tx.run(`INSERT INTO audit_events (id,entity_type,entity_id,action,payload_json,occurred_at,actor)
        VALUES (?,'sale',?,'posted',?,?,'owner')`,
        [newId(),saleId,JSON.stringify({receiptNo,totalMinor:total,paidMinor:paid,cogsMinor:cogs,lineCount:normalized.length}),timestamp]);
      await tx.run(`INSERT INTO sync_outbox (operation_id,entity_type,entity_id,operation_type,payload_json,created_at)
        VALUES (?,'sale',?,'sale.posted',?,?)`,
        [newId(),saleId,JSON.stringify({saleId,receiptNo,customerId:input.customerId ?? null,subtotalMinor:subtotal,discountMinor:discount,totalMinor:total,paidMinor:paid,paymentMethod:paid ? input.paymentMethod!.trim() : null,occurredAt,note:input.note?.trim() || null,lines:normalized.map(line=>({productId:line.product.id,quantityMilli:line.quantityMilli,unitPriceMinor:line.unitPrice,discountMinor:line.lineDiscount,lineTotalMinor:line.lineTotal,unitCostMinor:line.product.purchase_cost_minor}))}),timestamp]);
      const sale = await tx.get<LocalSale>("SELECT * FROM sales WHERE id=?",[saleId]);
      if (!sale) throw new Error("Sale was posted but could not be read back.");
      return sale;
    });
  }

  list(limit=100,offset=0): Promise<LocalSale[]> {
    if (!Number.isSafeInteger(limit)||limit<1||limit>500) throw new Error("Sale page size must be between 1 and 500.");
    if (!Number.isSafeInteger(offset)||offset<0) throw new Error("Sale offset must be non-negative.");
    return this.db.all<LocalSale>("SELECT * FROM sales WHERE status='posted' ORDER BY occurred_at DESC,created_at DESC LIMIT ? OFFSET ?",[limit,offset]);
  }
}
