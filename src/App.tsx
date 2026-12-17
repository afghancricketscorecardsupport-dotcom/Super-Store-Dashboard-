import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Activity, BarChart3, CalendarDays, CircleDollarSign, LogOut, RefreshCw, ShieldCheck, Store } from "lucide-react";
import { api, ApiRequestError } from "./lib/api";
import type { Owner, ProfitabilityReport } from "./lib/api";

function money(value: string): string {
  const amount = Number(value);
  return Number.isFinite(amount) ? new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount) : value;
}
function dateOffset(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export default function App() {
  const [owner, setOwner] = useState<Owner | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [from, setFrom] = useState(dateOffset(29));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [report, setReport] = useState<ProfitabilityReport | null>(null);
  const [reportError, setReportError] = useState("");
  const [groupBy, setGroupBy] = useState<"day" | "month">("day");

  const loadReport = useCallback(async () => {
    setReportError("");
    try {
      const data = await api.profitability({ from, to, groupBy });
      setReport(data);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        setOwner(null);
        setReport(null);
        setError("ستاسې ناسته پای ته رسېدلې؛ بیا ننوځئ.");
      } else {
        setReportError(err instanceof Error ? err.message : "راپور ترلاسه نه شو.");
      }
    }
  }, [from, to, groupBy]);

  useEffect(() => {
    let active = true;
    api.currentOwner().then(result => { if (active) setOwner(result.owner); })
      .catch(() => { if (active) setOwner(null); })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (owner) void loadReport();
  }, [owner, loadReport]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const result = await api.login(email, password);
      setOwner(result.owner);
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "ننوتل بریالي نه شول.");
    } finally { setBusy(false); }
  }

  async function handleLogout() {
    setBusy(true);
    try { await api.logout(); } finally { setOwner(null); setReport(null); setBusy(false); }
  }

  if (checking) return <main className="auth-screen"><div className="auth-card"><div className="brand-mark">S</div><p>د Super Store خوندي اتصال کتل کېږي…</p></div></main>;

  if (!owner) return <main className="auth-screen">
    <form className="auth-card" onSubmit={handleLogin}>
      <div className="auth-brand"><div className="brand-mark">S</div><div><strong>Super Store</strong><small>د پلورنځي مدیریت</small></div></div>
      <div className="auth-icon"><ShieldCheck size={22}/></div>
      <h1>د مالک ننوتل</h1>
      <p className="auth-subtitle">یوازې د پلورنځي مالک کولای شي سیستم ته ننوځي.</p>
      <label>برېښنالیک<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="owner@example.com"/></label>
      <label>پټنوم<input type="password" autoComplete="current-password" minLength={12} required value={password} onChange={e => setPassword(e.target.value)} placeholder="لږ تر لږه ۱۲ توري"/></label>
      {error && <div className="error-message" role="alert">{error}</div>}
      <button className="login-button" disabled={busy}>{busy ? "مهرباني وکړئ…" : "سیستم ته ننوتل"}</button>
      <div className="auth-foot"><ShieldCheck size={14}/> خوندي مالک حساب · د کارکوونکو حسابونه نشته</div>
    </form>
  </main>;

  const totals = report?.totals;
  const cards = [
    ["خالص عاید", totals?.net_revenue, CircleDollarSign],
    ["د پلور ګټه", totals?.gross_profit, BarChart3],
    ["عملیاتي لګښتونه", totals?.operating_expenses, Activity],
    ["خالصه ګټه", totals?.net_profit, Store],
  ] as const;

  return <div className="owner-shell">
    <header className="owner-topbar"><div className="auth-brand"><div className="brand-mark">S</div><div><strong>Super Store</strong><small>د پلورنځي مدیریت</small></div></div><div className="owner-actions"><span>{owner.email}</span><button className="logout-button" onClick={handleLogout} disabled={busy}><LogOut size={16}/> وتل</button></div></header>
    <main className="owner-content">
      <section className="report-heading"><div><span className="eyebrow">د مالک کاري ډشبورډ</span><h1>مالي راپورونه</h1><p>دا شمېرې د ډیټابېس له ثبت شوو حسابدارۍ اسنادو څخه راځي.</p></div><button className="refresh-button" onClick={() => void loadReport()}><RefreshCw size={16}/> تازه کول</button></section>
      <section className="filter-panel"><label><CalendarDays size={15}/> له نېټې<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)}/></label><label>تر نېټې<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)}/></label><label>ګروپ کول<select value={groupBy} onChange={e => setGroupBy(e.target.value as "day" | "month")}><option value="day">ورځنی</option><option value="month">میاشتنی</option></select></label></section>
      {reportError && <div className="error-message report-error" role="alert">{reportError}</div>}
      <section className="report-cards">{cards.map(([label, value, Icon]) => <article className="report-card" key={label}><div><span>{label}</span><Icon size={19}/></div><strong>{value === undefined ? "—" : money(value)}</strong><small>{report ? "د ټاکلې مودې راپور" : "د راپور د بارېدو په تمه"}</small></article>)}</section>
      <section className="report-table panel"><div className="report-table-head"><div><h2>د عاید او ګټې تفصیل</h2><p>د ثبت شوو ژورنالونو پر بنسټ</p></div>{report && <span className="basis-tag">حسابداري ثبتونه</span>}</div>
        {!report && !reportError ? <div className="empty">راپور بارېږي…</div> : report?.series.length ? <div className="table-wrap"><table><thead><tr><th>موده</th><th>پلور</th><th>بېرته ستنول</th><th>د توکو لګښت</th><th>ناخالصه ګټه</th><th>عملیاتي لګښت</th><th>خالصه ګټه</th></tr></thead><tbody>{report.series.map(row => <tr key={row.period}><td>{row.period}</td><td>{money(row.sales_revenue)}</td><td>{money(row.sales_returns)}</td><td>{money(row.cost_of_goods_sold)}</td><td>{money(row.gross_profit)}</td><td>{money(row.operating_expenses)}</td><td className="profit-value">{money(row.net_profit)}</td></tr>)}</tbody></table></div> : <div className="empty">{report ? "په دې موده کې حسابداري ثبتونه نشته." : "راپور نشو لوستلای."}</div>}
        {report?.note && <p className="report-note">یادونه: {report.note}</p>}
      </section>
      <footer className="owner-footer">© 2026 Super Store <span>خوندي مالک حساب</span></footer>
    </main>
  </div>;
}
