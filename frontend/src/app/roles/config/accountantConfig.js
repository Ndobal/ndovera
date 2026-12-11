// The accountant keeps the school's financial records: income and spending, payroll, bank
// reconciliation and reports. Fees are managed by the bursar (a school can give one person both roles).
const accountantConfig = {
  roleTitle: 'Accountant Dashboard',
  watermark: 'ACCOUNTANT',
  sections: {
    overview: { title: 'Overview', subtitle: 'School income, spending and finance health.' },
    'fee-records': { title: 'Fee Records', subtitle: 'Every student’s fees, payments and balances, to read. The bursar takes payments and changes fees.' },
    receipts: { title: 'Receipts', subtitle: 'Receipts issued for fee payments.' },
    'ai-assistant': { title: 'Ndovera AI', subtitle: 'Chat with Ndovera AI for finance summaries, notices, and professional drafting support.' },
    expenses: { title: 'Expenses', subtitle: 'Record and track school spending.' },
    payroll: { title: 'Payroll', subtitle: 'Process staff salary and payroll reports.' },
    reconciliation: { title: 'Reconciliation', subtitle: 'Match bank records with platform transactions.' },
    'tuck-shop': { title: 'Tuck Shop Finance', subtitle: 'Monitor tuck shop sales and remittance.' },
    reports: { title: 'Finance Reports', subtitle: 'Generate finance reports for leadership.' },
    settings: { title: 'Profile & Security', subtitle: 'Manage your account.' },
  },
};

export default accountantConfig;
