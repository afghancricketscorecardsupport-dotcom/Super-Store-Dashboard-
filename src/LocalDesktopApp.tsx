import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { getLocalStore, type LocalStore } from "./lib/local-db/local-store";
import type { LocalBusinessProfile, LocalCategory } from "./lib/local-db/workspace-repository";
import type { LocalProduct } from "./lib/local-db/product-repository";
import type { LocalParty, PartyKind } from "./lib/local-db/party-repository";

function formatMoney(minor: number, profile: LocalBusinessProfile): string {
  return new Intl.NumberFormat("ps-AF", {
    style: "currency",
    currency: profile.base_currency,
    minimumFractionDigits: profile.currency_exponent,
    maximumFractionDigits: profile.currency_exponent,
  }).format(minor / (10 ** profile.currency_exponent));
}

export default function LocalDesktopApp() {
  const [store, setStore] = useState<LocalStore | null>(null);
  const [profile, setProfile] = useState<LocalBusinessProfile | null>(null);
  const [products, setProducts] = useState<LocalProduct[]>([]);
  const [stockBalances, setStockBalances] = useState<Record<string, number>>({});
  const [stockProductId, setStockProductId] = useState("");
  const [stockDirection, setStockDirection] = useState<"in" | "out">("in");
  const [stockQuantity, setStockQuantity] = useState("");
  const [stockReason, setStockReason] = useState("");
  const [categories, setCategories] = useState<LocalCategory[]>([]);
  const [categoryName, setCategoryName] = useState("");
  const [productCategoryId, setProductCategoryId] = useState("");
  const [customers, setCustomers] = useState<LocalParty[]>([]);
  const [suppliers, setSuppliers] = useState<LocalParty[]>([]);
  const [purchaseReference, setPurchaseReference] = useState("");
  const [purchaseSupplierId, setPurchaseSupplierId] = useState("");
  const [purchasePaid, setPurchasePaid] = useState("");
  const [purchaseMethod, setPurchaseMethod] = useState("cash");
  const [purchaseNote, setPurchaseNote] = useState("");
  const [purchaseLines, setPurchaseLines] = useState([{ productId: "", quantity: "1", unitCost: "" }]);
  const [saleReceipt, setSaleReceipt] = useState("");
  const [saleCustomerId, setSaleCustomerId] = useState("");
  const [salePaid, setSalePaid] = useState("");
  const [saleMethod, setSaleMethod] = useState("cash");
  const [saleLines, setSaleLines] = useState([{ productId: "", quantity: "1" }]);
  const [sales, setSales] = useState<Awaited<ReturnType<LocalStore["sales"]["list"]>>>([]);
  const [salesReturns,setSalesReturns] = useState<Awaited<ReturnType<LocalStore["salesReturns"]["list"]>>>([]);
  const [returnSaleId,setReturnSaleId] = useState("");
  const [returnItems,setReturnItems] = useState<Awaited<ReturnType<LocalStore["salesReturns"]["saleItems"]>>>([]);
  const [returnItemId,setReturnItemId] = useState("");
  const [returnQuantity,setReturnQuantity] = useState("1");
  const [returnRefund,setReturnRefund] = useState("");
  const [returnMethod,setReturnMethod] = useState("cash");
  const [returnReason,setReturnReason] = useState("");
  const [returnRestock,setReturnRestock] = useState(true);
  const [cashSession, setCashSession] = useState<Awaited<ReturnType<LocalStore["cash"]["current"]>>>(null);
  const [cashSessions, setCashSessions] = useState<Awaited<ReturnType<LocalStore["cash"]["list"]>>>([]);
  const [cashEntries, setCashEntries] = useState<Awaited<ReturnType<LocalStore["cash"]["entries"]>>>([]);
  const [cashSessionNo, setCashSessionNo] = useState("");
  const [cashOpening, setCashOpening] = useState("0");
  const [cashActual, setCashActual] = useState("");
  const [cashDirection, setCashDirection] = useState<"in"|"out">("in");
  const [cashAmount, setCashAmount] = useState("");
  const [cashReason, setCashReason] = useState("");
  const [expenses, setExpenses] = useState<Awaited<ReturnType<LocalStore["expenses"]["list"]>>>([]);
  const [expenseTitle, setExpenseTitle] = useState("");
  const [expenseCategory, setExpenseCategory] = useState("عمومي");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseMethod, setExpenseMethod] = useState("cash");
  const [expenseNote, setExpenseNote] = useState("");
  const [purchases, setPurchases] = useState<Awaited<ReturnType<LocalStore["purchases"]["list"]>>>([]);
  const [partyKind, setPartyKind] = useState<PartyKind>("customer");
  const [partyName, setPartyName] = useState("");
  const [partyPhone, setPartyPhone] = useState("");
  const [partyAddress, setPartyAddress] = useState("");
  const [partySearch, setPartySearch] = useState("");
  const [search, setSearch] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [currency, setCurrency] = useState("AFN");
  const [productName, setProductName] = useState("");
  const [sku, setSku] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [purchaseCost, setPurchaseCost] = useState("");
  const [unit, setUnit] = useState("piece");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reportFrom, setReportFrom] = useState(new Date().toISOString().slice(0, 8) + "01");
  const [reportTo, setReportTo] = useState(new Date().toISOString().slice(0, 10));
  const [profitLoss, setProfitLoss] = useState<Awaited<ReturnType<LocalStore["reports"]["profitAndLoss"]>> | null>(null);
  const [inventoryReport, setInventoryReport] = useState<Awaited<ReturnType<LocalStore["reports"]["inventoryValuation"]>>>([]);
  const [balanceReport, setBalanceReport] = useState<Awaited<ReturnType<LocalStore["reports"]["balances"]>> | null>(null);
  const [partyBalances, setPartyBalances] = useState<Awaited<ReturnType<LocalStore["reports"]["partyBalances"]>> | null>(null);

  const loadCategories = useCallback(async (activeStore: LocalStore) => {
    setCategories(await activeStore.workspace.listCategories());
  }, []);

  const loadProducts = useCallback(async (activeStore: LocalStore, term = "") => {
    const rows = await activeStore.products.list(term, 200, 0);
    setProducts(rows);
    const balances = await Promise.all(rows.map(product => activeStore.products.stockBalance(product.id)));
    setStockBalances(Object.fromEntries(balances.map(balance => [balance.productId, balance.quantityMilli])));
    setStockProductId(current => current || rows[0]?.id || "");
  }, []);

  const loadPurchases = useCallback(async (activeStore: LocalStore) => {
    setPurchases(await activeStore.purchases.list(100, 0));
  }, []);

  const loadSalesReturns = useCallback(async (activeStore: LocalStore) => {
    setSalesReturns(await activeStore.salesReturns.list(100, 0));
  }, []);

  const loadSales = useCallback(async (activeStore: LocalStore) => {
    setSales(await activeStore.sales.list(100, 0));
  }, []);
  const loadCash = useCallback(async (activeStore: LocalStore) => {
    const current = await activeStore.cash.current();
    setCashSession(current);
    setCashSessions(await activeStore.cash.list(30));
    setCashEntries(current ? await activeStore.cash.entries(current.id) : []);
  }, []);
  const loadExpenses = useCallback(async (activeStore: LocalStore) => {
    setExpenses(await activeStore.expenses.list(100,0));
  }, []);


  const loadParties = useCallback(async (activeStore: LocalStore, kind: PartyKind, term = "") => {
    const rows = await activeStore.parties.list(kind, term, 200, 0);
    if (kind === "customer") setCustomers(rows); else setSuppliers(rows);
  }, []);

  useEffect(() => {
    let active = true;
    getLocalStore().then(async localStore => {
      const business = await localStore.workspace.getBusinessProfile();
      if (!active) return;
      setStore(localStore);
      setProfile(business ?? null);
      if (business) {
        await Promise.all([loadProducts(localStore), loadCategories(localStore), loadParties(localStore, "customer"), loadParties(localStore, "supplier"), loadPurchases(localStore), loadSales(localStore), loadSalesReturns(localStore), loadCash(localStore), loadExpenses(localStore)]);
      }
    }).catch(err => {
      if (active) setError(err instanceof Error ? err.message : "د محلي ډیټابېس لوستل ناکام شول.");
    });
    return () => { active = false; };
  }, [loadProducts, loadParties, loadCategories, loadPurchases, loadSales, loadSalesReturns, loadCash, loadExpenses]);

  async function refreshReports() {
    if (!store) return;
    setBusy(true); setError("");
    try {
      const [pl, inventory, balances, parties] = await Promise.all([
        store.reports.profitAndLoss(reportFrom, reportTo),
        store.reports.inventoryValuation(),
        store.reports.balances(),
        store.reports.partyBalances(),
      ]);
      setProfitLoss(pl); setInventoryReport(inventory); setBalanceReport(balances); setPartyBalances(parties);
      setNotice("راپورونه د محلي ډیټابېس له ثبتونو تازه شول.");
    } catch (err) { setError(err instanceof Error ? err.message : "راپورونه ونه لوستل شول."); }
    finally { setBusy(false); }
  }

  const currencyExponent = profile?.currency_exponent ?? 2;
  const multiplier = useMemo(() => 10 ** currencyExponent, [currencyExponent]);

  async function saveBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const saved = await store.workspace.saveBusinessProfile({
        businessName, baseCurrency: currency, currencyExponent: 2, timezone: "Asia/Kabul",
      });
      setProfile(saved);
      setNotice("د کاروبار معلومات په همدې کمپیوټر کې خوندي شول.");
      await Promise.all([loadProducts(store), loadCategories(store), loadParties(store, "customer"), loadParties(store, "supplier"), loadPurchases(store), loadSales(store), loadSalesReturns(store), loadCash(store), loadExpenses(store)]);
    } catch (err) { setError(err instanceof Error ? err.message : "معلومات خوندي نه شول."); }
    finally { setBusy(false); }
  }

  async function addCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await store.workspace.createCategory(categoryName);
      setCategoryName("");
      await loadCategories(store);
      setNotice("د توکي کټګوري په محلي ډیټابېس کې ثبت شوه.");
    } catch (err) { setError(err instanceof Error ? err.message : "کټګوري ثبت نه شوه."); }
    finally { setBusy(false); }
  }

  async function addProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store || !profile) return;
    const sale = Number(salePrice);
    const cost = purchaseCost.trim() ? Number(purchaseCost) : 0;
    if (!Number.isFinite(sale) || sale < 0 || !Number.isFinite(cost) || cost < 0 ||
        !Number.isSafeInteger(Math.round(sale * multiplier)) ||
        !Number.isSafeInteger(Math.round(cost * multiplier))) {
      setError("د پلور او پېرود بیې باید سمې او له صفر څخه کمې نه وي."); return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await store.products.create({
        name: productName, sku: sku || null, categoryId: productCategoryId || null, unitName: unit,
        salePriceMinor: Math.round(sale * multiplier),
        purchaseCostMinor: Math.round(cost * multiplier),
      });
      setProductName(""); setSku(""); setSalePrice(""); setPurchaseCost(""); setProductCategoryId("");
      await loadProducts(store, search);
      setNotice("توکی په محلي ډیټابېس کې ثبت شو.");
    } catch (err) { setError(err instanceof Error ? err.message : "توکی ثبت نه شو."); }
    finally { setBusy(false); }
  }

  async function adjustStock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store || !stockProductId) return;
    const quantity = Number(stockQuantity);
    const quantityMilli = Math.round(quantity * 1000);
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isSafeInteger(quantityMilli) || quantityMilli <= 0 || Math.abs(quantity * 1000 - quantityMilli) > 1e-7) {
      setError("مقدار باید له صفر څخه زیات وي او تر درې اعشاریه ځایونو پورې وي."); return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const delta = stockDirection === "in" ? quantityMilli : -quantityMilli;
      await store.products.adjustStock(stockProductId, delta, stockReason);
      setStockQuantity(""); setStockReason("");
      await loadProducts(store, search);
      setNotice(stockDirection === "in" ? "موجودي زیاته او بدلون ثبت شو." : "موجودي کمه او بدلون ثبت شو.");
    } catch (err) { setError(err instanceof Error ? err.message : "د موجودۍ بدلون ثبت نه شو."); }
    finally { setBusy(false); }
  }

  async function savePurchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store || !profile) return;
    const lines = purchaseLines.map(line => {
      const quantity = Number(line.quantity);
      const cost = Number(line.unitCost);
      return { productId: line.productId, quantityMilli: Math.round(quantity * 1000), unitCostMinor: Math.round(cost * multiplier), quantityValid: Number.isFinite(quantity) && quantity > 0 && Number.isSafeInteger(quantity * 1000) && Math.abs(quantity * 1000 - Math.round(quantity * 1000)) < 1e-7, costValid: Number.isFinite(cost) && cost >= 0 && Number.isSafeInteger(cost * multiplier) };
    });
    if (lines.some(line => !line.productId || !line.quantityValid || !line.costValid)) {
      setError("د پېرود هر توکی، مقدار او د واحد لګښت په سمه توګه ولیکئ."); return;
    }
    const paid = purchasePaid.trim() ? Number(purchasePaid) : 0;
    if (!Number.isFinite(paid) || paid < 0 || !Number.isSafeInteger(paid * multiplier)) {
      setError("ورکړل شوې پیسې سمې ولیکئ."); return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await store.purchases.createPosted({
        referenceNo: purchaseReference, supplierId: purchaseSupplierId || null,
        paidMinor: Math.round(paid * multiplier), paymentMethod: purchaseMethod,
        note: purchaseNote || null,
        lines: lines.map(({productId, quantityMilli, unitCostMinor}) => ({productId, quantityMilli, unitCostMinor})),
      });
      setPurchaseReference(""); setPurchaseSupplierId(""); setPurchasePaid(""); setPurchaseNote("");
      setPurchaseLines([{ productId: "", quantity: "1", unitCost: "" }]);
      await Promise.all([loadPurchases(store), loadProducts(store, search)]);
      setNotice("پېرود ثبت شو؛ موجودي، تادیه او حسابداري په یوه محلي معامله کې تازه شول.");
    } catch (err) { setError(err instanceof Error ? err.message : "پېرود ثبت نه شو."); }
    finally { setBusy(false); }
  }

  async function saveSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store || !profile) return;
    const lines = saleLines.map(line => {
      const quantity = Number(line.quantity);
      const quantityMilli = Math.round(quantity * 1000);
      return { productId: line.productId, quantityMilli, valid: Number.isFinite(quantity) && quantity > 0 && Number.isSafeInteger(quantityMilli) && Math.abs(quantity * 1000 - quantityMilli) < 1e-7 };
    });
    if (lines.some(line => !line.productId || !line.valid)) { setError("د پلور هر توکی او مقدار په سمه توګه وټاکئ."); return; }
    const paid = salePaid.trim() ? Number(salePaid) : 0;
    if (!Number.isFinite(paid) || paid < 0 || !Number.isSafeInteger(paid * multiplier)) { setError("ترلاسه شوې پیسې سمې ولیکئ."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      await store.sales.createPosted({ receiptNo: saleReceipt, customerId: saleCustomerId || null, paidMinor: Math.round(paid * multiplier), paymentMethod: saleMethod, lines: lines.map(({productId,quantityMilli})=>({productId,quantityMilli})) });
      setSaleReceipt(""); setSaleCustomerId(""); setSalePaid(""); setSaleLines([{productId:"",quantity:"1"}]);
      await Promise.all([loadSales(store),loadProducts(store,search)]);
      setNotice("پلور ثبت شو؛ موجودي، ترلاسه شوې پیسې او حسابداري په یوه محلي معامله کې تازه شول.");
    } catch (err) { setError(err instanceof Error ? err.message : "پلور ثبت نه شو."); }
    finally { setBusy(false); }
  }


  async function selectReturnSale(saleId: string) {
    setReturnSaleId(saleId);
    setReturnItemId("");
    setReturnRefund("");
    if (!store || !saleId) { setReturnItems([]); return; }
    try {
      setReturnItems(await store.salesReturns.saleItems(saleId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "د رسید توکي ونه لوستل شول.");
    }
  }

  async function saveSalesReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store || !profile || !returnSaleId || !returnItemId) return;
    const item = returnItems.find(row => row.id === returnItemId);
    const quantity = Number(returnQuantity);
    const refund = Number(returnRefund);
    const quantityMilli = Math.round(quantity * 1000);
    if (!item || !Number.isFinite(quantity) || quantity <= 0 ||
        !Number.isSafeInteger(quantityMilli) || Math.abs(quantity * 1000 - quantityMilli) > 1e-7 ||
        quantityMilli > item.quantity_milli - item.returned_quantity_milli) {
      setError("د بېرته اخیستلو مقدار د اصلي رسید له پاتې مقدار سره برابر نه دی."); return;
    }
    if (!Number.isFinite(refund) || refund < 0 || !Number.isSafeInteger(refund * multiplier)) {
      setError("د بېرته ورکړې پیسې په سمه توګه ولیکئ."); return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await store.salesReturns.createPosted({
        returnNo: "RET-" + Date.now(),
        saleId: returnSaleId,
        lines: [{ saleItemId: returnItemId, quantityMilli, restock: returnRestock }],
        refundMinor: Math.round(refund * multiplier),
        refundMethod: returnMethod,
        reason: returnReason || null,
      });
      setReturnQuantity("1"); setReturnRefund(""); setReturnReason("");
      setReturnItemId("");
      await Promise.all([loadSalesReturns(store), loadSales(store), loadProducts(store, search), loadCash(store)]);
      setReturnItems(await store.salesReturns.saleItems(returnSaleId));
      setNotice("د پلور بېرته اخیستل ثبت شول؛ موجودي، صندوق او حسابداري تازه شول.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "بېرته اخیستل ثبت نه شول.");
    } finally { setBusy(false); }
  }

  async function openCashSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(!store||!profile)return;
    const amount=Number(cashOpening);
    if(!Number.isFinite(amount)||amount<0||!Number.isSafeInteger(amount*multiplier)){setError("د صندوق د پیل اندازه سمه ولیکئ.");return;}
    setBusy(true);setError("");setNotice("");
    try{await store.cash.open(cashSessionNo,Math.round(amount*multiplier));setCashSessionNo("");setCashOpening("0");await loadCash(store);setNotice("د نغدو صندوق ناسته پرانیستل شوه.");}
    catch(err){setError(err instanceof Error?err.message:"صندوق پرانیستل نه شو.");}
    finally{setBusy(false);}
  }
  async function recordCashMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!store)return;
    const amount=Number(cashAmount);
    if(!Number.isFinite(amount)||amount<=0||!Number.isSafeInteger(amount*multiplier)||!cashReason.trim()){setError("مبلغ او دلیل په سمه توګه ولیکئ.");return;}
    setBusy(true);setError("");setNotice("");
    try{await store.cash.recordMovement(cashDirection,Math.round(amount*multiplier),cashReason);setCashAmount("");setCashReason("");await loadCash(store);setNotice("د صندوق نغدي حرکت ثبت شو.");}
    catch(err){setError(err instanceof Error?err.message:"حرکت ثبت نه شو.");}
    finally{setBusy(false);}
  }
  async function closeCashSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!store||!profile)return;
    const amount=Number(cashActual);
    if(!Number.isFinite(amount)||amount<0||!Number.isSafeInteger(amount*multiplier)){setError("د صندوق د تړلو حقیقي مبلغ سم ولیکئ.");return;}
    setBusy(true);setError("");setNotice("");
    try{const closed=await store.cash.close(Math.round(amount*multiplier));setCashActual("");await loadCash(store);setNotice("صندوق وتړل شو. د تمه شوې او حقیقي نغدې توپیر: "+formatMoney(closed.difference_minor??0,profile));}
    catch(err){setError(err instanceof Error?err.message:"صندوق وتړل نه شو.");}
    finally{setBusy(false);}
  }

  async function saveExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!store||!profile)return;
    const amount=Number(expenseAmount);
    if(!Number.isFinite(amount)||amount<=0||!Number.isSafeInteger(amount*multiplier)){setError("د لګښت اندازه سمه ولیکئ.");return;}
    setBusy(true);setError("");setNotice("");
    try{await store.expenses.createPosted({title:expenseTitle,category:expenseCategory,amountMinor:Math.round(amount*multiplier),method:expenseMethod,note:expenseNote||null});setExpenseTitle("");setExpenseAmount("");setExpenseNote("");await Promise.all([loadExpenses(store),loadCash(store)]);setNotice("لګښت ثبت شو او حسابداري ورسره تازه شوه.");}
    catch(err){setError(err instanceof Error?err.message:"لګښت ثبت نه شو.");}
    finally{setBusy(false);}
  }
  async function addParty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!store) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await store.parties.create(partyKind, {
        name: partyName, phone: partyPhone || null, address: partyAddress || null,
      });
      setPartyName(""); setPartyPhone(""); setPartyAddress("");
      await loadParties(store, partyKind, partySearch);
      setNotice(partyKind === "customer" ? "مشتری په محلي ډیټابېس کې ثبت شو." : "عرضه‌کوونکی په محلي ډیټابېس کې ثبت شو.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "ریکارډ ثبت نه شو.");
    } finally { setBusy(false); }
  }

  return <div className="local-shell" dir="rtl">
    <header className="local-topbar">
      <div className="local-brand"><span className="local-mark">S</span><div><strong>Super Store</strong><small>محلي او آفلاین مدیریت</small></div></div>
      <div className="local-status"><span className="local-status-dot"/> محلي ډیټابېس فعال · انټرنېټ ته اړتیا نشته</div>
    </header>
    <main className="local-content">
      {!profile ? <section className="local-card local-setup">
        <span className="local-eyebrow">لومړی ګام</span><h1>خپل کاروبار تنظیم کړئ</h1>
        <p>دا معلومات یوازې د همدې کمپیوټر په شخصي ډیټابېس کې ساتل کېږي.</p>
        <form onSubmit={saveBusiness}>
          <label>د کاروبار نوم<input required maxLength={160} value={businessName} onChange={e=>setBusinessName(e.target.value)} placeholder="لکه: احمدي مارکېټ"/></label>
          <label>اساسي اسعار<select value={currency} onChange={e=>setCurrency(e.target.value)}><option value="AFN">افغانۍ (AFN)</option><option value="USD">امریکايي ډالر (USD)</option><option value="PKR">پاکستانۍ کلدارې (PKR)</option><option value="EUR">یورو (EUR)</option><option value="INR">هندي روپۍ (INR)</option></select></label>
          {error && <p className="local-error" role="alert">{error}</p>}
          <button className="local-primary" disabled={busy || !store}>{busy ? "خوندي کېږي…" : "تنظیمات خوندي کړئ"}</button>
        </form>
      </section> : <>
        <section className="local-welcome"><div><span className="local-eyebrow">د مالک کاري ځای</span><h1>{profile.business_name}</h1><p>ستاسې معلومات په دې وسیله کې محلي ساتل کېږي.</p></div><span className="local-currency">{profile.base_currency}</span></section>
                
        <section className="local-card">
          <div className="local-section-head"><div><h2>د لګښتونو مدیریت</h2><p>د کاروبار لګښتونه، د تادیې طریقه او حسابداري ثبت کړئ.</p></div><span className="local-currency">{expenses.length} لګښتونه</span></div>
          <form className="local-purchase-form" onSubmit={saveExpense}>
            <label>د لګښت عنوان<input required maxLength={160} value={expenseTitle} onChange={e=>setExpenseTitle(e.target.value)} placeholder="لکه: د دوکان کرایه"/></label>
            <label>کټګوري<input required maxLength={100} value={expenseCategory} onChange={e=>setExpenseCategory(e.target.value)} placeholder="لکه: کرایه، برېښنا، ترانسپورت"/></label>
            <label>مبلغ ({profile.base_currency})<input required type="number" min={1/multiplier} step={1/multiplier} value={expenseAmount} onChange={e=>setExpenseAmount(e.target.value)}/></label>
            <label>د تادیې طریقه<select value={expenseMethod} onChange={e=>setExpenseMethod(e.target.value)}><option value="cash">نغدې</option><option value="bank_transfer">بانکي لېږد</option><option value="card">کارت</option><option value="other">نور</option></select></label>
            <label>یادښت<input maxLength={500} value={expenseNote} onChange={e=>setExpenseNote(e.target.value)} placeholder="اختیاري"/></label>
            <button className="local-primary" disabled={busy}>لګښت ثبت کړئ</button>
          </form>
          {expenses.length>0?<div className="local-table-wrap"><table><thead><tr><th>عنوان</th><th>کټګوري</th><th>مبلغ</th><th>نېټه</th></tr></thead><tbody>{expenses.map(item=><tr key={item.id}><td>{item.title}</td><td>{item.category}</td><td>{formatMoney(item.amount_minor,profile)}</td><td>{new Date(item.occurred_at).toLocaleDateString("ps-AF")}</td></tr>)}</tbody></table></div>:<div className="local-empty">تر اوسه لګښت نه دی ثبت شوی.</div>}
        </section>
<section className="local-card">
          <div className="local-section-head"><div><h2>د توکو کټګورۍ</h2><p>د توکو د منظم وېش لپاره کټګورۍ جوړې کړئ.</p></div><span className="local-currency">{categories.length} کټګورۍ</span></div>
          <form className="local-category-form" onSubmit={addCategory}>
            <label>د کټګورۍ نوم<input required maxLength={100} value={categoryName} onChange={e=>setCategoryName(e.target.value)} placeholder="لکه: خوراکي توکي"/></label>
            <button className="local-primary" disabled={busy || !categoryName.trim()}>{busy ? "ثبتېږي…" : "کټګوري ثبت کړئ"}</button>
          </form>
          {categories.length ? <div className="local-category-list">{categories.map(category=><span key={category.id}>{category.name}</span>)}</div> : <div className="local-empty">تر اوسه کټګوري نه ده جوړه شوې.</div>}
        </section>
<section className="local-card">
          <div className="local-section-head"><div><h2>نوی توکی ثبتول</h2><p>د محصول بنسټیز معلومات او بیې</p></div></div>
          <form className="local-product-form" onSubmit={addProduct}>
            <label>د توکي نوم<input required maxLength={180} value={productName} onChange={e=>setProductName(e.target.value)} placeholder="د توکي نوم"/></label>
            <label>SKU / کوډ<input maxLength={80} value={sku} onChange={e=>setSku(e.target.value)} placeholder="اختیاري"/></label>
            <label>کټګوري<select value={productCategoryId} onChange={e=>setProductCategoryId(e.target.value)}><option value="">بې‌کټګورۍ</option>{categories.map(category=><option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label>واحد<select value={unit} onChange={e=>setUnit(e.target.value)}><option value="piece">دانه</option><option value="kg">کیلوګرام</option><option value="liter">لیتر</option><option value="box">بکس</option><option value="pack">پاکټ</option></select></label>
            <label>د پلور بیه ({profile.base_currency})<input required type="number" min="0" step={1/multiplier} value={salePrice} onChange={e=>setSalePrice(e.target.value)} placeholder="0.00"/></label>
            <label>د پېرود لګښت ({profile.base_currency})<input type="number" min="0" step={1/multiplier} value={purchaseCost} onChange={e=>setPurchaseCost(e.target.value)} placeholder="0.00"/></label>
            <button className="local-primary" disabled={busy}>{busy ? "ثبتېږي…" : "توکی ثبت کړئ"}</button>
          </form>
        </section>
        <section className="local-card">
          <div className="local-section-head"><div><h2>د توکو پېرود ثبتول</h2><p>پېرود په یوه معامله کې ثبتېږي او موجودي، تادیه او حسابداري ورسره تازه کېږي.</p></div></div>
          <form className="local-purchase-form" onSubmit={savePurchase}>
            <label>د پېرود شمېره<input required maxLength={80} value={purchaseReference} onChange={e=>setPurchaseReference(e.target.value)} placeholder="لکه PUR-0001"/></label>
            <label>عرضه‌کوونکی<select value={purchaseSupplierId} onChange={e=>setPurchaseSupplierId(e.target.value)}><option value="">عمومي / بې عرضه‌کوونکي</option>{suppliers.map(supplier=><option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
            <div className="local-purchase-lines">
              {purchaseLines.map((line,index)=><div className="local-purchase-line" key={index}>
                <label>توکی<select required value={line.productId} onChange={e=>setPurchaseLines(rows=>rows.map((row,i)=>i===index?{...row,productId:e.target.value}:row))}><option value="">توکی وټاکئ</option>{products.map(product=><option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
                <label>مقدار<input required type="number" min="0.001" step="0.001" value={line.quantity} onChange={e=>setPurchaseLines(rows=>rows.map((row,i)=>i===index?{...row,quantity:e.target.value}:row))}/></label>
                <label>د واحد پېرود لګښت ({profile.base_currency})<input required type="number" min="0" step={1/multiplier} value={line.unitCost} onChange={e=>setPurchaseLines(rows=>rows.map((row,i)=>i===index?{...row,unitCost:e.target.value}:row))}/></label>
                <button type="button" className="local-secondary" disabled={purchaseLines.length===1} onClick={()=>setPurchaseLines(rows=>rows.filter((_,i)=>i!==index))}>حذف</button>
              </div>)}
              <button type="button" className="local-secondary" onClick={()=>setPurchaseLines(rows=>[...rows,{productId:"",quantity:"1",unitCost:""}])}>+ بل توکی زیاتول</button>
            </div>
            <label>ورکړل شوې پیسې ({profile.base_currency})<input type="number" min="0" step={1/multiplier} value={purchasePaid} onChange={e=>setPurchasePaid(e.target.value)} placeholder="که پور وي، صفر پرېږدئ"/></label>
            <label>د تادیې طریقه<select value={purchaseMethod} onChange={e=>setPurchaseMethod(e.target.value)}><option value="cash">نغدې</option><option value="bank_transfer">بانکي لېږد</option><option value="card">کارت</option><option value="other">نور</option></select></label>
            <label>یادښت<input maxLength={500} value={purchaseNote} onChange={e=>setPurchaseNote(e.target.value)} placeholder="اختیاري"/></label>
            <button className="local-primary" disabled={busy || !products.length}>{busy ? "ثبتېږي…" : "پېرود نهایي ثبتول"}</button>
          </form>
          <div className="local-section-head"><div><h3>وروستي پېرودونه</h3><p>{purchases.length} ریکارډونه</p></div></div>
          {purchases.length ? <div className="local-table-wrap"><table><thead><tr><th>شمېره</th><th>نېټه</th><th>ټول مبلغ</th><th>ورکړل شوي</th><th>پاتې پور</th></tr></thead><tbody>{purchases.map(p=><tr key={p.id}><td>{p.reference_no}</td><td>{new Date(p.occurred_at).toLocaleDateString("ps-AF")}</td><td>{formatMoney(p.total_minor,profile)}</td><td>{formatMoney(p.paid_minor,profile)}</td><td>{formatMoney(p.total_minor-p.paid_minor,profile)}</td></tr>)}</tbody></table></div> : <div className="local-empty">تر اوسه پېرود نه دی ثبت شوی.</div>}
        </section>

        <section className="local-card">
          <div className="local-section-head"><div><h2>د خرڅلاو / POS برخه</h2><p>پلور، د موجودۍ کموالی، ترلاسه شوې پیسې او حسابداري په یوه محلي معامله کې ثبتېږي.</p></div></div>
          <form className="local-purchase-form" onSubmit={saveSale}>
            <label>د رسید شمېره<input required maxLength={80} value={saleReceipt} onChange={e=>setSaleReceipt(e.target.value)} placeholder="لکه SALE-0001"/></label>
            <label>مشتری<select value={saleCustomerId} onChange={e=>setSaleCustomerId(e.target.value)}><option value="">عمومي مشتری</option>{customers.map(customer=><option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label>
            <div className="local-purchase-lines">
              {saleLines.map((line,index)=><div className="local-purchase-line" key={index}>
                <label>توکی<select required value={line.productId} onChange={e=>setSaleLines(rows=>rows.map((row,i)=>i===index?{...row,productId:e.target.value}:row))}><option value="">توکی وټاکئ</option>{products.map(product=><option key={product.id} value={product.id}>{product.name} · {formatMoney(product.sale_price_minor,profile)}</option>)}</select></label>
                <label>مقدار<input required type="number" min="0.001" step="0.001" value={line.quantity} onChange={e=>setSaleLines(rows=>rows.map((row,i)=>i===index?{...row,quantity:e.target.value}:row))}/></label>
                <button type="button" className="local-secondary" disabled={saleLines.length===1} onClick={()=>setSaleLines(rows=>rows.filter((_,i)=>i!==index))}>حذف</button>
              </div>)}
              <button type="button" className="local-secondary" onClick={()=>setSaleLines(rows=>[...rows,{productId:"",quantity:"1"}])}>+ بل توکی زیاتول</button>
            </div>
            <label>ترلاسه شوې پیسې ({profile.base_currency})<input type="number" min="0" step={1/multiplier} value={salePaid} onChange={e=>setSalePaid(e.target.value)} placeholder="د پور لپاره صفر پرېږدئ"/></label>
            <label>د تادیې طریقه<select value={saleMethod} onChange={e=>setSaleMethod(e.target.value)}><option value="cash">نغدې</option><option value="bank_transfer">بانکي لېږد</option><option value="card">کارت</option><option value="other">نور</option></select></label>
            <button className="local-primary" disabled={busy || !products.length}>{busy ? "ثبتېږي…" : "پلور نهایي ثبتول"}</button>
          </form>
          <div className="local-section-head"><div><h3>وروستي پلورونه</h3><p>{sales.length} ریکارډونه</p></div></div>
          {sales.length ? <div className="local-table-wrap"><table><thead><tr><th>رسید</th><th>نېټه</th><th>ټول مبلغ</th><th>ترلاسه شوي</th><th>پاتې پور</th></tr></thead><tbody>{sales.map(s=><tr key={s.id}><td>{s.receipt_no}</td><td>{new Date(s.occurred_at).toLocaleDateString("ps-AF")}</td><td>{formatMoney(s.total_minor,profile)}</td><td>{formatMoney(s.paid_minor,profile)}</td><td>{formatMoney(s.total_minor-s.paid_minor,profile)}</td></tr>)}</tbody></table></div> : <div className="local-empty">تر اوسه پلور نه دی ثبت شوی.</div>}
        </section>

        <section className="local-card">
          <div className="local-section-head"><div><h2>د پلور بېرته اخیستل</h2><p>د اصلي رسید له مخې توکی بېرته واخلئ؛ موجودي او حسابداري په یوه معامله کې ثبتېږي.</p></div><span className="local-currency">{salesReturns.length} بېرته اخیستل</span></div>
          <form className="local-purchase-form" onSubmit={saveSalesReturn}>
            <label>اصلي رسید<select required value={returnSaleId} onChange={e=>void selectReturnSale(e.target.value)}><option value="">رسید وټاکئ</option>{sales.map(s=><option key={s.id} value={s.id}>{s.receipt_no} · {formatMoney(s.total_minor,profile)}</option>)}</select></label>
            <label>د رسید توکی<select required value={returnItemId} onChange={e=>setReturnItemId(e.target.value)}><option value="">توکی وټاکئ</option>{returnItems.filter(i=>i.quantity_milli>i.returned_quantity_milli).map(i=><option key={i.id} value={i.id}>{i.product_name_snapshot} · پاتې مقدار {((i.quantity_milli-i.returned_quantity_milli)/1000).toLocaleString()}</option>)}</select></label>
            <label>بېرته اخیستل کېدونکی مقدار<input required type="number" min="0.001" step="0.001" value={returnQuantity} onChange={e=>setReturnQuantity(e.target.value)}/></label>
            <label>بېرته ورکول کېدونکې پیسې ({profile.base_currency})<input required type="number" min="0" step={1/multiplier} value={returnRefund} onChange={e=>setReturnRefund(e.target.value)}/></label>
            <label>د پیسو د بېرته ورکولو طریقه<select value={returnMethod} onChange={e=>setReturnMethod(e.target.value)}><option value="cash">نغدې</option><option value="bank_transfer">بانکي لېږد</option><option value="card">کارت</option><option value="other">نور</option></select></label>
            <label>د توکي حالت<select value={returnRestock?"yes":"no"} onChange={e=>setReturnRestock(e.target.value==="yes")}><option value="yes">بېرته موجودۍ ته ورزیات شي</option><option value="no">موجودۍ ته دې نه ورزیاتېږي</option></select></label>
            <label>د بېرته اخیستلو دلیل<input maxLength={240} value={returnReason} onChange={e=>setReturnReason(e.target.value)} placeholder="اختیاري"/></label>
            <button className="local-primary" disabled={busy||!returnItemId}>{busy?"ثبتېږي…":"بېرته اخیستل ثبت کړئ"}</button>
          </form>
          {salesReturns.length?<div className="local-table-wrap"><table><thead><tr><th>شمېره</th><th>اصلي پلور</th><th>ټول مبلغ</th><th>بېرته ورکړې پیسې</th><th>نېټه</th></tr></thead><tbody>{salesReturns.map(r=><tr key={r.id}><td>{r.return_no}</td><td>{sales.find(s=>s.id===r.sale_id)?.receipt_no||"—"}</td><td>{formatMoney(r.subtotal_minor,profile)}</td><td>{formatMoney(r.refund_minor,profile)}</td><td>{new Date(r.occurred_at).toLocaleDateString("ps-AF")}</td></tr>)}</tbody></table></div>:<div className="local-empty">تر اوسه بېرته اخیستل نه دي ثبت شوي.</div>}
        </section>
        <section className="local-card">
          <div className="local-section-head"><div><h2>د نغدو صندوق مدیریت</h2><p>د کاري ناستې پرانیستل، نغدي داخل/خارج، او د ورځې په پای کې تړل.</p></div><span className="local-currency">{cashSession?"صندوق پرانیستی":"صندوق تړلی"}</span></div>
          {!cashSession ? <form className="local-purchase-form" onSubmit={openCashSession}>
            <label>د ناستې شمېره<input required maxLength={80} value={cashSessionNo} onChange={e=>setCashSessionNo(e.target.value)} placeholder="لکه CASH-001"/></label>
            <label>د پیل نغدې ({profile.base_currency})<input required type="number" min="0" step={1/multiplier} value={cashOpening} onChange={e=>setCashOpening(e.target.value)}/></label>
            <button className="local-primary" disabled={busy}>صندوق پرانیستل</button>
          </form> : <>
            <div className="local-welcome"><div><strong>{cashSession.session_no}</strong><p>پیل: {formatMoney(cashSession.opening_float_minor,profile)}</p></div><span className="local-currency">{cashEntries.length} حرکتونه</span></div>
            <form className="local-purchase-form" onSubmit={recordCashMovement}>
              <label>د حرکت ډول<select value={cashDirection} onChange={e=>setCashDirection(e.target.value as "in"|"out")}><option value="in">نغدې داخل</option><option value="out">نغدې خارج</option></select></label>
              <label>مبلغ ({profile.base_currency})<input required type="number" min={1/multiplier} step={1/multiplier} value={cashAmount} onChange={e=>setCashAmount(e.target.value)}/></label>
              <label>دلیل<input required maxLength={240} value={cashReason} onChange={e=>setCashReason(e.target.value)} placeholder="لکه: د صندوق اضافي نغدې"/></label>
              <button className="local-primary" disabled={busy}>حرکت ثبتول</button>
            </form>
            <form className="local-purchase-form" onSubmit={closeCashSession}>
              <label>د صندوق د تړلو حقیقي نغدې ({profile.base_currency})<input required type="number" min="0" step={1/multiplier} value={cashActual} onChange={e=>setCashActual(e.target.value)} placeholder="د پیسو شمېرنه"/></label>
              <button className="local-secondary" disabled={busy}>صندوق وتړئ او توپیر محاسبه کړئ</button>
            </form>
            {cashEntries.length>0&&<div className="local-table-wrap"><table><thead><tr><th>ډول</th><th>حرکت</th><th>مبلغ</th><th>نېټه</th></tr></thead><tbody>{cashEntries.map(entry=><tr key={entry.id}><td>{entry.entry_type}</td><td>{entry.direction==="in"?"داخل":"خارج"}</td><td>{formatMoney(entry.amount_minor,profile)}</td><td>{new Date(entry.occurred_at).toLocaleString("ps-AF")}</td></tr>)}</tbody></table></div>}
          </>}
          <div className="local-section-head"><div><h3>پخوانۍ ناستې</h3></div></div>
          {cashSessions.length>0?<div className="local-table-wrap"><table><thead><tr><th>شمېره</th><th>حالت</th><th>تمه شوې نغدې</th><th>حقیقي نغدې</th><th>توپیر</th></tr></thead><tbody>{cashSessions.map(session=><tr key={session.id}><td>{session.session_no}</td><td>{session.status==="open"?"پرانیستی":"تړلی"}</td><td>{formatMoney(session.expected_closing_minor??0,profile)}</td><td>{formatMoney(session.actual_closing_minor??0,profile)}</td><td>{formatMoney(session.difference_minor??0,profile)}</td></tr>)}</tbody></table></div>:<div className="local-empty">تر اوسه د صندوق ناسته نشته.</div>}
        </section>
                <section className="local-card">
          <div className="local-section-head"><div><h2>مالي او د موجودۍ راپورونه</h2><p>د ټاکلې مودې ګټه او تاوان، د مشتریانو او عرضه‌کوونکو ټول پورونه، او د موجودۍ اټکلی ارزښت.</p></div></div>
          <div className="local-stock-form">
            <label>له نېټې<input type="date" value={reportFrom} max={reportTo} onChange={e=>setReportFrom(e.target.value)}/></label>
            <label>تر نېټې<input type="date" value={reportTo} min={reportFrom} onChange={e=>setReportTo(e.target.value)}/></label>
            <button type="button" className="local-primary" disabled={busy||!store} onClick={()=>void refreshReports()}>{busy?"راپور چمتو کېږي…":"راپور تازه کړئ"}</button>
          </div>
          {profitLoss&&balanceReport&&<>
            <div className="local-welcome"><div><strong>د پلور عاید</strong><p>{formatMoney(profitLoss.salesMinor,profile)}</p></div><div><strong>بېرته اخیستل</strong><p>{formatMoney(profitLoss.salesReturnsMinor,profile)}</p></div><div><strong>خالص پلور</strong><p>{formatMoney(profitLoss.netSalesMinor,profile)}</p></div></div>
            <div className="local-welcome"><div><strong>د توکو لګښت</strong><p>{formatMoney(profitLoss.costOfGoodsSoldMinor,profile)}</p></div><div><strong>ناخالصه ګټه</strong><p>{formatMoney(profitLoss.grossProfitMinor,profile)}</p></div><div><strong>عملیاتي لګښتونه</strong><p>{formatMoney(profitLoss.operatingExpensesMinor,profile)}</p></div><div><strong>خالصه ګټه / تاوان</strong><p>{formatMoney(profitLoss.netProfitMinor,profile)}</p></div></div>
            <div className="local-welcome"><div><strong>د مشتریانو پاتې پور</strong><p>{formatMoney(balanceReport.customerReceivablesMinor,profile)}</p></div><div><strong>د عرضه‌کوونکو پاتې پور</strong><p>{formatMoney(balanceReport.supplierPayablesMinor,profile)}</p></div></div>
            {partyBalances&&<>
              <h3>د مشتریانو جلا حسابونه</h3>
              {partyBalances.customers.length?<div className="local-table-wrap"><table><thead><tr><th>مشتری</th><th>تلیفون</th><th>پخوانی بیلانس</th><th>د معاملاتو بیلانس</th><th>ټول پاتې پور</th></tr></thead><tbody>{partyBalances.customers.map(p=><tr key={p.partyId}><td>{p.name}</td><td>{p.phone||"—"}</td><td>{formatMoney(p.openingBalanceMinor,profile)}</td><td>{formatMoney(p.transactionBalanceMinor,profile)}</td><td>{formatMoney(p.balanceMinor,profile)}</td></tr>)}</tbody></table></div>:<div className="local-empty">مشتریان نشته.</div>}
              <h3>د عرضه‌کوونکو جلا حسابونه</h3>
              {partyBalances.suppliers.length?<div className="local-table-wrap"><table><thead><tr><th>عرضه‌کوونکی</th><th>تلیفون</th><th>پخوانی بیلانس</th><th>د معاملاتو بیلانس</th><th>ټول پاتې پور</th></tr></thead><tbody>{partyBalances.suppliers.map(p=><tr key={p.partyId}><td>{p.name}</td><td>{p.phone||"—"}</td><td>{formatMoney(p.openingBalanceMinor,profile)}</td><td>{formatMoney(p.transactionBalanceMinor,profile)}</td><td>{formatMoney(p.balanceMinor,profile)}</td></tr>)}</tbody></table></div>:<div className="local-empty">عرضه‌کوونکي نشته.</div>}
            </>}
            <h3>د موجودۍ ارزښت</h3>
            {inventoryReport.length?<div className="local-table-wrap"><table><thead><tr><th>توکی</th><th>موجودي</th><th>منځنی لګښت</th><th>ارزښت</th></tr></thead><tbody>{inventoryReport.map(item=><tr key={item.productId}><td>{item.productName}</td><td>{(item.quantityMilli/1000).toLocaleString("en-US",{maximumFractionDigits:3})} {item.unitName}</td><td>{formatMoney(item.averageCostMinor,profile)}</td><td>{formatMoney(item.valueMinor,profile)}</td></tr>)}</tbody></table></div>:<div className="local-empty">موجودي نه شته.</div>}
          </>}
          <p className="local-muted">یادونه: د پورونو شمېرې د عمومي حسابونو مجموعي بیلانس دی، د هر مشتری/عرضه‌کوونکي جلا حساب نه دی. د موجودۍ ارزښت د محصول د ثبت شوي منځني پېرود لګښت له مخې محاسبه کېږي.</p>
        </section>

<section className="local-card">
          <div className="local-section-head"><div><h2>د موجودۍ تنظیم</h2><p>د موجودۍ زیاتوالی یا کموالی د دلیل سره ثبت کړئ؛ موجودي له صفر څخه ښکته نه شي تلای.</p></div></div>
          <form className="local-stock-form" onSubmit={adjustStock}>
            <label>توکی<select required value={stockProductId} onChange={e=>setStockProductId(e.target.value)}><option value="">توکی وټاکئ</option>{products.map(product=><option key={product.id} value={product.id}>{product.name} · {(stockBalances[product.id] ?? 0) / 1000}</option>)}</select></label>
            <label>د بدلون ډول<select value={stockDirection} onChange={e=>setStockDirection(e.target.value as "in" | "out")}><option value="in">موجودي زیاتول</option><option value="out">موجودي کمول</option></select></label>
            <label>مقدار<input required type="number" min="0.001" step="0.001" value={stockQuantity} onChange={e=>setStockQuantity(e.target.value)} placeholder="لکه 5 یا 1.250"/></label>
            <label>د بدلون دلیل<input required maxLength={240} value={stockReason} onChange={e=>setStockReason(e.target.value)} placeholder="لکه: لومړنۍ موجودي یا د شمېرنې اصلاح"/></label>
            <button className="local-primary" disabled={busy || !products.length}>{busy ? "ثبتېږي…" : "موجودي ثبتول"}</button>
          </form>
        </section>
        <section className="local-card local-products">
          <div className="local-section-head"><div><h2>د توکو لېست</h2><p>{products.length} ثبت شوي توکي (تر ۲۰۰ پورې)</p></div><input className="local-search" value={search} onChange={async e=>{const term=e.target.value;setSearch(term);if(store)await loadProducts(store,term);}} placeholder="د توکي نوم یا کوډ ولټوئ…"/></div>
          {products.length ? <div className="local-table-wrap"><table><thead><tr><th>توکی</th><th>کوډ</th><th>واحد</th><th>د پلور بیه</th><th>د پېرود لګښت</th><th>موجودي</th></tr></thead><tbody>{products.map(product=><tr key={product.id}><td>{product.name}</td><td>{product.sku || "—"}</td><td>{product.unit_name}</td><td>{formatMoney(product.sale_price_minor,profile)}</td><td>{formatMoney(product.purchase_cost_minor,profile)}</td><td>{((stockBalances[product.id] ?? 0) / 1000).toLocaleString("en-US", {maximumFractionDigits:3})}</td></tr>)}</tbody></table></div> : <div className="local-empty">تر اوسه توکي نه دي ثبت شوي.</div>}
        </section>
        <section className="local-card">
          <div className="local-section-head"><div><h2>مشتریان او عرضه‌کوونکي</h2><p>د اړیکو معلومات په همدې وسیله کې ساتل کېږي.</p></div>
            <div className="local-party-tabs">
              <button type="button" className={partyKind === "customer" ? "active" : ""} onClick={() => {setPartyKind("customer");setPartySearch("");if(store)void loadParties(store,"customer");}}>مشتریان ({customers.length})</button>
              <button type="button" className={partyKind === "supplier" ? "active" : ""} onClick={() => {setPartyKind("supplier");setPartySearch("");if(store)void loadParties(store,"supplier");}}>عرضه‌کوونکي ({suppliers.length})</button>
            </div>
          </div>
          <form className="local-party-form" onSubmit={addParty}>
            <label>نوم<input required maxLength={160} value={partyName} onChange={e=>setPartyName(e.target.value)} placeholder={partyKind === "customer" ? "د مشتری نوم" : "د عرضه‌کوونکي نوم"}/></label>
            <label>د اړیکې شمېره<input maxLength={50} value={partyPhone} onChange={e=>setPartyPhone(e.target.value)} placeholder="اختیاري"/></label>
            <label>پته<input maxLength={240} value={partyAddress} onChange={e=>setPartyAddress(e.target.value)} placeholder="اختیاري"/></label>
            <button className="local-primary" disabled={busy}>{busy ? "ثبتېږي…" : "ثبتول"}</button>
          </form>
          <input className="local-search local-party-search" value={partySearch} onChange={e=>{const term=e.target.value;setPartySearch(term);if(store)void loadParties(store,partyKind,term);}} placeholder="نوم یا د اړیکې شمېره ولټوئ…"/>
          <div className="local-table-wrap"><table><thead><tr><th>نوم</th><th>د اړیکې شمېره</th><th>پته</th><th>پیلنی حساب</th></tr></thead><tbody>
            {(partyKind === "customer" ? customers : suppliers).map(p=><tr key={p.id}><td>{p.name}</td><td>{p.phone || "—"}</td><td>{p.address || "—"}</td><td>{formatMoney(p.opening_balance_minor,profile)}</td></tr>)}
          </tbody></table></div>
          {(partyKind === "customer" ? customers : suppliers).length === 0 && <div className="local-empty">تر اوسه ریکارډ نشته.</div>}
        </section>
      </>}
      {error && profile && <p className="local-error" role="alert">{error}</p>}
      {notice && <p className="local-notice" role="status">{notice}</p>}
      <footer className="local-footer">Super Store · آفلاین لومړی · د معلوماتو مالک تاسې یاست</footer>
    </main>
  </div>;
}
