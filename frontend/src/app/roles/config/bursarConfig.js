// The bursar manages fees: setting them, billing, taking payments, receipts, discounts,
// online payments and wallets. The Owner and Head of School can do all of this too.
const bursarConfig = {
  roleTitle: 'Bursar Dashboard',
  watermark: 'BURSAR',
  sections: {
    overview: { title: 'Fees & Billing', subtitle: 'Set fees, bill students, take payments and follow up balances.' },
    fees: { title: 'Fee Management', subtitle: 'Tuition, transport and other charges.' },
    receipts: { title: 'Receipts', subtitle: 'View and issue receipts for approved payments.' },
    'ai-assistant': { title: 'Ndovera AI', subtitle: 'Chat with Ndovera AI for fee notices and drafting support.' },
    settings: { title: 'Profile & Security', subtitle: 'Manage your account.' },
  },
};

export default bursarConfig;
