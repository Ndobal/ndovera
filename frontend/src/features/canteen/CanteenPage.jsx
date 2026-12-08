import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { METHOD_LABELS, findBuyers, getAccounts, getCanteen, getReport, lagosToday, listBatches, naira, receiveStock, recordPayment, recordSale, saveProduct, setAllowance, voidSale, writeOff } from './canteenApi';

// The canteen and school store. The people running it sell at the counter, keep products and
// stock (with expiry dates), read the day's and the period's figures and collect allowance
// accounts; students and staff see the menu and what they bought; parents set a child's weekly
// allowance and see the child's purchases and what is owed.

const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
const FIELD = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white';
const LABEL = 'block text-xs font-bold text-slate-700 dark:text-slate-200';
const PRIMARY = 'rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600';
const SECONDARY = 'rounded-full border border-[#191970] px-3 py-1.5 text-sm font-bold text-[#191970] dark:border-indigo-300 dark:text-indigo-200';
const DANGER = 'rounded-full border border-rose-700 px-3 py-1 text-xs font-bold text-rose-800 dark:border-rose-300 dark:text-rose-200';
const MUTED = 'text-sm text-slate-600 dark:text-slate-300';
const HEADING = 'text-lg font-black text-[#800000] dark:text-amber-200';

function Purchases({ sales, empty = 'No purchases yet.' }) {
  if (!sales.length) return <p className={MUTED}>{empty}</p>;
  return (
    <ul className="divide-y divide-slate-200 text-sm dark:divide-white/10">
      {sales.map(sale => (
        <li key={sale.id} className={`flex flex-wrap justify-between gap-2 py-1.5 ${sale.voided ? 'line-through opacity-70' : ''}`}>
          <span>{sale.soldOn} · {sale.lines.map(line => `${line.qty} × ${line.name}`).join(', ')}</span>
          <span className="font-bold">{naira(sale.totalKobo)} <span className="text-xs font-normal text-slate-600 dark:text-slate-300">({METHOD_LABELS[sale.method] || sale.method})</span></span>
        </li>
      ))}
    </ul>
  );
}

function Menu({ menu }) {
  if (!menu.length) return <p className={MUTED}>Nothing on sale right now.</p>;
  return (
    <ul className="grid gap-2 sm:grid-cols-3">
      {menu.map(item => <li key={item.id} className="flex justify-between rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-white/10"><span>{item.name}</span><b>{naira(item.priceKobo)}</b></li>)}
    </ul>
  );
}

function AllowanceLine({ allowance }) {
  return (
    <p className={MUTED}>
      Weekly allowance {naira(allowance.weeklyLimitKobo)} · spent this week {naira(allowance.spentThisWeekKobo)} · left {naira(allowance.leftThisWeekKobo)}
      {allowance.owedKobo > 0 ? <> · <b className="text-[#800000] dark:text-amber-200">owed to the school {naira(allowance.owedKobo)}</b></> : null}
    </p>
  );
}

function ParentView({ data, act }) {
  const [limits, setLimits] = useState({});
  return (
    <>
      {(data.children || []).map(child => (
        <section key={child.id} className={`${CARD} space-y-3`} aria-label={child.name}>
          <h2 className={HEADING}>{child.name} <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">{child.className}</span></h2>
          <AllowanceLine allowance={child.allowance} />
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); act(() => setAllowance(child.id, limits[child.id] ?? ''), 'Allowance saved.'); }}>
            <label className={LABEL}>Weekly canteen allowance (₦, 0 stops it)
              <input className={FIELD} inputMode="decimal" value={limits[child.id] ?? String(child.allowance.weeklyLimitKobo / 100)} onChange={event => setLimits(current => ({ ...current, [child.id]: event.target.value }))} />
            </label>
            <button type="submit" className={PRIMARY}>Save</button>
          </form>
          <p className="text-xs text-slate-600 dark:text-slate-300">Purchases on the allowance are paid to the school by you; the school records your payments. It is a spending limit, not a wallet.</p>
          <h3 className="font-black">Purchases (last 60 days)</h3>
          <Purchases sales={child.purchases} />
        </section>
      ))}
      {!(data.children || []).length ? <p className={`${CARD} ${MUTED}`}>No children are linked to your account yet.</p> : null}
      <section className={CARD} aria-label="Menu"><h2 className={HEADING}>On sale</h2><Menu menu={data.menu || []} /></section>
    </>
  );
}

function BuyerView({ data }) {
  return (
    <>
      {data.allowance && data.allowance.weeklyLimitKobo ? <section className={CARD}><AllowanceLine allowance={data.allowance} /></section> : null}
      <section className={CARD} aria-label="Menu"><h2 className={HEADING}>On sale</h2><Menu menu={data.menu || []} /></section>
      <section className={CARD} aria-label="My purchases"><h2 className={HEADING}>My purchases (last 60 days)</h2><Purchases sales={data.purchases || []} /></section>
    </>
  );
}

function SellTab({ data, act }) {
  const [cart, setCart] = useState({});
  const [method, setMethod] = useState('cash');
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [buyer, setBuyer] = useState(null);
  const products = (data.products || []).filter(product => product.active);
  const byId = useMemo(() => new Map(products.map(product => [product.id, product])), [products]);
  const lines = Object.entries(cart).filter(([, qty]) => qty > 0);
  const total = lines.reduce((sum, [productId, qty]) => sum + (byId.get(productId)?.priceKobo || 0) * qty, 0);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const timer = setTimeout(() => findBuyers(q.trim()).then(result => setFound(result.people || [])).catch(() => setFound([])), 300);
    return () => clearTimeout(timer);
  }, [q]);
  const add = (productId, change) => setCart(current => ({ ...current, [productId]: Math.max(0, Math.min(byId.get(productId)?.stock || 0, (current[productId] || 0) + change)) }));

  async function sell() {
    const ok = await act(() => recordSale({ method, buyerId: buyer?.id || undefined, lines: lines.map(([productId, qty]) => ({ productId, qty })) }), `Sold: ${naira(total)}.`);
    if (ok) { setCart({}); setBuyer(null); setQ(''); }
  }
  return (
    <>
      <section className={`${CARD} space-y-3`} aria-label="Sell">
        <h2 className={HEADING}>Sell</h2>
        {products.length ? (
          <div className="grid gap-2 sm:grid-cols-3">
            {products.map(product => (
              <div key={product.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-white/10">
                <span><b>{product.name}</b> {naira(product.priceKobo)}<br /><span className="text-xs text-slate-600 dark:text-slate-300">{product.stock} in stock</span></span>
                <span className="flex items-center gap-1">
                  <button type="button" className={SECONDARY} aria-label={`One less ${product.name}`} onClick={() => add(product.id, -1)} disabled={!cart[product.id]}>−</button>
                  <b className="w-6 text-center" aria-label={`${product.name} in the sale`}>{cart[product.id] || 0}</b>
                  <button type="button" className={SECONDARY} aria-label={`One more ${product.name}`} onClick={() => add(product.id, 1)} disabled={product.stock <= (cart[product.id] || 0)}>+</button>
                </span>
              </div>
            ))}
          </div>
        ) : <p className={MUTED}>Add products and stock first (Products &amp; stock).</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={LABEL}>Paid by<select className={FIELD} value={method} onChange={event => setMethod(event.target.value)}>{Object.entries(METHOD_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className={`${LABEL} sm:col-span-2`}>Buyer {['allowance', 'wallet'].includes(method) ? '(the student)' : '(optional)'}
            {buyer ? <span className="mt-1 flex items-center gap-2 text-sm"><b>{buyer.name}</b> ({buyer.role}) <button type="button" className={DANGER} onClick={() => setBuyer(null)}>Change</button></span>
              : <input className={FIELD} value={q} onChange={event => setQ(event.target.value)} placeholder="Type a name" />}
          </label>
        </div>
        {!buyer && found.length ? <ul className="flex flex-wrap gap-2">{found.map(person => <li key={person.id}><button type="button" className={SECONDARY} onClick={() => { setBuyer(person); setQ(''); }}>{person.name} ({person.role})</button></li>)}</ul> : null}
        <button type="button" className={PRIMARY} disabled={!lines.length || (['allowance', 'wallet'].includes(method) && !buyer)} onClick={sell}>Record sale · {naira(total)}</button>
      </section>
      <section className={CARD} aria-label="Today's sales">
        <h2 className={HEADING}>Today&apos;s sales</h2>
        <p className={MUTED}>{(data.sales || []).filter(sale => !sale.voided).length} sales · {naira((data.sales || []).filter(sale => !sale.voided).reduce((sum, sale) => sum + sale.totalKobo, 0))}</p>
        <ul className="mt-2 divide-y divide-slate-200 text-sm dark:divide-white/10">
          {(data.sales || []).map(sale => (
            <li key={sale.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className={sale.voided ? 'line-through opacity-70' : ''}>{sale.soldAt.slice(11, 16)} · {sale.lines.map(line => `${line.qty} × ${line.name}`).join(', ')}{sale.buyerName ? ` · ${sale.buyerName}` : ''}</span>
              <span className="flex items-center gap-2 font-bold">{naira(sale.totalKobo)} {METHOD_LABELS[sale.method]}
                {!sale.voided ? <button type="button" className={DANGER} onClick={() => { const reason = window.prompt('Why undo this sale?'); if (reason) act(() => voidSale(sale.id, reason), 'Sale undone; the stock is back.'); }}>Undo</button> : <span className="text-xs font-normal">undone: {sale.voidReason}</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function StockTab({ data, act }) {
  const [form, setForm] = useState({ id: '', name: '', category: '', price: '', reorderLevel: '' });
  const [stockFor, setStockFor] = useState('');
  const [stock, setStock] = useState({ quantity: '', unitCost: '', expiresOn: '', supplier: '' });
  const [batches, setBatches] = useState(null);
  useEffect(() => { listBatches().then(result => setBatches(result.batches || [])).catch(() => setBatches([])); }, [data]);
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  return (
    <>
      <form className={`${CARD} grid gap-3 sm:grid-cols-5`} aria-label="Product" onSubmit={async event => { event.preventDefault(); if (await act(() => saveProduct(form), form.id ? 'Product changed.' : 'Product added.')) setForm({ id: '', name: '', category: '', price: '', reorderLevel: '' }); }}>
        <h2 className={`${HEADING} sm:col-span-5`}>{form.id ? 'Change product' : 'New product'}</h2>
        <label className={`${LABEL} sm:col-span-2`}>Name<input className={FIELD} value={form.name} onChange={set('name')} required /></label>
        <label className={LABEL}>Category<input className={FIELD} value={form.category} onChange={set('category')} placeholder="e.g. Snacks" /></label>
        <label className={LABEL}>Selling price (₦)<input className={FIELD} inputMode="decimal" value={form.price} onChange={set('price')} required /></label>
        <label className={LABEL}>Reorder at (items)<input className={FIELD} inputMode="numeric" value={form.reorderLevel} onChange={set('reorderLevel')} /></label>
        <div className="flex gap-2 sm:col-span-5"><button type="submit" className={PRIMARY}>{form.id ? 'Save' : 'Add product'}</button>{form.id ? <button type="button" className={SECONDARY} onClick={() => setForm({ id: '', name: '', category: '', price: '', reorderLevel: '' })}>Cancel</button> : null}</div>
      </form>

      {(data.lowStock || []).length ? <p role="status" className="rounded-2xl bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-900">Running low: {data.lowStock.map(product => `${product.name} (${product.stock})`).join(', ')}</p> : null}
      {(data.expiring || []).length ? (
        <section className={CARD} aria-label="Expiring stock">
          <h2 className={HEADING}>Expiring within 2 weeks</h2>
          <ul className="divide-y divide-slate-200 text-sm dark:divide-white/10">
            {data.expiring.map(batch => (
              <li key={batch.batchId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span><b>{batch.productName}</b> · {batch.remaining} left · {batch.expired ? <b className="text-rose-800 dark:text-rose-200">expired {batch.expiresOn}</b> : `expires ${batch.expiresOn}`}{batch.supplier ? ` · ${batch.supplier}` : ''}</span>
                <button type="button" className={DANGER} onClick={() => act(() => writeOff({ productId: batch.productId, batchId: batch.batchId, reason: batch.expired ? 'Expired' : 'Near expiry' }), 'Written off.')}>Write off</button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={CARD} aria-label="Products">
        <h2 className={HEADING}>Products</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="text-xs uppercase text-slate-600 dark:text-slate-300"><th className="py-1">Product</th><th>Price</th><th>Cost</th><th>Stock</th><th /></tr></thead>
            <tbody>
              {(data.products || []).map(product => (
                <React.Fragment key={product.id}>
                  <tr className="border-t border-slate-200 dark:border-white/10">
                    <td className="py-1"><b>{product.name}</b> {product.category ? <span className="text-xs text-slate-600 dark:text-slate-300">{product.category}</span> : null}{!product.active ? <span className="ml-1 text-xs font-bold text-slate-600 dark:text-slate-300">(off sale)</span> : null}</td>
                    <td>{naira(product.priceKobo)}</td><td>{naira(product.costKobo)}</td>
                    <td className={product.stock <= product.reorderLevel ? 'font-black text-[#800000] dark:text-amber-200' : ''}>{product.stock}</td>
                    <td className="space-x-1 text-right">
                      <button type="button" className={SECONDARY} onClick={() => setStockFor(stockFor === product.id ? '' : product.id)}>Stock in</button>
                      <button type="button" className={SECONDARY} onClick={() => setForm({ id: product.id, name: product.name, category: product.category, price: String(product.priceKobo / 100), reorderLevel: String(product.reorderLevel), active: product.active })}>Change</button>
                      <button type="button" className={SECONDARY} onClick={() => act(() => saveProduct({ id: product.id, name: product.name, category: product.category, price: product.priceKobo / 100, reorderLevel: product.reorderLevel, active: !product.active }), product.active ? 'Taken off sale.' : 'Back on sale.')}>{product.active ? 'Off sale' : 'On sale'}</button>
                      <button type="button" className={DANGER} onClick={() => { const quantity = window.prompt(`How many ${product.name} to write off?`); const reason = quantity && window.prompt('Why? (damaged, missing…)'); if (quantity && reason) act(() => writeOff({ productId: product.id, quantity: Number(quantity), reason }), 'Written off.'); }}>Write off</button>
                    </td>
                  </tr>
                  {stockFor === product.id ? (
                    <tr><td colSpan={5}>
                      <form className="grid gap-2 py-2 sm:grid-cols-5" aria-label={`Stock in: ${product.name}`} onSubmit={async event => { event.preventDefault(); if (await act(() => receiveStock({ productId: product.id, ...stock, quantity: Number(stock.quantity) }), 'Stock recorded.')) { setStock({ quantity: '', unitCost: '', expiresOn: '', supplier: '' }); setStockFor(''); } }}>
                        <label className={LABEL}>How many<input className={FIELD} inputMode="numeric" value={stock.quantity} onChange={event => setStock(current => ({ ...current, quantity: event.target.value }))} required /></label>
                        <label className={LABEL}>Cost of each (₦)<input className={FIELD} inputMode="decimal" value={stock.unitCost} onChange={event => setStock(current => ({ ...current, unitCost: event.target.value }))} required /></label>
                        <label className={LABEL}>Expires<input className={FIELD} type="date" value={stock.expiresOn} onChange={event => setStock(current => ({ ...current, expiresOn: event.target.value }))} /></label>
                        <label className={LABEL}>Supplier<input className={FIELD} value={stock.supplier} onChange={event => setStock(current => ({ ...current, supplier: event.target.value }))} /></label>
                        <div className="flex items-end"><button type="submit" className={PRIMARY}>Record</button></div>
                      </form>
                    </td></tr>
                  ) : null}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={CARD} aria-label="Deliveries">
        <h2 className={HEADING}>Deliveries (last 90 days)</h2>
        {batches?.length ? (
          <ul className="divide-y divide-slate-200 text-sm dark:divide-white/10">
            {batches.map(batch => <li key={batch.batchId} className="py-1.5">{batch.receivedOn} · <b>{batch.productName}</b> · {batch.quantity} at {naira(batch.unitCostKobo)} ({batch.remaining} left){batch.supplier ? ` · ${batch.supplier}` : ''}{batch.expiresOn ? ` · expires ${batch.expiresOn}` : ''}</li>)}
          </ul>
        ) : <p className={MUTED}>No deliveries recorded.</p>}
      </section>
    </>
  );
}

function ReportTab() {
  const [range, setRange] = useState({ from: lagosToday(), to: lagosToday() });
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { getReport(range.from, range.to).then(result => { setReport(result.report); setError(''); }).catch(err => setError(err.message)); }, [range]);
  return (
    <section className={`${CARD} space-y-3`} aria-label="Canteen report">
      <div className="flex flex-wrap items-end gap-3">
        <label className={LABEL}>From<input className={FIELD} type="date" value={range.from} onChange={event => setRange(current => ({ ...current, from: event.target.value }))} /></label>
        <label className={LABEL}>To<input className={FIELD} type="date" value={range.to} onChange={event => setRange(current => ({ ...current, to: event.target.value }))} /></label>
      </div>
      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-semibold text-rose-900">{error}</p> : null}
      {report ? (
        <>
          <dl className="grid gap-2 sm:grid-cols-4">
            {[['Sales', report.sales], ['Takings', naira(report.revenueKobo)], ['Cost of goods sold', naira(report.costOfGoodsKobo)], ['Gross profit', naira(report.grossProfitKobo)],
              ['Written off', naira(report.writtenOffKobo)], ['Profit after write-offs', naira(report.profitKobo)], ['Stock bought', naira(report.stockBoughtKobo)]].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-slate-200 px-3 py-2 dark:border-white/10"><dt className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">{label}</dt><dd className="text-lg font-black">{value}</dd></div>
            ))}
          </dl>
          <p className={MUTED}>By payment: {Object.entries(report.byMethod).map(([key, value]) => `${METHOD_LABELS[key] || key} ${naira(value)}`).join(' · ')}</p>
          {report.bestSellers.length ? <p className={MUTED}>Best sellers: {report.bestSellers.map(item => `${item.name} (${item.qty})`).join(', ')}</p> : null}
        </>
      ) : null}
    </section>
  );
}

function AccountsTab({ act }) {
  const [accounts, setAccounts] = useState(null);
  const load = useCallback(() => getAccounts().then(result => setAccounts(result.accounts || [])).catch(() => setAccounts([])), []);
  useEffect(() => { load(); }, [load]);
  return (
    <section className={CARD} aria-label="Allowance accounts">
      <h2 className={HEADING}>Allowance accounts</h2>
      <p className={MUTED}>What each parent owes for purchases on their child&apos;s allowance. Record payments as they come in.</p>
      {accounts?.length ? (
        <ul className="mt-2 divide-y divide-slate-200 text-sm dark:divide-white/10">
          {accounts.map(account => (
            <li key={account.studentId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span><b>{account.name}</b> {account.className} · weekly {naira(account.weeklyLimitKobo)}</span>
              <span className="flex items-center gap-2"><b className={account.owedKobo > 0 ? 'text-[#800000] dark:text-amber-200' : ''}>owes {naira(account.owedKobo)}</b>
                <button type="button" className={SECONDARY} onClick={async () => { const amount = window.prompt(`Amount paid for ${account.name} (₦)`); if (amount && await act(() => recordPayment(account.studentId, { amount, method: 'cash' }), 'Payment recorded.')) load(); }}>Record payment</button>
              </span>
            </li>
          ))}
        </ul>
      ) : <p className={MUTED}>No child has an allowance yet. Parents set one on their Canteen page.</p>}
    </section>
  );
}

export default function CanteenPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('sell');
  const load = useCallback(() => getCanteen().then(setData).catch(err => setError(err.message)), []);
  useEffect(() => { load(); }, [load]);

  /** Run a change, show what happened, reload. Returns true when it worked. */
  const act = useCallback(async (run, success) => {
    setError('');
    setNotice('');
    try {
      const result = await run();
      if (success) setNotice(typeof success === 'function' ? success(result) : success);
      await load();
      return true;
    } catch (err) { setError(err.message); return false; }
  }, [load]);

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-8">
      <header className="overflow-hidden rounded-3xl border-2 border-[#c9a96e] bg-[#191970] p-4 text-white">
        <p className="text-xs font-bold uppercase tracking-[0.25em] text-[#c9a96e]">Canteen &amp; school store</p>
        <h1 className="text-2xl font-black">🥪 {data?.side === 'manager' ? 'Run the canteen' : 'The school canteen'}</h1>
      </header>
      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-semibold text-rose-900">{error}</p> : null}
      {notice ? <p role="status" className="rounded-2xl bg-emerald-100 px-4 py-2 text-sm font-semibold text-emerald-900">{notice}</p> : null}
      {!data && !error ? <p className={MUTED}>Loading…</p> : null}
      {data?.side === 'parent' ? <ParentView data={data} act={act} /> : null}
      {data?.side === 'buyer' ? <BuyerView data={data} /> : null}
      {data?.side === 'manager' ? (
        <>
          <div className="flex flex-wrap gap-2" role="tablist">
            {[['sell', 'Sell'], ['stock', 'Products & stock'], ['report', 'Report'], ['accounts', 'Allowance accounts']].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? PRIMARY : SECONDARY} onClick={() => setTab(key)}>{label}</button>
            ))}
          </div>
          {tab === 'sell' ? <SellTab data={data} act={act} /> : null}
          {tab === 'stock' ? <StockTab data={data} act={act} /> : null}
          {tab === 'report' ? <ReportTab /> : null}
          {tab === 'accounts' ? <AccountsTab act={act} /> : null}
        </>
      ) : null}
    </div>
  );
}
