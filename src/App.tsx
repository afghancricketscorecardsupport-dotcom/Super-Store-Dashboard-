import { useState } from "react";
import {
  Activity, BarChart3, Boxes, ClipboardList, CreditCard, LayoutDashboard,
  Package, Search, Settings, ShoppingCart, Truck, Users, Wallet, Bell,
  ChevronDown, ArrowUpRight, ArrowDownRight, MoreHorizontal
} from "lucide-react";

const nav = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Point of Sale", icon: ShoppingCart },
  { label: "Products", icon: Package },
  { label: "Inventory", icon: Boxes },
  { label: "Purchases", icon: Truck },
  { label: "Customers", icon: Users },
  { label: "Suppliers", icon: ClipboardList },
  { label: "Finance", icon: Wallet },
  { label: "Reports", icon: BarChart3 },
];
const metrics = [
  { label: "Total revenue", value: "$24,680.00", change: "+12.8%", up: true, icon: Wallet },
  { label: "Total orders", value: "1,284", change: "+8.2%", up: true, icon: ShoppingCart },
  { label: "Products", value: "3,842", change: "+3.1%", up: true, icon: Package },
  { label: "Low stock items", value: "28", change: "-4.5%", up: false, icon: Activity },
];
const orders = [
  ["#SS-10482", "Olivia Martin", "17 Dec 2026", "$248.00", "Completed"],
  ["#SS-10481", "James Wilson", "17 Dec 2026", "$86.50", "Processing"],
  ["#SS-10480", "Sophia Garcia", "16 Dec 2026", "$412.75", "Completed"],
  ["#SS-10479", "Liam Anderson", "16 Dec 2026", "$54.00", "Pending"],
  ["#SS-10478", "Ava Thompson", "16 Dec 2026", "$129.90", "Completed"],
];
export default function App() {
  const [active, setActive] = useState("Overview");
  const [query, setQuery] = useState("");
  const filtered = orders.filter(row => row.join(" ").toLowerCase().includes(query.toLowerCase()));
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">S</div><div><strong>Super Store</strong><small>MANAGEMENT SYSTEM</small></div></div>
      <div className="store-switch"><div className="store-avatar">MS</div><div><b>My Store</b><small>Retail workspace</small></div><ChevronDown size={16}/></div>
      <p className="nav-caption">WORKSPACE</p>
      <nav>{nav.map(item => <button key={item.label} className={active === item.label ? "nav-item active" : "nav-item"} onClick={() => setActive(item.label)}><item.icon size={18}/><span>{item.label}</span>{item.label === "Inventory" && <i>28</i>}</button>)}</nav>
      <p className="nav-caption bottom-caption">PREFERENCES</p>
      <button className="nav-item"><Settings size={18}/><span>Settings</span></button>
      <div className="sidebar-footer"><div className="avatar">AD</div><div><b>Store Admin</b><small>Administrator</small></div><MoreHorizontal size={18}/></div>
    </aside>
    <main className="main">
      <header className="topbar"><div className="crumb">Workspace <span>/</span> <b>{active}</b></div><div className="top-actions"><label className="search"><Search size={17}/><input placeholder="Search anything..." value={query} onChange={e => setQuery(e.target.value)}/><kbd>⌘ K</kbd></label><button className="icon-button" aria-label="Notifications"><Bell size={19}/><em/></button><div className="date">Thursday, December 17, 2026</div></div></header>
      <section className="content">
        <div className="welcome"><div><div className="eyebrow">THURSDAY, DECEMBER 17, 2026</div><h1>Good morning, Admin <span>✦</span></h1><p>Here’s what’s happening with your store today.</p></div><button className="primary"><ShoppingCart size={17}/> New sale</button></div>
        <div className="section-heading"><div><h2>Overview</h2><p>Your store performance at a glance</p></div><button className="outline">Last 30 days <ChevronDown size={15}/></button></div>
        <div className="metrics">{metrics.map(m => <article className="metric" key={m.label}><div className="metric-top"><span>{m.label}</span><div className="metric-icon"><m.icon size={18}/></div></div><strong>{m.value}</strong><div className="metric-foot"><span className={m.up ? "positive" : "negative"}>{m.up ? <ArrowUpRight size={14}/> : <ArrowDownRight size={14}/>} {m.change}</span><span>vs last month</span></div></article>)}</div>
        <div className="panel-grid"><article className="panel sales-panel"><div className="panel-head"><div><h3>Sales overview</h3><p>Revenue performance over time</p></div><button className="outline">This week <ChevronDown size={14}/></button></div><div className="chart-legend"><span><i className="dot blue"/> Revenue</span><span><i className="dot pale"/> Orders</span></div><div className="chart"><div className="y-labels"><span>$8k</span><span>$6k</span><span>$4k</span><span>$2k</span><span>$0</span></div><div className="plot"><div className="grid-lines"><i/><i/><i/><i/><i/></div><svg viewBox="0 0 700 210" preserveAspectRatio="none" role="img" aria-label="Illustrative weekly revenue trend"><defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#5277ed" stopOpacity=".22"/><stop offset="100%" stopColor="#5277ed" stopOpacity="0"/></linearGradient></defs><path d="M0 165 C45 150 55 125 100 137 S160 155 200 112 S260 130 300 95 S360 112 400 72 S460 94 500 58 S560 82 600 43 S660 56 700 22 L700 210 L0 210Z" fill="url(#fill)"/><path d="M0 165 C45 150 55 125 100 137 S160 155 200 112 S260 130 300 95 S360 112 400 72 S460 94 500 58 S560 82 600 43 S660 56 700 22" fill="none" stroke="#5277ed" strokeWidth="3" vectorEffect="non-scaling-stroke"/></svg><div className="x-labels"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span></div></div></div></article>
          <article className="panel stock-panel"><div className="panel-head"><div><h3>Inventory status</h3><p>Current stock distribution</p></div><button className="more"><MoreHorizontal/></button></div><div className="donut-wrap"><div className="donut"><div><strong>3,842</strong><small>Total items</small></div></div></div><div className="stock-legend"><div><i className="dot green"/> In stock <b>3,412</b></div><div><i className="dot amber"/> Low stock <b>28</b></div><div><i className="dot red"/> Out of stock <b>402</b></div></div></article></div>
        <article className="panel orders-panel"><div className="panel-head"><div><h3>Recent orders</h3><p>Latest transactions from your store</p></div><button className="text-link">View all <ArrowUpRight size={15}/></button></div><div className="table-wrap"><table><thead><tr><th>ORDER ID</th><th>CUSTOMER</th><th>DATE</th><th>AMOUNT</th><th>STATUS</th><th></th></tr></thead><tbody>{filtered.map(row => <tr key={row[0]}><td className="order-id">{row[0]}</td><td>{row[1]}</td><td>{row[2]}</td><td className="amount">{row[3]}</td><td><span className={"status " + row[4].toLowerCase()}>{row[4]}</span></td><td><button className="more"><MoreHorizontal size={17}/></button></td></tr>)}</tbody></table>{filtered.length === 0 && <div className="empty">No matching orders found.</div>}</div></article>
        <footer>© 2026 Super Store. All rights reserved. <span>Secure store operations</span></footer>
      </section>
    </main>
  </div>;
}