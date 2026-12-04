import { askConfirm } from '../../shared/components/AppDialog';

/**
 * When publishing results is held because this term's Ndovera subscription is unpaid, ask the
 * school to pay: "Pay now" opens the invoice (or the subscription page when there is no link).
 * Returns true when the error was the unpaid-fee hold, so the caller need not show it again.
 */
export async function promptTermFeePayment(error) {
  const data = error?.data || {};
  if (data.code !== 'TERM_FEE_UNPAID') return false;
  const pay = await askConfirm(data.message || error.message, { title: 'Pay this term\u2019s subscription', okLabel: 'Pay now' });
  if (pay) {
    const role = window.location.pathname.includes('/roles/hos') ? 'hos' : 'owner';
    if (data.payUrl) window.open(data.payUrl, '_blank', 'noopener');
    else window.location.assign(`/roles/${role}/subscription`);
  }
  return true;
}
