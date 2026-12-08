// A receipt for a payment to the school (online through Flutterwave, or a transfer the school
// confirmed), opened in a new tab to print or save as PDF. Built from what the page already has,
// so it costs no request.

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const money = kobo => `₦${(Number(kobo || 0) / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateText = value => {
  const time = Date.parse(String(value || ''));
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' }) : String(value || '');
};

/**
 * receipt: { schoolName, receiptNo, date, payerName, studentName, item, amountKobo, chargeKobo,
 * method ('online' | 'bank'), reference, confirmedBy }
 */
export function receiptHtml(receipt) {
  const charge = Number(receipt.chargeKobo || 0);
  const rows = [
    ['Receipt no.', receipt.receiptNo],
    ['Date', dateText(receipt.date)],
    ['Received from', receipt.payerName],
    receipt.studentName ? ['For (student)', receipt.studentName] : null,
    ['Payment for', receipt.item],
    ['Paid by', receipt.method === 'online' ? 'Online (Flutterwave)' : receipt.method === 'bank' ? 'Bank transfer' : receipt.method || '—'],
    receipt.reference ? ['Reference', receipt.reference] : null,
    receipt.confirmedBy ? ['Confirmed by', receipt.confirmedBy] : null,
  ].filter(Boolean);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Receipt ${escapeHtml(receipt.receiptNo)}</title><style>
    body { font-family: Arial, sans-serif; color: #000; background: #fff; margin: 0; }
    .sheet { max-width: 560px; margin: 24px auto; border: 2px solid #191970; border-radius: 12px; padding: 24px; }
    h1 { margin: 0; font-size: 22px; color: #191970; } h2 { margin: 4px 0 16px; font-size: 14px; letter-spacing: .2em; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; } td { padding: 6px 0; border-bottom: 1px solid #ddd; vertical-align: top; }
    td:first-child { color: #333; width: 40%; } .total td { font-weight: bold; font-size: 16px; border-bottom: none; padding-top: 12px; }
    .paid { display: inline-block; margin-top: 16px; border: 2px solid #047857; color: #047857; padding: 4px 12px; border-radius: 8px; font-weight: bold; }
    p { font-size: 12px; color: #333; }
    @media print { .sheet { border-color: #000; } }
  </style></head><body><div class="sheet">
    <h1>${escapeHtml(receipt.schoolName)}</h1><h2>Payment receipt</h2>
    <table>${rows.map(([label, value]) => `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`).join('')}
      <tr class="total"><td>Amount received</td><td>${money(receipt.amountKobo)}</td></tr>
      ${charge > 0 ? `<tr><td>Charges: Flutterwave and Ndovera (paid by the payer)</td><td>${money(charge)}</td></tr><tr><td>Total paid</td><td>${money(Number(receipt.amountKobo || 0) + charge)}</td></tr>` : ''}
    </table>
    <span class="paid">PAID</span>
    <p>Issued through Ndovera. Keep this receipt for your records.</p>
  </div></body></html>`;
}

export function printReceipt(receipt) {
  const win = window.open('', '_blank');
  if (!win) throw new Error('Allow pop-ups for Ndovera to open the receipt.');
  win.document.open();
  win.document.write(receiptHtml(receipt));
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 300);
}

/** The receipt for an online payment from the school_payments list. */
export const onlinePaymentReceipt = (payment, schoolName) => ({
  schoolName, receiptNo: payment.id, date: payment.paidAt || payment.createdAt, payerName: payment.payerName || 'Parent', studentName: payment.studentName,
  item: payment.label || payment.purposeLabel, amountKobo: payment.amountKobo, chargeKobo: payment.chargeKobo, method: 'online', reference: payment.id,
});

/** The receipt for an admission fee, once it is paid (online, or a transfer the school confirmed). */
export const admissionReceipt = app => ({
  schoolName: app.schoolName, receiptNo: app.payment.reference || `ADM-${String(app.id).slice(-8).toUpperCase()}`, date: app.payment.verifiedAt || app.payment.paidOn,
  payerName: app.payment.payerName || app.parentName, studentName: app.studentName, item: `Admission fee — ${app.desiredClass}`,
  amountKobo: Math.round(Number(app.payment.amount || app.feeNaira || 0) * 100), chargeKobo: Math.round(Number(app.payment.chargeNaira || 0) * 100),
  method: app.payment.method || 'bank', reference: app.payment.reference, confirmedBy: app.payment.method === 'online' ? 'Flutterwave' : 'The school',
});

/** The receipt for an acceptance fee (the first payment towards the new student's fees). */
export const acceptanceReceipt = app => ({
  schoolName: app.schoolName, receiptNo: app.acceptance.reference || `ACC-${String(app.id).slice(-8).toUpperCase()}`, date: app.acceptance.verifiedAt || app.acceptance.paidOn,
  payerName: app.acceptance.payerName || app.parentName, studentName: app.studentName, item: `Acceptance fee — ${app.offer?.className || app.desiredClass} (towards school fees)`,
  amountKobo: Math.round(Number(app.acceptance.amount || 0) * 100), chargeKobo: Math.round(Number(app.acceptance.chargeNaira || 0) * 100),
  method: app.acceptance.method || 'bank', reference: app.acceptance.reference, confirmedBy: app.acceptance.method === 'online' ? 'Flutterwave' : 'The school',
});
