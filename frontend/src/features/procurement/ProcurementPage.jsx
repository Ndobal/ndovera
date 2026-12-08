import React, { useCallback, useEffect, useState } from 'react';
import {
  ORDER_STATUS, PAYMENT_STATUS, REQUEST_STATUS, addMaintenance, cancelOrder, cancelRequest, createOrder, decideRequest, disposeAsset, getAsset, getOrder,
  getPurchasing, listAssets, listOrders, listRequests, naira, raiseRequest, receiveGoods, recordInvoice, recordPayment, saveAsset, saveSupplier,
} from './procurementApi';
import { askText } from '../../shared/components/AppDialog';

// Purchasing: staff ask for what they need; the Owner or Head of School approve; store and
// finance staff order from suppliers, receive goods (stock and assets update themselves), record
// the invoice and pay it. The asset register keeps every durable item's story.

const CARD = 'rounded-3xl border border-[#c9a96e]/40 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-slate-100';
const FIELD = 'mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-white/15 dark:bg-slate-950 dark:text-white';
const LABEL = 'block text-xs font-bold text-slate-700 dark:text-slate-200';
const PRIMARY = 'rounded-full bg-[#191970] px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-indigo-600';
const SECONDARY = 'rounded-full border border-[#191970] px-4 py-2 text-sm font-bold text-[#191970] disabled:opacity-60 dark:border-indigo-300 dark:text-indigo-200';
const DANGER = 'rounded-full border border-rose-700 px-4 py-2 text-sm font-bold text-rose-800 dark:border-rose-300 dark:text-rose-200';
const MUTED = 'text-sm text-slate-600 dark:text-slate-300';
const CHIP = 'rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-bold text-slate-800 dark:bg-slate-700 dark:text-slate-100';
const BLANK_LINE = { description: '', quantity: 1, unit: '', estimatedUnitCost: '', itemId: '', asset: false };

function Lines({ lines, priceKey = 'unitPrice', showReceived = false }) {
  return (
    <table className="mt-2 w-full text-left text-sm">
      <thead><tr className="text-xs text-slate-700 dark:text-slate-300"><th className="py-1">Item</th><th>Qty</th><th>Price</th>{showReceived ? <th>Received</th> : null}</tr></thead>
      <tbody>
        {lines.map((line, index) => (
          <tr key={`${line.description}-${index}`} className="border-t border-slate-200 dark:border-white/10">
            <td className="py-1">{line.description}{line.asset ? <span className={`${CHIP} ml-1`}>Asset</span> : null}</td>
            <td>{line.quantity} {line.unit}</td>
            <td>{naira(line[priceKey] ?? line.unitPrice)}</td>
            {showReceived ? <td>{line.received || 0}</td> : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RequestForm({ storeItems, onDone, onCancel }) {
  const [form, setForm] = useState({ reason: '', department: '', neededBy: '', lines: [{ ...BLANK_LINE }] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setLine = (index, key, value) => setForm(current => ({ ...current, lines: current.lines.map((line, i) => (i === index ? { ...line, [key]: value } : line)) }));
  const total = form.lines.reduce((sum, line) => sum + Number(line.quantity || 0) * Number(line.estimatedUnitCost || 0), 0);
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try { const { request } = await raiseRequest(form); onDone(`Sent as ${request.ref}. The Owner or Head of School will decide.`); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return (
    <form className={`${CARD} space-y-3`} onSubmit={submit} aria-label="Ask to buy">
      <p className="font-black">Ask to buy something</p>
      {form.lines.map((line, index) => (
        <div key={index} className="grid gap-2 rounded-2xl border border-slate-200 p-3 sm:grid-cols-6 dark:border-white/10">
          <label className={`${LABEL} sm:col-span-2`}>Item
            <input className={FIELD} list="store-items" value={line.description} onChange={event => {
              const match = storeItems.find(item => item.name === event.target.value);
              setForm(current => ({ ...current, lines: current.lines.map((l, i) => (i === index ? { ...l, description: event.target.value, itemId: match?.id || '', unit: match?.unit || l.unit } : l)) }));
            }} />
          </label>
          <label className={LABEL}>Quantity<input type="number" min="0" step="any" className={FIELD} value={line.quantity} onChange={event => setLine(index, 'quantity', event.target.value)} /></label>
          <label className={LABEL}>Unit<input className={FIELD} value={line.unit} onChange={event => setLine(index, 'unit', event.target.value)} placeholder="box, ream…" /></label>
          <label className={LABEL}>Rough price each (₦)<input type="number" min="0" step="any" className={FIELD} value={line.estimatedUnitCost} onChange={event => setLine(index, 'estimatedUnitCost', event.target.value)} /></label>
          <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={line.asset} onChange={event => setLine(index, 'asset', event.target.checked)} /> Durable (asset)</label>
        </div>
      ))}
      <datalist id="store-items">{storeItems.map(item => <option key={item.id} value={item.name} />)}</datalist>
      <button type="button" className={SECONDARY} onClick={() => setForm(current => ({ ...current, lines: [...current.lines, { ...BLANK_LINE }] }))}>Add another item</button>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={`${LABEL} sm:col-span-3`}>Why is it needed?<textarea className={FIELD} rows={2} value={form.reason} onChange={event => setForm(current => ({ ...current, reason: event.target.value }))} /></label>
        <label className={LABEL}>Department<input className={FIELD} value={form.department} onChange={event => setForm(current => ({ ...current, department: event.target.value }))} /></label>
        <label className={LABEL}>Needed by<input type="date" className={FIELD} value={form.neededBy} onChange={event => setForm(current => ({ ...current, neededBy: event.target.value }))} /></label>
        <p className="self-end text-sm font-bold">About {naira(total)}</p>
      </div>
      {error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
      <div className="flex gap-2"><button type="submit" className={PRIMARY} disabled={busy}>Send request</button><button type="button" className={SECONDARY} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function RequestCard({ request, context, onChanged, onOrder }) {
  const [error, setError] = useState('');
  const run = async action => { setError(''); try { await action(); onChanged(); } catch (err) { setError(err.message); } };
  return (
    <article className={CARD} aria-label={`Purchase request ${request.ref}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-black">{request.ref} · {request.requesterName}{request.department ? ` (${request.department})` : ''}</p>
        <span className={CHIP}>{REQUEST_STATUS[request.status] || request.status}</span>
      </div>
      <p className={MUTED}>{request.reason}{request.neededBy ? ` · needed by ${request.neededBy}` : ''} · about {naira(request.estimatedTotal)}</p>
      {request.decisionNote ? <p className="text-sm"><b>{request.decidedBy}:</b> {request.decisionNote}</p> : null}
      <Lines lines={request.lines} />
      {error ? <p role="alert" className="mt-2 text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {context.canApprove && request.status === 'submitted' ? <>
          <button type="button" className={PRIMARY} onClick={() => run(() => decideRequest(request.id, true, ''))}>Approve</button>
          <button type="button" className={DANGER} onClick={async () => { const note = await askText('Why is it rejected? The person who asked will see this.', ''); if (note) run(() => decideRequest(request.id, false, note)); }}>Reject</button>
        </> : null}
        {context.canManage && request.status === 'approved' ? <button type="button" className={PRIMARY} onClick={() => onOrder(request)}>Raise purchase order</button> : null}
        {(request.requesterId === context.me.id || context.canApprove) && ['submitted', 'approved'].includes(request.status) ? <button type="button" className={SECONDARY} onClick={() => run(() => cancelRequest(request.id))}>Withdraw</button> : null}
      </div>
    </article>
  );
}

function OrderForm({ context, request, onDone, onCancel }) {
  const [supplierId, setSupplierId] = useState(context.suppliers[0]?.id || '');
  const [lines, setLines] = useState(() => (request?.lines || [{ ...BLANK_LINE, unitPrice: '' }]).map(line => ({ ...line, unitPrice: line.unitPrice || '' })));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault(); setError('');
    try { const { order } = await createOrder({ requestId: request?.id, supplierId, lines, note }); onDone(`Purchase order ${order.ref} raised for ${order.supplierName}.`); } catch (err) { setError(err.message); }
  }
  return (
    <form className={`${CARD} space-y-3`} onSubmit={submit} aria-label="Purchase order">
      <p className="font-black">Purchase order{request ? ` for ${request.ref}` : ''}</p>
      {!context.suppliers.length ? <p className={MUTED}>Add a supplier first (Suppliers tab).</p> : null}
      <label className={LABEL}>Supplier<select className={FIELD} value={supplierId} onChange={event => setSupplierId(event.target.value)}>{context.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      {lines.map((line, index) => (
        <div key={index} className="grid gap-2 sm:grid-cols-4">
          <label className={`${LABEL} sm:col-span-2`}>Item<input className={FIELD} value={line.description} onChange={event => setLines(current => current.map((l, i) => (i === index ? { ...l, description: event.target.value } : l)))} /></label>
          <label className={LABEL}>Quantity<input type="number" min="0" step="any" className={FIELD} value={line.quantity} onChange={event => setLines(current => current.map((l, i) => (i === index ? { ...l, quantity: event.target.value } : l)))} /></label>
          <label className={LABEL}>Agreed price each (₦)<input type="number" min="0" step="any" className={FIELD} value={line.unitPrice} onChange={event => setLines(current => current.map((l, i) => (i === index ? { ...l, unitPrice: event.target.value } : l)))} /></label>
        </div>
      ))}
      <label className={LABEL}>Note to the supplier<input className={FIELD} value={note} onChange={event => setNote(event.target.value)} /></label>
      {error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : null}
      <div className="flex gap-2"><button type="submit" className={PRIMARY} disabled={!supplierId}>Raise order</button><button type="button" className={SECONDARY} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function OrderDetail({ orderId, context, onBack }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [receiving, setReceiving] = useState({});
  const [invoice, setInvoice] = useState({ invoiceNo: '', amount: '', date: '' });
  const [payment, setPayment] = useState({ amount: '', method: 'transfer', reference: '' });
  const load = useCallback(() => getOrder(orderId).then(data => setOrder(data.order)).catch(err => setError(err.message)), [orderId]);
  useEffect(() => { load(); }, [load]);
  const run = async action => { setError(''); try { const data = await action(); if (data?.order) setOrder({ ...data.order, receipts: data.order.receipts || order.receipts, payments: data.order.payments || order.payments }); else await load(); } catch (err) { setError(err.message); } };
  if (!order) return <div className={CARD}>{error || 'Loading…'}</div>;
  const open = ['issued', 'partly_received'].includes(order.status);
  return (
    <section className="space-y-3" aria-label={`Purchase order ${order.ref}`}>
      <button type="button" className={SECONDARY} onClick={onBack}>← Orders</button>
      <article className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-lg font-black">{order.ref} · {order.supplierName}</p>
          <span className="flex gap-1"><span className={CHIP}>{ORDER_STATUS[order.status]}</span><span className={CHIP}>{PAYMENT_STATUS[order.paymentStatus]}</span></span>
        </div>
        <p className={MUTED}>Total {naira(order.total)}{order.invoiceNo ? ` · invoice ${order.invoiceNo}: ${naira(order.invoiceAmount)} · paid ${naira(order.paidAmount)} · owed ${naira(order.balance)}` : ''}</p>
        <Lines lines={order.lines} showReceived />
      </article>
      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-bold text-rose-900 dark:bg-rose-900/50 dark:text-rose-100">{error}</p> : null}
      {context.canManage && open ? (
        <form className={`${CARD} space-y-2`} aria-label="Goods received" onSubmit={event => { event.preventDefault(); run(() => receiveGoods(order.id, { lines: Object.entries(receiving).map(([index, quantity]) => ({ index: Number(index), quantity })) })); setReceiving({}); }}>
          <p className="font-black">Goods received</p>
          {order.lines.map((line, index) => (line.received < line.quantity ? (
            <label key={index} className={LABEL}>{line.description} ({line.quantity - line.received} {line.unit} still due)
              <input type="number" min="0" step="any" className={FIELD} value={receiving[index] || ''} onChange={event => setReceiving(current => ({ ...current, [index]: event.target.value }))} />
            </label>
          ) : null))}
          <button type="submit" className={PRIMARY}>Record goods received</button>
        </form>
      ) : null}
      {context.canManage && order.status !== 'cancelled' ? (
        <div className="grid gap-3 md:grid-cols-2">
          <form className={`${CARD} space-y-2`} aria-label="Supplier invoice" onSubmit={event => { event.preventDefault(); run(() => recordInvoice(order.id, invoice)); }}>
            <p className="font-black">Supplier’s invoice</p>
            <label className={LABEL}>Invoice number<input className={FIELD} value={invoice.invoiceNo} onChange={event => setInvoice(c => ({ ...c, invoiceNo: event.target.value }))} /></label>
            <label className={LABEL}>Amount (₦)<input type="number" min="0" step="any" className={FIELD} value={invoice.amount} onChange={event => setInvoice(c => ({ ...c, amount: event.target.value }))} /></label>
            <label className={LABEL}>Date<input type="date" className={FIELD} value={invoice.date} onChange={event => setInvoice(c => ({ ...c, date: event.target.value }))} /></label>
            <button type="submit" className={SECONDARY}>Save invoice</button>
          </form>
          <form className={`${CARD} space-y-2`} aria-label="Pay the supplier" onSubmit={event => { event.preventDefault(); run(() => recordPayment(order.id, payment)); setPayment({ amount: '', method: 'transfer', reference: '' }); }}>
            <p className="font-black">Pay the supplier</p>
            <p className={MUTED}>Each payment is also recorded as a school expense (Purchases).</p>
            <label className={LABEL}>Amount (₦)<input type="number" min="0" step="any" className={FIELD} value={payment.amount} onChange={event => setPayment(c => ({ ...c, amount: event.target.value }))} /></label>
            <label className={LABEL}>How<select className={FIELD} value={payment.method} onChange={event => setPayment(c => ({ ...c, method: event.target.value }))}><option value="transfer">Transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="pos">POS</option></select></label>
            <label className={LABEL}>Reference<input className={FIELD} value={payment.reference} onChange={event => setPayment(c => ({ ...c, reference: event.target.value }))} /></label>
            <button type="submit" className={PRIMARY} disabled={order.invoiceAmount == null}>Record payment</button>
          </form>
        </div>
      ) : null}
      {(order.receipts || []).length || (order.payments || []).length ? (
        <article className={CARD}>
          <p className="font-black">History</p>
          <ul className="text-sm">
            {(order.receipts || []).map(r => <li key={r.id}>Goods received by {r.receivedBy} · {new Date(r.createdAt).toLocaleDateString('en-GB')}{r.note ? ` · ${r.note}` : ''}</li>)}
            {(order.payments || []).map(p => <li key={p.id}>Paid {naira(p.amount)} by {p.method}{p.reference ? ` (${p.reference})` : ''} on {p.paidOn} · {p.recordedBy}</li>)}
          </ul>
        </article>
      ) : null}
      {context.canApprove && order.status === 'issued' ? <button type="button" className={DANGER} onClick={() => run(() => cancelOrder(order.id))}>Cancel this order</button> : null}
    </section>
  );
}

const BLANK_ASSET = { name: '', category: '', cost: '', purchaseDate: '', location: '', department: '', assignedTo: '', condition: 'good', description: '' };

function Assets({ context }) {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [assets, setAssets] = useState(null);
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(null);
  const [maintenance, setMaintenance] = useState({ note: '', cost: '' });
  const [error, setError] = useState('');
  const load = useCallback(() => listAssets(status, q).then(data => setAssets(data.assets || [])).catch(err => setError(err.message)), [status, q]);
  useEffect(() => { load(); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async action => { setError(''); try { const data = await action(); if (data?.asset) setOpen(data.asset); await load(); } catch (err) { setError(err.message); } };
  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));
  return (
    <section className="space-y-3" aria-label="Asset register">
      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-bold text-rose-900 dark:bg-rose-900/50 dark:text-rose-100">{error}</p> : null}
      {form ? (
        <form className={`${CARD} grid gap-2 sm:grid-cols-3`} aria-label="Asset details" onSubmit={event => { event.preventDefault(); run(() => saveAsset(form)); setForm(null); }}>
          <label className={`${LABEL} sm:col-span-2`}>What is it?<input className={FIELD} value={form.name} onChange={set('name')} /></label>
          <label className={LABEL}>Category<input className={FIELD} value={form.category} onChange={set('category')} placeholder="Furniture, ICT…" /></label>
          <label className={LABEL}>Cost (₦)<input type="number" min="0" step="any" className={FIELD} value={form.cost} onChange={set('cost')} /></label>
          <label className={LABEL}>Bought on<input type="date" className={FIELD} value={form.purchaseDate} onChange={set('purchaseDate')} /></label>
          <label className={LABEL}>Condition<select className={FIELD} value={form.condition} onChange={set('condition')}>{['good', 'fair', 'poor', 'broken'].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
          <label className={LABEL}>Where is it?<input className={FIELD} value={form.location} onChange={set('location')} /></label>
          <label className={LABEL}>Department<input className={FIELD} value={form.department} onChange={set('department')} /></label>
          <label className={LABEL}>With (staff member)<input className={FIELD} value={form.assignedTo} onChange={set('assignedTo')} /></label>
          <div className="flex gap-2 sm:col-span-3"><button type="submit" className={PRIMARY}>Save asset</button><button type="button" className={SECONDARY} onClick={() => setForm(null)}>Cancel</button></div>
        </form>
      ) : open ? (
        <article className={`${CARD} space-y-2`} aria-label={`Asset ${open.assetNo}`}>
          <button type="button" className={SECONDARY} onClick={() => setOpen(null)}>← Assets</button>
          <p className="text-lg font-black">{open.assetNo} · {open.name}</p>
          <p className={MUTED}>{open.category} · {naira(open.cost)} · {open.location || 'no location'}{open.assignedTo ? ` · with ${open.assignedTo}` : ''} · condition {open.condition} · {open.status.replace('_', ' ')}</p>
          {open.disposalNote ? <p className="text-sm"><b>Disposed:</b> {open.disposalNote}</p> : null}
          <ul className="text-sm">{(open.events || []).map(e => <li key={e.id}>{new Date(e.createdAt).toLocaleDateString('en-GB')} · {e.kind}: {e.note}{e.cost ? ` (${naira(e.cost)})` : ''} · {e.byName}</li>)}</ul>
          {open.status !== 'disposed' && context.canManage ? <>
            <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); run(() => addMaintenance(open.id, maintenance)); setMaintenance({ note: '', cost: '' }); }}>
              <label className={`${LABEL} flex-1`}>Maintenance or repair done<input className={FIELD} value={maintenance.note} onChange={event => setMaintenance(c => ({ ...c, note: event.target.value }))} /></label>
              <label className={LABEL}>Cost (₦)<input type="number" min="0" step="any" className={FIELD} value={maintenance.cost} onChange={event => setMaintenance(c => ({ ...c, cost: event.target.value }))} /></label>
              <button type="submit" className={SECONDARY}>Add</button>
            </form>
            <div className="flex gap-2">
              <button type="button" className={SECONDARY} onClick={() => setForm({ ...BLANK_ASSET, ...open })}>Edit, move or reassign</button>
              {context.canApprove ? <button type="button" className={DANGER} onClick={async () => { const note = await askText('How was it disposed of (sold, scrapped, donated…)?', ''); if (note) run(() => disposeAsset(open.id, note)); }}>Dispose</button> : null}
            </div>
          </> : null}
        </article>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            {context.canManage ? <button type="button" className={PRIMARY} onClick={() => setForm({ ...BLANK_ASSET })}>Add an asset</button> : null}
            <label className={`${LABEL} flex-1`}>Search<input className={FIELD} value={q} onChange={event => setQ(event.target.value)} placeholder="Name, number, location, holder" /></label>
            <label className={LABEL}>Show<select className={FIELD} value={status} onChange={event => setStatus(event.target.value)}><option value="">In use</option><option value="disposed">Disposed of</option></select></label>
          </div>
          {!assets ? <p className={MUTED}>Loading…</p> : !assets.length ? <p className={MUTED}>No assets here.</p> : null}
          <div className="grid gap-2 md:grid-cols-2">
            {(assets || []).map(asset => (
              <button key={asset.id} type="button" className={`${CARD} text-left`} onClick={() => run(() => getAsset(asset.id))} aria-label={`Open asset ${asset.assetNo}`}>
                <p className="font-black">{asset.assetNo} · {asset.name}</p>
                <p className={MUTED}>{asset.location || 'no location'}{asset.assignedTo ? ` · ${asset.assignedTo}` : ''} · {asset.condition} · {naira(asset.cost)}</p>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Suppliers({ context, onSaved }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '' });
  const [error, setError] = useState('');
  return (
    <section className="space-y-3" aria-label="Suppliers">
      {context.canManage ? (
        <form className={`${CARD} grid gap-2 sm:grid-cols-4`} onSubmit={async event => { event.preventDefault(); setError(''); try { await saveSupplier(form); setForm({ name: '', phone: '', email: '', address: '' }); onSaved(); } catch (err) { setError(err.message); } }}>
          <label className={LABEL}>Supplier<input className={FIELD} value={form.name} onChange={event => setForm(c => ({ ...c, name: event.target.value }))} /></label>
          <label className={LABEL}>Phone<input className={FIELD} value={form.phone} onChange={event => setForm(c => ({ ...c, phone: event.target.value }))} /></label>
          <label className={LABEL}>Email<input className={FIELD} value={form.email} onChange={event => setForm(c => ({ ...c, email: event.target.value }))} /></label>
          <div className="flex items-end"><button type="submit" className={PRIMARY}>Add supplier</button></div>
          {error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200 sm:col-span-4">{error}</p> : null}
        </form>
      ) : null}
      <ul className="space-y-2">{context.suppliers.map(s => <li key={s.id} className={CARD}><b>{s.name}</b> <span className={MUTED}>{[s.phone, s.email, s.address].filter(Boolean).join(' · ')}</span></li>)}</ul>
    </section>
  );
}

export default function ProcurementPage() {
  const [context, setContext] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('mine');
  const [status, setStatus] = useState('submitted');
  const [list, setList] = useState(null);
  const [asking, setAsking] = useState(false);
  const [ordering, setOrdering] = useState(null);
  const [openOrder, setOpenOrder] = useState('');

  const loadContext = useCallback(() => getPurchasing().then(setContext).catch(err => setError(err.message)), []);
  useEffect(() => { loadContext(); }, [loadContext]);
  const loadList = useCallback(() => {
    setList(null);
    if (tab === 'requests') listRequests(status).then(data => setList(data.requests || [])).catch(err => setError(err.message));
    if (tab === 'orders') listOrders(status === 'done' ? 'done' : '').then(data => setList(data.orders || [])).catch(err => setError(err.message));
  }, [tab, status]);
  useEffect(() => { loadList(); }, [loadList]);
  const refresh = () => { loadContext(); loadList(); };

  if (!context) return <div className="p-8">{error ? <p role="alert" className="text-sm font-bold text-rose-800 dark:text-rose-200">{error}</p> : <p className={MUTED}>Loading…</p>}</div>;
  const staffSide = context.canManage || context.canApprove;
  const tabs = [['mine', 'My requests'], ...(staffSide ? [['requests', 'Purchase requests'], ['orders', 'Purchase orders'], ['assets', 'Assets'], ['suppliers', 'Suppliers']] : [])];
  const summary = context.summary;

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-8">
      <header className={CARD}>
        <h1 className="text-2xl font-black text-[#191970] dark:text-white">Purchasing and assets</h1>
        <p className={MUTED}>Ask for what you need; the Owner or Head of School approve it; the store orders it, receives it and pays the supplier. Stock and the asset register update themselves.</p>
        {summary ? (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[['Waiting for approval', summary.requestsWaiting], ['Orders open', summary.ordersOpen], ['Stock value', naira(summary.stockValue)], ['Assets', summary.assets], ['Asset value', naira(summary.assetValue)]].map(([label, value]) => (
              <div key={label} className="rounded-2xl bg-slate-100 p-3 text-slate-900 dark:bg-slate-800 dark:text-slate-100"><p className="text-xs font-bold">{label}</p><p className="text-lg font-black">{value}</p></div>
            ))}
          </div>
        ) : null}
        {summary?.lowStock?.length ? <p className="mt-2 rounded-xl bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900 dark:bg-amber-900/50 dark:text-amber-100">Running low: {summary.lowStock.map(item => `${item.name} (${item.quantity} ${item.unit})`).join(', ')}</p> : null}
        {!asking && !ordering && !openOrder ? <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={PRIMARY} onClick={() => { setAsking(true); setNotice(''); }}>Ask to buy something</button>
          {context.canApprove ? <button type="button" className={SECONDARY} onClick={() => setOrdering({})}>Order directly</button> : null}
        </div> : null}
      </header>
      {notice ? <p role="status" className="rounded-2xl bg-emerald-100 px-4 py-2 text-sm font-bold text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100">{notice}</p> : null}
      {error ? <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-2 text-sm font-bold text-rose-900 dark:bg-rose-900/50 dark:text-rose-100">{error}</p> : null}
      {asking ? <RequestForm storeItems={context.storeItems} onCancel={() => setAsking(false)} onDone={message => { setAsking(false); setNotice(message); refresh(); }} /> : null}
      {ordering ? <OrderForm context={context} request={ordering.id ? ordering : null} onCancel={() => setOrdering(null)} onDone={message => { setOrdering(null); setNotice(message); setTab('orders'); setStatus(''); refresh(); }} /> : null}
      {openOrder ? <OrderDetail orderId={openOrder} context={context} onBack={() => { setOpenOrder(''); refresh(); }} /> : (
        <>
          {tabs.length > 1 ? (
            <div className="flex flex-wrap gap-2" role="tablist">
              {tabs.map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setStatus(key === 'requests' ? 'submitted' : ''); }}
                  className={`rounded-full px-4 py-2 text-sm font-bold ${tab === key ? 'bg-[#191970] text-white dark:bg-indigo-600' : 'border border-[#191970] text-[#191970] dark:border-indigo-300 dark:text-indigo-200'}`}>{label}</button>
              ))}
            </div>
          ) : null}
          {tab === 'requests' ? (
            <label className={`${LABEL} max-w-xs`}>Show<select className={FIELD} value={status} onChange={event => setStatus(event.target.value)}>{Object.entries(REQUEST_STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          ) : tab === 'orders' ? (
            <label className={`${LABEL} max-w-xs`}>Show<select className={FIELD} value={status} onChange={event => setStatus(event.target.value)}><option value="">Open orders</option><option value="done">Received or cancelled</option></select></label>
          ) : null}
          {tab === 'mine' ? (
            <div className="space-y-2">
              {!context.mine.length ? <p className={MUTED}>You have not asked to buy anything yet.</p> : null}
              {context.mine.map(request => <RequestCard key={request.id} request={request} context={context} onChanged={refresh} onOrder={setOrdering} />)}
            </div>
          ) : tab === 'requests' ? (
            <div className="space-y-2">
              {!list ? <p className={MUTED}>Loading…</p> : !list.length ? <p className={MUTED}>Nothing here.</p> : null}
              {(list || []).map(request => <RequestCard key={request.id} request={request} context={context} onChanged={refresh} onOrder={setOrdering} />)}
            </div>
          ) : tab === 'orders' ? (
            <div className="space-y-2">
              {!list ? <p className={MUTED}>Loading…</p> : !list.length ? <p className={MUTED}>No orders here.</p> : null}
              {(list || []).map(order => (
                <button key={order.id} type="button" className={`${CARD} w-full text-left`} onClick={() => setOpenOrder(order.id)} aria-label={`Open order ${order.ref}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-black">{order.ref} · {order.supplierName}</p><span className="flex gap-1"><span className={CHIP}>{ORDER_STATUS[order.status]}</span><span className={CHIP}>{PAYMENT_STATUS[order.paymentStatus]}</span></span></div>
                  <p className={MUTED}>{order.lines.length} item{order.lines.length === 1 ? '' : 's'} · {naira(order.total)}</p>
                </button>
              ))}
            </div>
          ) : tab === 'assets' ? <Assets context={context} /> : <Suppliers context={context} onSaved={loadContext} />}
        </>
      )}
    </div>
  );
}
