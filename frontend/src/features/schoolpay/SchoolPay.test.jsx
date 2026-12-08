import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import PaySchoolPage from './PaySchoolPage';
import WalletPage from './WalletPage';
import AdmissionOfficePage from './AdmissionOfficePage';
import { AdmissionFormPage, AdmissionTrackPage } from './AdmissionPublicPages';
import EntranceExamPage from './EntranceExamPage';
import { admissionReceipt, receiptHtml } from './receipt';
import * as api from './schoolPayApi';

let mockRouteParams = {};
const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => {
  const ReactLib = require('react');
  return { useParams: () => mockRouteParams, useNavigate: () => mockNavigate, Link: ({ to, children, ...rest }) => ReactLib.createElement('a', { href: to, ...rest }, children) };
}, { virtual: true });
jest.mock('./schoolPayApi', () => ({
  __esModule: true, ...jest.requireActual('./schoolPayApi'),
  getPayOptions: jest.fn(), startCheckout: jest.fn(), confirmPayment: jest.fn(), getMyWallets: jest.fn(), claimWalletTopUp: jest.fn(), getSchoolWallets: jest.fn(),
  getAdmissionDesk: jest.fn(), decideApplicationPayment: jest.fn(), getAdmissionForm: jest.fn(), sendAdmissionForm: jest.fn(), getMyApplication: jest.fn(), claimAdmissionPaid: jest.fn(),
  setExamScore: jest.fn(), openEntranceExam: jest.fn(), handInEntranceExam: jest.fn(), uploadAdmissionDocument: jest.fn(),
  getOfferQuote: jest.fn(), makeOffer: jest.fn(), claimAcceptancePaid: jest.fn(), acceptOffer: jest.fn(), findMyApplication: jest.fn(),
}));

const at = (path, route, element) => {
  const names = route.split('/'); const parts = path.split('/');
  mockRouteParams = Object.fromEntries(names.map((name, i) => [name, parts[i]]).filter(([name]) => name.startsWith(':')).map(([name, value]) => [name.slice(1), value]));
  return render(element);
};

test('the charge is the parent’s: the school receives the amount, the parent sees what they pay', () => {
  expect(api.parentCharge(5_000_000)).toEqual({ amountKobo: 5_000_000, platformKobo: 25_000, flutterwaveKobo: 76_800, chargeKobo: 101_800, grossKobo: 5_101_800 });
  expect(api.parentCharge(50_000_000).flutterwaveKobo).toBe(215_000);
  expect(api.parentCharge(50_000_000).platformKobo).toBe(250_000);
});

test('a parent pays school fees online and sees the charge before paying', async () => {
  api.getPayOptions.mockResolvedValue({ success: true, online: true, fee: { percent: 1.505, capNaira: 2150 }, walletOn: true, items: [], payments: [], bank: null,
    students: [{ id: 'ada', name: 'Ada Obi', feesOwedKobo: 15_000_000, wallet: { balanceKobo: 0 } }] });
  api.startCheckout.mockResolvedValue({ success: true, link: 'https://checkout.example/x' });
  const assign = jest.fn();
  Object.defineProperty(window, 'location', { value: { ...window.location, assign, search: '' }, writable: true });
  at('/roles/parent/pay-school', '/roles/:role/pay-school', <PaySchoolPage />);
  expect(await screen.findByText('Fees owed: ₦150,000')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: '50000' } });
  expect(screen.getByText('₦51,018')).toBeInTheDocument();
  expect(screen.getByText('₦250')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Pay ₦51,018' }));
  await waitFor(() => expect(api.startCheckout).toHaveBeenCalledWith(expect.objectContaining({ purpose: 'fees', studentId: 'ada', amount: '50000' })));
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.example/x'));
});

test('a parent tells the school about a wallet transfer', async () => {
  api.getMyWallets.mockResolvedValue({ success: true, online: false, canControl: true, canClaim: true, bank: { bankName: 'Zenith', accountName: 'Genesis', accountNumber: '0123456789' },
    children: [{ id: 'ada', name: 'Ada Obi', wallet: { balanceKobo: 250_000, dailyLimitKobo: 0, frozen: false, leftTodayKobo: null }, history: [] }] });
  api.claimWalletTopUp.mockResolvedValue({ success: true });
  at('/roles/parent/wallet', '/roles/:role/wallet', <WalletPage />);
  expect(await screen.findByText('₦2,500')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'I paid by transfer' }));
  fireEvent.change(screen.getByLabelText(/Amount paid/), { target: { value: '3000' } });
  fireEvent.change(screen.getByLabelText(/Paid in the name of/), { target: { value: 'Mrs Obi' } });
  fireEvent.click(screen.getByRole('button', { name: 'Tell the school' }));
  await waitFor(() => expect(api.claimWalletTopUp).toHaveBeenCalledWith('ada', expect.objectContaining({ amount: '3000', payerName: 'Mrs Obi' })));
});

const application = { id: 'a1', status: 'pending', studentName: 'Chika Obi', desiredClass: 'JSS 1 A', parentName: 'Mrs Obi', parentEmail: 'mum@obi.test', parentPhone: '0803', createdAt: '2026-12-08T10:00:00Z',
  student: { dateOfBirth: '2014-05-02', gender: 'Female' }, academic: {}, parent: { name: 'Mrs Obi' }, medical: {}, transport: {}, hostel: {}, feeNaira: 5000, paymentStatus: 'claimed',
  payment: { method: 'bank', payerName: 'Ngozi Obi', amount: 5000, paidOn: '2026-12-08' }, reviewNotes: '', examCode: '', exam: {}, documents: [] };

test('the HoS checks an admission fee paid by transfer', async () => {
  api.getAdmissionDesk.mockResolvedValue({ success: true, canManage: true, link: 'https://ndovera.com/apply/abc', classes: [{ id: 'jss1', label: 'JSS 1 A' }], applications: [application],
    settings: { open: true, feeNaira: 5000, payBank: true, payOnline: false, onlineReady: false, intro: '', bank: { bankName: 'Zenith', accountName: 'G', accountNumber: '1' }, formCode: 'abc', examMode: 'off', exam: { questions: [] }, requiredDocs: [] } });
  api.decideApplicationPayment.mockResolvedValue({ success: true, application: { ...application, paymentStatus: 'paid' } });
  at('/roles/hos/admission-office', '/roles/:role/admission-office', <AdmissionOfficePage />);
  expect(await screen.findByText('https://ndovera.com/apply/abc')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Payments to check \(1\)/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Chika Obi' }));
  fireEvent.click(screen.getByRole('button', { name: 'Payment received' }));
  await waitFor(() => expect(api.decideApplicationPayment).toHaveBeenCalledWith('a1', true, ''));
});

test('a parent fills the admission form and lands on their application page; then says they paid', async () => {
  api.getAdmissionForm.mockResolvedValue({ success: true, school: { name: 'Genesis School', logoUrl: '' }, open: true, intro: '', feeNaira: 5000, payBank: true, payOnline: false, classes: ['JSS 1 A'] });
  api.sendAdmissionForm.mockResolvedValue({ success: true, token: 'tok123' });
  at('/apply/abc', '/apply/:code', <AdmissionFormPage />);
  expect(await screen.findByText('Genesis School')).toBeInTheDocument();
  const [childName, parentName] = screen.getAllByLabelText(/Full name/);
  fireEvent.change(childName, { target: { value: 'Chika Obi' } });
  fireEvent.change(parentName, { target: { value: 'Mrs Obi' } });
  fireEvent.change(screen.getByLabelText(/Class applying for/), { target: { value: 'JSS 1 A' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
  await waitFor(() => expect(api.sendAdmissionForm).toHaveBeenCalledWith('abc', expect.objectContaining({ studentName: 'Chika Obi', parentName: 'Mrs Obi', desiredClass: 'JSS 1 A', website: '' })));
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/admission/tok123?new=1'));
});

test('the application page shows the bank and takes "I have paid"', async () => {
  api.getMyApplication.mockResolvedValue({ success: true, application: { id: 'a1', schoolName: 'Genesis School', studentName: 'Chika Obi', desiredClass: 'JSS 1 A', status: 'awaiting_payment', createdAt: '2026-12-08', feeNaira: 5000, paymentStatus: 'unpaid', payment: {}, payBank: true, payOnline: false, bank: { bankName: 'Zenith', accountName: 'Genesis', accountNumber: '0123456789', note: '' }, submitted: false, examMode: 'off', requiredDocs: ['Birth certificate'], documents: [] } });
  api.claimAdmissionPaid.mockResolvedValue({ success: true, application: { id: 'a1', schoolName: 'Genesis School', studentName: 'Chika Obi', desiredClass: 'JSS 1 A', status: 'awaiting_payment', createdAt: '2026-12-08', feeNaira: 5000, paymentStatus: 'claimed', payment: {}, payBank: true, payOnline: false, bank: null, submitted: false, examMode: 'off', requiredDocs: ['Birth certificate'], documents: [] } });
  Object.defineProperty(window, 'location', { value: { ...window.location, search: '' }, writable: true });
  at('/admission/tok', '/admission/:token', <AdmissionTrackPage />);
  expect(await screen.findByText(/Zenith · 0123456789/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Paid in the name of/), { target: { value: 'Ngozi Obi' } });
  fireEvent.click(screen.getByRole('button', { name: 'I have paid' }));
  expect(await screen.findByText('Thank you. The school will check the payment.')).toBeInTheDocument();
  expect(screen.getByText('Your form is sent once the school confirms your payment.')).toBeInTheDocument();
});

test('a paid admission fee gets a receipt with the payer, the fee and the charge', () => {
  const receipt = admissionReceipt({ id: 'adm_1_abcdefgh', schoolName: 'Genesis School', studentName: 'Chika Obi', desiredClass: 'JSS 1 A', parentName: 'Mrs Obi', feeNaira: 10000,
    payment: { method: 'online', amount: 10000, chargeNaira: 151, reference: 'spay_x', verifiedAt: '2026-12-08T10:00:00Z', payerName: 'Ngozi Obi' } });
  const html = receiptHtml(receipt);
  expect(html).toContain('Genesis School');
  expect(html).toContain('Ngozi Obi');
  expect(html).toContain('₦10,000.00');
  expect(html).toContain('₦151.00');
  expect(html).toContain('₦10,151.00');
  expect(html).toContain('spay_x');
});

test('the child writes the entrance exam with the code and hands in', async () => {
  api.openEntranceExam.mockResolvedValue({ success: true, schoolName: 'Genesis School', studentName: 'Chika Obi', desiredClass: 'JSS 1 A', instructions: '', durationMinutes: 30,
    endsAt: new Date(Date.now() + 1_800_000).toISOString(), questions: [{ id: 'q1', text: '2 + 2 = ?', options: ['3', '4'] }] });
  api.handInEntranceExam.mockResolvedValue({ success: true, message: 'Your exam has been handed in. Thank you, and good luck!' });
  render(<EntranceExamPage />);
  fireEvent.change(screen.getByLabelText(/Exam code/), { target: { value: 'abcd2345' } });
  fireEvent.click(screen.getByRole('button', { name: 'Start the exam' }));
  expect(await screen.findByText('2 + 2 = ?')).toBeInTheDocument();
  expect(api.openEntranceExam).toHaveBeenCalledWith('ABCD2345');
  fireEvent.click(screen.getByLabelText('B. 4'));
  fireEvent.click(screen.getByRole('button', { name: 'Hand in' }));
  await waitFor(() => expect(api.handInEntranceExam).toHaveBeenCalledWith('ABCD2345', { q1: 1 }));
  expect(await screen.findByText(/handed in/)).toBeInTheDocument();
});

test('ICT sees the exam code and types a score', async () => {
  const sent = { ...application, status: 'pending', paymentStatus: 'paid', examCode: 'ABCD2345' };
  api.getAdmissionDesk.mockResolvedValue({ success: true, canManage: false, canScore: true, link: 'https://ndovera.com/apply/abc', examLink: 'https://ndovera.com/entrance-exam', classes: [], applications: [sent],
    settings: { open: true, feeNaira: 5000, payBank: true, payOnline: false, onlineReady: false, intro: '', bank: {}, formCode: 'abc', examMode: 'manual', examOpen: false, exam: { maxScore: 100, questions: [] }, requiredDocs: [] } });
  api.setExamScore.mockResolvedValue({ success: true, application: { ...sent, exam: { score: 64, max: 100, source: 'typed', enteredBy: 'ICT' } } });
  at('/roles/ict/admission-office', '/roles/:role/admission-office', <AdmissionOfficePage />);
  expect(await screen.findByText('Exam ABCD2345')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Chika Obi' }));
  fireEvent.change(screen.getByLabelText(/Exam score/), { target: { value: '64' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save the score' }));
  await waitFor(() => expect(api.setExamScore).toHaveBeenCalledWith('a1', { score: 64, max: 100 }));
  expect(await screen.findByText('64/100')).toBeInTheDocument();
});

test('the HoS offers a place: the acceptance fee is the school’s share of the class’s fees', async () => {
  const sent = { ...application, status: 'pending', paymentStatus: 'paid', examCode: 'ABCD2345', offer: {}, acceptance: {} };
  api.getAdmissionDesk.mockResolvedValue({ success: true, canManage: true, canScore: true, link: 'https://ndovera.com/apply/abc', examLink: '', classes: [{ id: 'jss1', label: 'JSS 1 A' }], applications: [sent],
    settings: { open: true, feeNaira: 5000, payBank: true, payOnline: false, onlineReady: false, intro: '', bank: {}, formCode: 'abc', examMode: 'off', exam: { questions: [] }, requiredDocs: [], acceptancePercent: 40 } });
  api.getOfferQuote.mockResolvedValue({ success: true, termId: 't1', termName: 'First Term 2026/2027', termFeeNaira: 150000, percent: 40, amountNaira: 60000,
    items: [{ name: 'Tuition', amount: 130000, required: true }, { name: 'Books', amount: 20000, required: true }, { name: 'Lessons', amount: 10000, required: false }] });
  api.makeOffer.mockResolvedValue({ success: true, emailed: true, application: { ...sent, status: 'offered', offer: { classId: 'jss1', className: 'JSS 1 A', amountNaira: 60000, offeredAt: '2026-12-08', offeredBy: 'HOS' }, acceptance: { status: 'unpaid' } } });
  at('/roles/hos/admission-office', '/roles/:role/admission-office', <AdmissionOfficePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Chika Obi' }));
  fireEvent.click(screen.getByRole('button', { name: 'Offer a place' }));
  expect(await screen.findByText('Total fees: ₦150,000')).toBeInTheDocument();
  expect(screen.getByLabelText(/Acceptance fee/)).toHaveValue('60000');
  // This child pays less tuition and takes lessons: the acceptance fee follows the fees.
  fireEvent.change(screen.getByDisplayValue('130000'), { target: { value: '100000' } });
  fireEvent.click(screen.getByLabelText('Charge Lessons'));
  expect(await screen.findByText('Total fees: ₦130,000')).toBeInTheDocument();
  expect(screen.getByLabelText(/Acceptance fee/)).toHaveValue('52000');
  fireEvent.click(screen.getByRole('button', { name: 'Send the offer' }));
  await waitFor(() => expect(api.makeOffer).toHaveBeenCalledWith('a1', expect.objectContaining({ classId: 'jss1', amountNaira: 52000, percent: 40, termId: 't1',
    feeLines: [{ name: 'Tuition', amount: 100000 }, { name: 'Books', amount: 20000 }, { name: 'Lessons', amount: 10000 }] })));
  expect(await screen.findByText(/Offer sent for Chika Obi. The parent has been emailed./)).toBeInTheDocument();
});

test('the parent sees the offer and says they paid the acceptance fee', async () => {
  const offered = { id: 'a1', schoolName: 'Genesis School', studentName: 'Chika Obi', desiredClass: 'JSS 1 A', status: 'offered', createdAt: '2026-12-08', feeNaira: 0, paymentStatus: 'none', payment: {},
    payBank: true, payOnline: false, bank: { bankName: 'Zenith', accountName: 'Genesis', accountNumber: '0123456789' }, submitted: true, examMode: 'off', requiredDocs: [], documents: [],
    offer: { className: 'JSS 1 A', amountNaira: 60000, message: 'Welcome!', respondBy: '2026-12-20', offeredAt: '2026-12-08', termName: 'First Term', termFeeNaira: 150000, feeLines: [{ name: 'Tuition', amount: 130000 }, { name: 'Books', amount: 20000 }] }, acceptance: { status: 'unpaid' } };
  api.getMyApplication.mockResolvedValue({ success: true, application: offered });
  api.claimAcceptancePaid.mockResolvedValue({ success: true, application: { ...offered, acceptance: { status: 'claimed' } } });
  Object.defineProperty(window, 'location', { value: { ...window.location, search: '' }, writable: true });
  at('/admission/tok', '/admission/:token', <AdmissionTrackPage />);
  expect(await screen.findByText('Offer of admission')).toBeInTheDocument();
  expect(screen.getByText('Welcome!')).toBeInTheDocument();
  expect(screen.getByText('₦150,000')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Name the payment was made in/), { target: { value: 'Ngozi Obi' } });
  fireEvent.click(screen.getByRole('button', { name: 'I have paid the acceptance fee' }));
  await waitFor(() => expect(api.claimAcceptancePaid).toHaveBeenCalledWith('tok', expect.objectContaining({ payerName: 'Ngozi Obi' })));
  expect(await screen.findByText(/enrolled as soon as the school confirms the payment/)).toBeInTheDocument();
});
