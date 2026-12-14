import React from 'react';
import { readFileSync } from 'fs';
import path from 'path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { contrastRatio, describeProblems, findContrastProblems } from './contrast';
import Sidebar from '../components/Sidebar';
import AmiOverview from '../../features/ami/AmiOverview';
import AmiFinancePage from '../../features/ami/AmiFinancePage';
import AmiProfitLossPage from '../../features/ami/AmiProfitLossPage';
import AmiShareholdersPage from '../../features/ami/AmiShareholdersPage';
import AmiPlatformAnalytics from '../../features/tenants/components/AmiPlatformAnalytics';
import AmiTenantGovernance from '../../features/tenants/components/AmiTenantGovernance';
import { AutoInvoiceCard, BankAccountCard, BillPayments, PaymentClaims } from '../../features/tenants/components/AmiInvoicePayments';
import AdminLibrary from '../../features/library/AdminLibrary';
import SignatureCard from '../../features/school/components/SignatureCard';
import SignatureLine from '../../features/results-engine/components/SignatureLine';
import PublishedResultControls from '../../features/results-engine/components/PublishedResultControls';
import StudentLibrary from '../../features/library/StudentLibrary';
import * as libraryMock from '../../features/library/libraryService';
import * as tenantApiMock from '../../features/tenants/services/tenantApi';
import AmiAuditsPage from '../../app/roles/ami/AmiAuditsPage';
import AmiReportsPage from '../../app/roles/ami/AmiReportsPage';
import StudentAssignments from '../../app/roles/student/StudentAssignments';
import { loadStudentAssignments } from '../../features/classroom/studentTasks';
import { getPlatformFinance, getProfitAndLoss, getPlatformShares, listShareholders, getAmiTenants, getPlatformAnalytics, getSchoolAccessGrants, getAmiAuditLogs, getAmiReportSummary, getAmiTermBills } from '../../features/tenants/services/tenantApi';
import { FinanceReport, IncomeExpenditure, TermFeeTemplate } from '../../features/finance/TermFinance';
import { NextTermCard } from '../../features/finance/simple/SimpleFees';
import { getClasses, getFamilies, getLinkOverview, getPeople, getResultPublishLog, getTermFinanceReport, runFinanceAI } from '../../features/school/services/schoolApi';
import FamilyTablePanel from '../../features/school/components/FamilyTablePanel';
import LinkStudentsPanel from '../../features/school/components/LinkStudentsPanel';
import { ClassesTab } from '../../app/roles/owner/OwnerSettings';
import { getExcursions, getFeeGroups, getFeeReports, getFeesOverview, getNewStudentFees, listFeeRedos } from '../../features/finance/simple/simpleFeesApi';
import RedoFees from '../../features/finance/simple/RedoFees';
import { FeeStartChoice } from '../../features/school/components/AcademicSessionsBoard';
import { ExcursionsCard, FeeGroupsCard, NewStudentsCard } from '../../features/finance/simple/ExtraFees';
import PayrollManagementBoard from '../../features/school/components/PayrollManagementBoard';
import TeacherPayslip from '../../app/roles/teacher/TeacherPayslip';
import { BulkImportModal, RolesEditor } from '../../app/roles/owner/OwnerPeople';
import ParentNotifications from '../../features/communications/ParentNotifications';
import * as commApi from '../../features/communications/communicationsApi';
import HelpCentre from '../../features/help/HelpCentre';
import HelpArticleAdmin from '../../features/help/HelpArticleAdmin';
import PremisesSecurityDashboard from '../../features/security/PremisesSecurityDashboard';
import AmiOutreachPage from '../../features/ami/AmiOutreachPage';
import AmiBackupsPage from '../../features/ami/AmiBackupsPage';
import CompetitionLinksPage from '../../features/competitions/CompetitionLinksPage';
import CompetitionByLinkPage from '../../features/competitions/CompetitionByLinkPage';
import SetupCentrePage from '../../features/setup/SetupCentrePage';
import TermsCalendarPage from '../../features/calendar/TermsCalendarPage';
import GrowthCentrePage from '../../features/growth/GrowthCentrePage';
import PracticePassesPage from '../../features/practice-arena/PracticePassesPage';
import RedeemCode from '../../features/practice-arena/RedeemCode';
import HomeStrips from '../../features/showcase/HomeStrips';
import MyReviewPage from '../../features/showcase/MyReviewPage';
import AmiHomeShowcase from '../../app/roles/ami/AmiHomeShowcase';
import AmiPassCodes from '../../app/roles/ami/AmiPassCodes';
import AmiCountryPrices from '../../app/roles/ami/AmiCountryPrices';
import { FeaturesPageBody, HomeFeatures } from '../../features/public/FeaturesSections';
import SchoolEventsPage from '../../features/events/SchoolEventsPage';
import * as eventsMock from '../../features/events/eventsApi';
import CanteenPage from '../../features/canteen/CanteenPage';
import { HeadCommentAssistant, TeacherCommentAssistant } from '../../features/results-engine/components/CommentAssistants';
import * as canteenMock from '../../features/canteen/canteenApi';
import MeetingsPage from '../../features/meetings/MeetingsPage';
import * as meetingsMock from '../../features/meetings/meetingsApi';
import DocumentsPage from '../../features/documents/DocumentsPage';
import HelpdeskPage from '../../features/helpdesk/HelpdeskPage';
import ProcurementPage from '../../features/procurement/ProcurementPage';
import HostelPage from '../../features/hostel/HostelPage';
import { BelowBand } from '../../features/results-engine/components/ResultSettingsPanel';
import ParentEmailPrompt from '../../features/family/ParentEmailPrompt';
import BirthdayPrompt from '../../features/family/BirthdayPrompt';
import SchoolClassResults from '../../features/results-engine/components/SchoolClassResults';
import { getResultOverview } from '../../features/school/services/schoolApi';
import PaySchoolPage from '../../features/schoolpay/PaySchoolPage';
import SchoolPayAdminPage from '../../features/schoolpay/SchoolPayAdminPage';
import WalletPage from '../../features/schoolpay/WalletPage';
import AdmissionOfficePage from '../../features/schoolpay/AdmissionOfficePage';
import { AdmissionFormPage, AdmissionTrackPage } from '../../features/schoolpay/AdmissionPublicPages';
import AmiSchoolPayments from '../../features/schoolpay/AmiSchoolPayments';
import PayAccountReminder from '../../features/schoolpay/PayAccountReminder';
import EntranceExamPage from '../../features/schoolpay/EntranceExamPage';
import * as payMock from '../../features/schoolpay/schoolPayApi';
import * as hostelMock from '../../features/hostel/hostelApi';
import * as procurementMock from '../../features/procurement/procurementApi';
import SchoolFeaturesPanel from '../../features/school/components/SchoolFeaturesPanel';
import * as schoolModulesMock from '../../shared/hooks/useSchoolModules';
import * as helpdeskMock from '../../features/helpdesk/helpdeskApi';
import * as documentsMock from '../../features/documents/documentsApi';
import SchoolEmailPanel from '../../features/communications/SchoolEmailPanel';
import * as schoolEmailApi from '../../features/communications/schoolEmailApi';
import PassPayPage from '../../features/practice-arena/PassPayPage';
import BankPayPage from '../../features/practice-arena/BankPayPage';
import PortalLinkPage from '../../features/school/components/PortalLinkPage';
import QuizResults from '../../features/practice-arena/QuizResults';
import ParentInvitePage from '../../features/auth/pages/ParentInvitePage';
import ParentInvitePanel, { StudentEmailDomain } from '../../features/school/components/ParentInvitePanel';
import { getParentInvite, getStudentEmailDomain } from '../../features/school/services/schoolApi';
import ExamRequestPage from '../../features/showcase/ExamRequestPage';
import AmiExamRequests from '../../app/roles/ami/AmiExamRequests';
import AmiBuilderControls from '../../app/roles/ami/AmiBuilderControls';
import AmiNewQuestionsReport from '../../app/roles/ami/AmiNewQuestionsReport';
import { HomeQuestions, PriceTeaser, RoleBenefits, StartSteps, Strengths } from '../../features/public/pages/HomeSections';
import AmiPartnerUpdates from '../../app/roles/ami/AmiPartnerUpdates';
import { ToolkitMessages, WhatsNewPage } from '../../app/roles/growthpartner/PartnerUpdatesPages';
import * as publicSiteApi from '../../features/public/services/publicSiteApi';
import ChildNameChange from '../../app/roles/parent/ChildNameChange';
import * as showcaseApi from '../../features/showcase/showcaseApi';
import * as transportApi from '../../features/transport/transportApi';
import MyBusPage from '../../features/transport/MyBusPage';
import DriverTransportPage from '../../features/transport/DriverTransportPage';
import { getMockPapers, getSchoolPassSubjects, getSchoolPasses, openMockPaper, submitMockPaper } from '../../features/practice-arena/practiceApi';
import MockPapersPanel from '../../features/practice-arena/MockPapersPanel';
import AmiMockPapers from '../../app/roles/ami/AmiMockPapers';
import { getGrowthCentre, getGrowthConversation } from '../../features/school/services/schoolApi';
import { getTermsCalendar } from '../../features/school/services/schoolApi';
import { getSchoolSetup } from '../../features/school/services/schoolApi';
import { listLinkCompetitions, getLinkCompetitionEntries } from '../../features/school/services/schoolApi';
import * as tenantApiForOutreach from '../../features/tenants/services/tenantApi';
import { getBranding, getMyBankDetails, getMyPayslip, getPayroll, getPayrollHistory, getPayrollNote, getPayrollSettings, getWebsiteSections } from '../../features/school/services/schoolApi';

// The colour rule, enforced: no text may clash with its background, in light or dark mode.
// Any new page in the command centre should be added to the list below.

let mockPath = '/roles/ami';
let mockRouteParams = {};
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, className }) => <a href={to} className={className}>{children}</a>,
  NavLink: ({ to, children, className }) => <a href={to} className={typeof className === 'function' ? className({ isActive: to === mockPath }) : className}>{children}</a>,
  useLocation: () => ({ pathname: mockPath, search: '' }),
  useNavigate: () => jest.fn(),
  useParams: () => mockRouteParams,
  Navigate: () => null,
}), { virtual: true });
jest.mock('../../features/classroom/studentTasks', () => ({
  loadStudentAssignments: jest.fn(), readAnswerDraft: jest.fn(() => Promise.resolve(null)), saveAnswerDraft: jest.fn(), clearAnswerDraft: jest.fn(),
}));
jest.mock('../hooks/useFeatureFlags', () => () => ({ featureFlags: { aurasEnabled: true, farmingModeEnabled: true } }));
jest.mock('../../features/communications/communicationsApi', () => ({ ...jest.requireActual('../../features/communications/communicationsApi'), getInbox: jest.fn(() => Promise.resolve({ items: [] })), getMyChoices: jest.fn(), saveMyChoices: jest.fn(() => Promise.resolve({})), markInboxRead: jest.fn(() => Promise.resolve({})) }));
jest.mock('../../features/practice-arena/practiceApi', () => ({ ...jest.requireActual('../../features/practice-arena/practiceApi'), getSchoolPasses: jest.fn(), getSchoolPassSubjects: jest.fn(), getMockPapers: jest.fn(), openMockPaper: jest.fn(), submitMockPaper: jest.fn() }));
jest.mock('../../features/meetings/meetingsApi', () => ({ ...jest.requireActual('../../features/meetings/meetingsApi'), getMeetingsContext: jest.fn(), getMeetingsReport: jest.fn() }));
jest.mock('../../shared/hooks/useSchoolModules', () => ({ __esModule: true, ...jest.requireActual('../../shared/hooks/useSchoolModules'), fetchSchoolModules: jest.fn() }));
jest.mock('../../features/hostel/hostelApi', () => ({ __esModule: true, ...jest.requireActual('../../features/hostel/hostelApi'), getHostel: jest.fn(), getRoll: jest.fn() }));
jest.mock('../../features/procurement/procurementApi', () => ({ __esModule: true, ...jest.requireActual('../../features/procurement/procurementApi'), getPurchasing: jest.fn(), listRequests: jest.fn(), listOrders: jest.fn(), getOrder: jest.fn(), listAssets: jest.fn() }));
jest.mock('../../features/helpdesk/helpdeskApi', () => ({ ...jest.requireActual('../../features/helpdesk/helpdeskApi'), getHelpdeskContext: jest.fn(), listTickets: jest.fn(), getTicket: jest.fn(), getTicketReport: jest.fn() }));
jest.mock('../../features/documents/documentsApi', () => ({ ...jest.requireActual('../../features/documents/documentsApi'), listDocuments: jest.fn(), findPeople: jest.fn() }));
jest.mock('../../features/canteen/canteenApi', () => ({ ...jest.requireActual('../../features/canteen/canteenApi'), getCanteen: jest.fn(), listBatches: jest.fn(), getReport: jest.fn(), getAccounts: jest.fn(), findBuyers: jest.fn() }));
jest.mock('../../features/events/eventsApi', () => ({ ...jest.requireActual('../../features/events/eventsApi'), listEvents: jest.fn(), getEvent: jest.fn(), getEventsReport: jest.fn() }));
jest.mock('jspdf', () => ({ jsPDF: jest.fn() }));
jest.mock('html2canvas', () => jest.fn());
jest.mock('../../features/library/libraryService', () => ({ ...jest.requireActual('../../features/library/libraryService'), listBooks: jest.fn(), myLoans: jest.fn(), listLoans: jest.fn(), libraryReport: jest.fn(), findBorrowers: jest.fn() }));
jest.mock('../hooks/useTenantPwaManifest', () => ({ getTenantPwaInfo: () => null }));
jest.mock('../../features/submissions/StaffSubmissionPanel', () => () => null);
jest.mock('../../features/tenants/components/SchoolAccessPanel', () => () => <div>School access</div>);
jest.mock('../components/AppDialog', () => ({ askConfirm: jest.fn(() => Promise.resolve(true)), askText: jest.fn(() => Promise.resolve('')) }));
jest.mock('../../features/tenants/services/tenantApi', () => new Proxy({}, { get: (target, key) => { if (!target[key]) target[key] = jest.fn(() => Promise.resolve({})); return target[key]; } }));
jest.mock('../../features/school/services/schoolApi', () => ({ ...jest.requireActual('../../features/school/services/schoolApi'), getChildNameChange: jest.fn(), changeChildName: jest.fn(), getParentInvite: jest.fn(), getStudentEmailDomain: jest.fn(), getTermFinanceReport: jest.fn(), runFinanceAI: jest.fn(), getClasses: jest.fn(), getPeople: jest.fn(), getLinkOverview: jest.fn(), getFamilies: jest.fn(), getPayroll: jest.fn(), getPayrollHistory: jest.fn(), getPayrollSettings: jest.fn(), getBranding: jest.fn(), getWebsiteSections: jest.fn(), getPayrollNote: jest.fn(), getMyPayslip: jest.fn(), getMyBankDetails: jest.fn(), listLinkCompetitions: jest.fn(), getLinkCompetitionEntries: jest.fn(), getSchoolSetup: jest.fn(), getTermsCalendar: jest.fn(), getGrowthCentre: jest.fn(), getGrowthConversation: jest.fn(), getResultOverview: jest.fn(), getResultPublishLog: jest.fn(), getImportTerm: jest.fn(), checkPeopleEmails: jest.fn(() => Promise.resolve({ found: [] })) }));
jest.mock('../../features/schoolpay/schoolPayApi', () => ({ __esModule: true, ...jest.requireActual('../../features/schoolpay/schoolPayApi'), getPayOptions: jest.fn(), getPayAdmin: jest.fn(), getMyWallets: jest.fn(), getSchoolWallets: jest.fn(), getAdmissionDesk: jest.fn(), getAdmissionForm: jest.fn(), getMyApplication: jest.fn(), getAmiSchoolPay: jest.fn(), openEntranceExam: jest.fn(), getOfferQuote: jest.fn() }));
jest.mock('../../features/finance/simple/simpleFeesApi', () => ({ ...jest.requireActual('../../features/finance/simple/simpleFeesApi'), getFeesOverview: jest.fn(), getFeeReports: jest.fn(), getNewStudentFees: jest.fn(), getExcursions: jest.fn(), getFeeGroups: jest.fn(), listFeeRedos: jest.fn() }));

const month = new Date().toISOString().slice(0, 7);
const school = (id, name, extra = {}) => ({
  tenantId: id, schoolName: name, ownerName: 'Owner', contactEmail: `o@${id}.test`, ownerPhone: '', status: 'active', logoUrl: '',
  currentTermFee: { status: 'not_invoiced', term: 'First Term', session: '2026/2027' }, billed: 0, paid: 0, outstanding: 0, overdue: 0, daysOverdue: 0,
  thisTerm: { basis: 'estimate', amount: 7000, owed: 7000, students: 14, rate: 500, note: 'Estimate: 14 students × ₦500 · no invoice raised' }, totalOwed: 7000,
  lastPayment: null, lastReminder: null, ...extra,
});
const FINANCE = {
  success: true, canManage: true, generatedAt: new Date().toISOString(), categories: { expense: ['Hosting & infrastructure'], income: ['Other income'] },
  kpis: { collectedAllTime: 107500, collectedThisMonth: 0, collectedThisYear: 107500, collectedThisTerm: 107500, outstanding: 20000, overdue: 20000, owedDraft: 0, owedNotInvoiced: 7000, owedTotal: 27000, schoolsOwing: 1, schoolsPaid: 1, schoolsUnpaidThisTerm: 2, otherIncome: 0, expenses: 12000, partnerPayouts: 0, netAllTime: 95500, paymentsCount: 1 },
  monthly: Array.from({ length: 12 }, (_, index) => ({ month: index === 11 ? month : `2025-${String(index + 1).padStart(2, '0')}`, collected: index === 11 ? 107500 : 0, otherIncome: 0, expenses: 0, net: 0 })),
  schools: [
    school('b', 'Bright Future Academy', { currentTermFee: { status: 'overdue', term: 'First Term', session: '2026/2027' }, outstanding: 20000, overdue: 20000, daysOverdue: 20, totalOwed: 20000, thisTerm: { basis: 'invoiced', amount: 20000, owed: 20000, note: 'Invoice sent · overdue' } }),
    school('c', "Cotter's Academy"),
    school('a', 'Genesis International School', { currentTermFee: { status: 'paid', term: 'First Term', session: '2026/2027' }, paid: 107500, totalOwed: 0, thisTerm: { basis: 'paid', amount: 107500, owed: 0, note: 'Paid' }, lastPayment: { at: new Date().toISOString(), amount: 107500, method: 'Flutterwave', recordedBy: 'Flutterwave' } }),
  ],
  payments: [], payouts: [], ledger: [], reminders: [], recurring: [],
};
const PNL = {
  success: true, canManage: true, year: '2026', ledgerCategories: { expense: ['Hosting & infrastructure'], income: ['Other income'] },
  months: [{ month, future: false, termFees: 57500, onboarding: 50000, otherIncome: 0, revenue: 107500, byCategory: { Hosting: 20000 }, runningCosts: 20000, expenses: 32000, net: 75500, margin: 70.2 }],
  totals: { termFees: 57500, onboarding: 50000, otherIncome: 0, revenue: 107500, expenses: 32000, net: 75500, runningCosts: 20000, margin: 70.2 },
  categories: [{ category: 'Hosting & infrastructure', amount: 20000, share: 62.5 }],
  analysis: { monthsCounted: 1, profitableMonths: 1, lossMonths: 0, averageMonthlyRevenue: 107500, averageMonthlyExpense: 32000, averageMonthlyNet: 75500, expenseRatio: 29.8, bestMonth: { month, net: 75500 }, worstMonth: { month, net: 75500 }, currentRunningCost: 20000, averageRatePerStudent: 500, breakEvenStudentsPerTerm: 160 },
  previousYear: { revenue: 0 }, recurring: [{ id: 'r1', category: 'Hosting & infrastructure', description: 'Cloudflare', amount: 20000, startMonth: month, endMonth: null, active: true }],
};
const SHARES = {
  success: true, canManage: true, frequencies: ['quarterly', 'yearly'],
  register: { holders: [{ email: 'a@x.test', name: 'Ade', shares: 600, capital: 600000, pct: 60 }, { email: 'b@x.test', name: 'Bola', shares: 400, capital: 400000, pct: 40 }], totalShares: 1000, totalCapital: 1000000, problems: [] },
  events: [{ id: 'e1', kind: 'issue', email: 'a@x.test', name: 'Ade', shares: 600, capital: 600000, occurredOn: '2025-01-01', note: 'Founding', recordedBy: 'Ami' }],
  policy: { retentionPct: 30, frequency: 'quarterly' },
  dividends: [{ id: 'd1', fromMonth: '2025-01', toMonth: '2025-03', netProfit: 100000, retentionPct: 30, retained: 30000, distributable: 70000, totalShares: 1000, declaredOn: '2025-04-02', declaredBy: 'Ami', lines: [{ id: 'l1', email: 'a@x.test', name: 'Ade', shares: 600, pct: 60, amount: 42000, paid: 0, paidReference: '' }, { id: 'l2', email: 'b@x.test', name: 'Bola', shares: 400, pct: 40, amount: 28000, paid: 28000, paidReference: 'GTB 1', paidAt: '2025-04-03' }] }],
  dues: [{ email: 'a@x.test', name: 'Ade', declared: 42000, paid: 0, due: 42000, projected: 31710 }, { email: 'b@x.test', name: 'Bola', declared: 28000, paid: 28000, due: 0, projected: 21140 }],
  mine: { email: 'a@x.test', name: 'Ade', declared: 42000, paid: 0, due: 42000, projected: 31710 },
  projection: { fromMonth: '2025-04', toMonth: '2026-09', netProfit: 75500, retained: 22650, distributable: 52850, lines: [{ email: 'a@x.test', name: 'Ade', pct: 60, amount: 31710 }] },
};
const TENANTS = { summary: { totalTenants: 3, activeTenants: 3 }, payments: [], discountCodes: [], tenantAwards: [], tenants: [{ id: 'a', schoolName: 'Genesis International School', ownerName: 'Mr Owner', ownerEmail: 'g@x.test', websiteDomain: 'genesis.ndovera.com', planKey: 'growth', studentFeePerTerm: 500, status: 'active', paymentStatus: 'paid', approvalStatus: 'approved', studentCount: 78, currentTermFee: { status: 'paid', term: 'First Term', session: '2026/2027' }, createdAt: '2026-08-01' }] };
const ANALYTICS = { totals: { schools: 4, activeSchools: 4, staffActive: 114, staffInactive: 31, studentsActive: 93, studentsInactive: 16 }, schools: [{ tenantId: 'a', schoolName: 'Genesis International School', ownerEmail: 'g@x.test', status: 'active', staffActive: 102, staffInactive: 31, studentsActive: 78, studentsInactive: 16 }, { tenantId: 'm', schoolName: 'Mighty School', ownerEmail: 'm@x.test', status: 'active', staffActive: 5, staffInactive: 0, studentsActive: 0, studentsInactive: 0 }] };
const AUDIT = { logs: [{ id: '1', timestamp: new Date().toISOString(), action: 'Term fee marked paid', actor: 'Ami Admin (ami)', target: 'Genesis International School', detail: 'session: 2026/2027' }] };
const REPORT = {
  generatedAt: new Date().toISOString(),
  schools: { total: 4, active: 4, suspended: 0, pendingApproval: 0, onboardingUnpaid: 1, list: [{ tenantId: 'a', schoolName: 'Genesis International School', status: 'active', students: 78, paid: 107500, owed: 0, thisTerm: 'Paid' }] },
  people: { studentsActive: 93, studentsInactive: 16, staffActive: 114, staffInactive: 31, parents: 40 },
  finance: { collectedAllTime: 107500, collectedThisYear: 107500, paymentsCount: 1, owedTotal: 27000, owedInvoiced: 20000, owedDraft: 0, owedNotInvoiced: 7000, overdue: 20000, revenueThisYear: 107500, expensesThisYear: 32000, netThisYear: 75500, marginThisYear: 70.2 },
  activity: { total: 12, top: [{ action: 'Term fee marked paid', count: 3 }], security: [{ action: 'Password reset requested', count: 1 }] },
};

// A school's Finance tabs (Owner, HoS, Accountant).
const TERM = { id: 't1', name: 'First Term', sessionName: '2026/2027', startDate: '2026-09-07', endDate: '2026-12-18' };
const TERM_REPORT = {
  term: TERM, window: { from: '2026-09-07', to: '2026-10-27', ongoing: true, datedStart: true },
  fees: { source: 'fees', students: 2, termFees: 320000, broughtForward: 35000, otherCharges: 5000, discounts: 20000, expected: 340000, collected: 100000, outstanding: 240000, overpaid: 0, collectionRate: 29.4, paidInFull: 0, partPaid: 1, unpaid: 1, leftOwing: 0,
    byClass: [{ className: 'JSS 1', students: 2, expected: 340000, collected: 100000, outstanding: 240000, owing: 2 }], debtors: [{ studentId: 'ada', name: 'Ada Obi', className: 'JSS 1', expected: 180000, paid: 0, balance: 180000, status: 'Unpaid' }] },
  spending: { total: 30000, count: 1, byCategory: [{ category: 'Utilities', amount: 30000, share: 100 }], byMonth: [{ month: '2026-10', amount: 30000 }], largest: [] },
  payroll: { gross: 250000, net: 230000, months: ['2026-09', '2026-10'], entries: 4 }, net: 70000,
  previous: { term: { id: 't0', name: 'Third Term', sessionName: '2025/2026' }, fees: { source: 'template', expected: 0, collected: 0, outstanding: 0, collectionRate: 0 }, spending: { total: 90000, count: 3 }, net: -90000 },
  terms: [{ id: 't1', name: 'First Term', sessionName: '2026/2027', current: true }, { id: 't0', name: 'Third Term', sessionName: '2025/2026', current: false }],
};
const REPORT_DOC = {
  title: 'Finance report: First Term, 2026/2027', schoolName: 'Genesis International School', period: '7 September 2026 to 27 October 2026', generatedBy: 'computed', term: TERM, terms: TERM_REPORT.terms,
  sections: [
    { heading: 'Summary', paragraphs: ['The school expects ₦340,000 in fees this term and has collected ₦100,000.'] },
    { heading: '1. School fees for the term', paragraphs: ['Students were billed ₦320,000.'], table: { columns: ['Item', 'Amount'], rows: [['Expected this term', '₦340,000']] } },
    { heading: 'How the figures are worked out', paragraphs: [], bullets: ['Surplus or shortfall = fees collected − spending.'] },
  ],
};
const FEE_OVERVIEW = { configured: true, locked: true, canEditFees: true, term: TERM, nextTerm: { id: 't2', name: 'Second Term', sessionName: '2026/2027', startDate: '2027-01-05', configured: false, published: false, hasDraft: false } };
const FEE_REPORTS = {
  term: TERM, feeTable: { columns: ['Tuition', 'Books'], rows: [{ classId: 'jss1', className: 'JSS 1', amounts: { Tuition: 130000, Books: 20000 } }], feeMode: 'class' },
  students: [{ studentId: 'ada', studentName: 'Ada Obi', className: 'JSS 1', termFee: 150000, outstanding: 35000, totalPayable: 185000, paid: 0, balance: 185000, status: 'unpaid' }],
};

beforeEach(() => {
  getTermFinanceReport.mockResolvedValue({ report: TERM_REPORT });
  getClasses.mockResolvedValue({ classes: [{ id: 'jss2a', name: 'JSS 2', arm: 'A', classTeacherId: 't1', teacherIds: ['t1'], caregiverIds: [] }] });
  getPeople.mockResolvedValue({ people: [{ id: 't1', name: 'Mrs Ade' }] });
  runFinanceAI.mockResolvedValue({ analysis: REPORT_DOC });
  getFeesOverview.mockResolvedValue(FEE_OVERVIEW);
  getFeeReports.mockResolvedValue(FEE_REPORTS);
  getPlatformFinance.mockResolvedValue(FINANCE);
  getProfitAndLoss.mockResolvedValue(PNL);
  getPlatformShares.mockResolvedValue(SHARES);
  listShareholders.mockResolvedValue({ shareholders: [] });
  getAmiTenants.mockResolvedValue(TENANTS);
  getPlatformAnalytics.mockResolvedValue(ANALYTICS);
  getSchoolAccessGrants.mockResolvedValue({ grants: [] });
  getAmiAuditLogs.mockResolvedValue(AUDIT);
  getAmiReportSummary.mockResolvedValue(REPORT);
  getAmiTermBills.mockResolvedValue({ bills: [] });
});

function expectReadable(container, label) {
  for (const mode of ['light', 'dark']) {
    const problems = findContrastProblems(container, mode);
    if (problems.length) throw new Error(`${label} (${mode} mode) has text that clashes with its background:\n${describeProblems(problems)}`);
  }
}

test('the checker catches clashing colours and passes readable ones', () => {
  const { container } = render(
    <div>
      <div className="bg-white"><p className="text-white" data-case="white-on-white">Hidden</p></div>
      <div className="bg-[#0b1f3a]"><p className="text-[#191970]" data-case="navy-on-navy">Hidden</p></div>
      <div className="glass-surface"><p className="text-white/55" data-case="pale-on-glass">Hidden</p></div>
      <div className="bg-white dark:bg-slate-900"><p className="text-slate-900 dark:text-white">Readable both ways</p></div>
    </div>,
  );
  const light = findContrastProblems(container, 'light').map(problem => problem.element.dataset.case);
  expect(light).toEqual(['white-on-white', 'navy-on-navy', 'pale-on-glass']);
  // bg-white has no dark: variant, so the first card stays white in dark mode and still clashes.
  expect(findContrastProblems(container, 'dark').map(problem => problem.element.dataset.case)).toEqual(['white-on-white', 'navy-on-navy']);
  expect(contrastRatio([255, 255, 255], [0, 0, 0])).toBeCloseTo(21);
});

test('theme.css light-only rules are scoped to :root, so they never fire in dark mode', () => {
  const css = readFileSync(path.join(__dirname, '../styles/theme.css'), 'utf8');
  // `.dark` sits on <html>; a bare `:not(.dark)` also matches <body>, painting light-mode colours in dark mode.
  const bare = css.split('\n').filter(line => /(^|[\s,>+~])(?<!:root):not\(\.dark\)/.test(line));
  expect(bare).toEqual([]);
});

test('the Ami school drawer pairs its labels and status words for both modes', () => {
  // The drawer (.ami-legacy) is drawn by index.css, which jsdom never loads: pale emerald and
  // indigo words on white in light mode, slate-500 labels on navy in dark mode, until paired.
  const css = readFileSync(path.join(__dirname, '../../index.css'), 'utf8');
  for (const rule of [':root:not(.dark) .ami-legacy .micro-label.neon-subtle', '.dark .ami-legacy .micro-label.neon-subtle', ':root:not(.dark) .ami-legacy .accent-emerald', ':root:not(.dark) .ami-legacy .accent-indigo']) {
    expect(css).toContain(rule);
  }
  expect(css).not.toMatch(/^\.ami-legacy \.micro-label\.neon-subtle/m);
});

test.each([['ami', '/roles/ami'], ['shareholder', '/roles/shareholder']])('the %s sidebar is readable, with and without search results', (role, pathname) => {
  mockPath = pathname;
  const { container } = render(<Sidebar mobileOpen />);
  expectReadable(container, `${role} sidebar`);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search the app' }), { target: { value: 'finance' } });
  expectReadable(container, `${role} sidebar search`);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search the app' }), { target: { value: 'zzzz' } });
  expectReadable(container, `${role} sidebar search with no results`);
});

test.each([
  ['Dashboard', () => <AmiOverview />, 'Ndovera has collected'],
  ['Finance', () => <AmiFinancePage />, 'Schools owe Ndovera'],
  ['Profit & Loss', () => <AmiProfitLossPage />, 'What the figures say'],
  ['Shareholders', () => <AmiShareholdersPage />, 'Share capital paid'],
  ['Shareholder view', () => <AmiShareholdersPage readOnly />, 'Your position'],
  ['Schools at a glance', () => <AmiPlatformAnalytics />, 'Mighty School'],
  ['Schools', () => <AmiTenantGovernance sectionKey="tenants" />, 'Genesis International School'],
  ['Audit Trail', () => <AmiAuditsPage />, 'Term fee marked paid'],
  ['Reports', () => <AmiReportsPage />, 'Schools: what each has paid and owes'],
])('the %s page is readable in light and dark mode', async (label, renderPage, ready) => {
  mockPath = '/roles/ami';
  const { container } = render(renderPage());
  await waitFor(() => expect(screen.getAllByText(ready).length).toBeGreaterThan(0));
  expectReadable(container, label);
});

test('invoice payments are readable: the bank account, payments waiting to be confirmed, and the payments of an invoice', async () => {
  mockPath = '/roles/ami';
  tenantApiMock.getPlatformBankAccount.mockResolvedValue({ account: { bankName: 'Zenith Bank', accountName: 'Ndovera Ltd', accountNumber: '1234567890', note: '' } });
  tenantApiMock.getInvoicePaymentClaims.mockResolvedValue({ claims: [{ id: 'c1', tenantId: 't1', amountCents: 3150000, method: 'bank_transfer', paidOn: '2026-12-02', payerName: 'Genesis Int. School', reference: 'TRF-2' }] });
  tenantApiMock.getInvoicePayments.mockResolvedValue({ bill: { id: 'b1', amountCents: 5150000, paidCents: 2000000, status: 'unpaid', lockUntil: '2027-01-07T23:59:59.000Z' }, payments: [
    { id: 'p1', amountCents: 2000000, method: 'bank_transfer', paidOn: '2026-11-20', status: 'confirmed', recordedBy: 'Ami', decidedBy: 'Ami', reference: 'TRF-1' },
    { id: 'p2', amountCents: 500000, method: 'cash', paidOn: '2026-11-25', status: 'rejected', rejectReason: 'Not received', recordedBy: 'School' },
  ] });
  tenantApiMock.getAutoInvoices.mockResolvedValue({ settings: { enabled: true, extraAfterPaid: 10 }, recent: [{ tenantId: 't1', checkedOn: '2026-12-04', result: { action: 'raised', added: 2, to: 'school@a.test' } }, { tenantId: 't2', checkedOn: '2026-12-04', result: { action: 'skipped', reason: 'no current session and term' } }] });
  const { container } = render(<div><AutoInvoiceCard schoolName={() => 'Genesis International School'} /><BankAccountCard /><PaymentClaims schoolName={() => 'Genesis International School'} /><BillPayments bill={{ id: 'b1', amountCents: 5150000, paidCents: 2000000, status: 'unpaid' }} /></div>);
  await waitFor(() => expect(screen.getAllByText(/Genesis International School/).length).toBeGreaterThan(1));
  await waitFor(() => expect(screen.getByText(/Not received/)).toBeInTheDocument());
  await waitFor(() => expect(screen.getByText(/Automatic invoices: on/)).toBeInTheDocument());
  // Part payments: the lock date is shown and Ami chooses what a part payment does to it.
  expect(screen.getByText('7 January 2027')).toBeInTheDocument();
  fireEvent.click(screen.getAllByLabelText('moves to a date I choose')[0]);
  expect(screen.getByLabelText('New lock date')).toBeInTheDocument();
  expectReadable(container, 'Invoice payments');
});

test('the people upload is readable when it asks for the session and term the fees go into', async () => {
  mockPath = '/roles/owner/people';
  const schoolApi = require('../../features/school/services/schoolApi');
  schoolApi.getImportTerm.mockResolvedValue({ success: true, term: null, activeSession: null, waiting: [] });
  const { container } = render(<BulkImportModal onClose={() => {}} onDone={() => {}} />);
  const file = new File(['name,className,fee,amountPaid\nAda Obi,JSS 1A,"?62,600","?10,000"'], 'students.csv', { type: 'text/csv' });
  fireEvent.change(screen.getByLabelText('Upload CSV'), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByText(/The school has no session yet/)).toBeInTheDocument());
  expect(screen.getByText('Term starts')).toBeInTheDocument();
  expectReadable(container, 'People upload — term for the fees');
});

test('the school library is readable: the desk with a book out and overdue, and the view of a parent', async () => {
  libraryMock.listBooks.mockResolvedValue({ books: [{ id: 'b1', title: 'Things Fall Apart', author: 'Chinua Achebe', category: 'Literature', copies: 2, out: 2, available: 0 }, { id: 'b2', title: 'New General Mathematics', copies: 3, out: 0, available: 3 }], nextOffset: null });
  libraryMock.listLoans.mockResolvedValue({ loans: [{ id: 'l1', bookTitle: 'Things Fall Apart', borrowerName: 'Ada Obi', borrowerRole: 'student', borrowedOn: '2026-11-01', dueOn: '2026-11-15', status: 'out', overdueDays: 19, chargeCents: 0 }] });
  libraryMock.myLoans.mockResolvedValue({ loans: [{ id: 'l1', bookTitle: 'Things Fall Apart', borrowerName: 'Ada Obi', dueOn: '2026-11-15', status: 'out', overdueDays: 19, chargeCents: 0 }, { id: 'l2', bookTitle: 'Atlas', borrowerName: 'Ada Obi', dueOn: '2026-10-01', status: 'lost', overdueDays: 0, chargeCents: 500000, chargePaid: false }] });
  const desk = render(<AdminLibrary />);
  await waitFor(() => expect(screen.getAllByText(/Things Fall Apart/).length).toBeGreaterThan(0));
  expectReadable(desk.container, 'Library desk: books');
  fireEvent.click(screen.getByRole('tab', { name: 'Out & overdue' }));
  await waitFor(() => expect(screen.getByText('Overdue')).toBeInTheDocument());
  expectReadable(desk.container, 'Library desk: out and overdue');
  desk.unmount();
  const parent = render(<StudentLibrary user={{ role: 'parent' }} />);
  await waitFor(() => expect(screen.getByText(/Library charges to pay/)).toBeInTheDocument());
  expectReadable(parent.container, 'Library for a parent');
});

test('signatures are readable: the upload card and the signature lines on a result', async () => {
  const realFetch = global.fetch;
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, url: '/files/signatures/x/abc.png', name: 'Mrs Patience' }) }));
  try {
    const { container } = render(<div className="bg-white p-4"><SignatureCard userId="t-1" personName="Mrs Patience" /><SignatureLine signature={{ name: 'Mrs Head', title: 'Head of School', url: '/files/signatures/x/def.png' }} label="Principal's signature" /><SignatureLine signature={null} label="Class teacher's signature" compact /></div>);
    await waitFor(() => expect(screen.getByAltText('Signature on file')).toBeInTheDocument());
    expectReadable(container, 'Signatures');
  } finally { global.fetch = realFetch; }
});

test.each([
  ['published', { status: 'published', publicationCount: 2, publishedAt: '2026-12-10T10:00:00Z', firstPublishedAt: '2026-12-01T10:00:00Z' }],
  ['unpublished', { status: 'draft', publicationCount: 0, firstPublishedAt: '2026-12-01T10:00:00Z', unpublishedAt: '2026-12-10T11:00:00Z', unpublishedBy: 'Head of School' }],
])('the unpublish and republish controls are readable on a %s class, with students chosen and the history', async (label, state) => {
  getResultPublishLog.mockResolvedValue({ success: true, log: [
    { action: 'unpublished', scope: 'students', studentCount: 1, reason: 'Wrong maths exam', actorName: 'Head of School', at: '2026-12-10T11:00:00Z' },
    { action: 'published', scope: 'class', studentCount: 2, actorName: 'Head of School', at: '2026-12-01T10:00:00Z' },
  ] });
  const batch = { classId: 'jss1', className: 'JSS 1', sessionName: '2026/2027', termName: 'First Term', ...state };
  const { container } = render(<div className="bg-[#b5e3f4] p-4 dark:bg-slate-900"><PublishedResultControls batch={batch} students={[{ id: 's-1', name: 'Ada' }, { id: 's-2', name: 'Bola' }]} onChanged={() => {}} onMessage={() => {}} onError={() => {}} /></div>);
  await waitFor(() => expect(screen.getByText('Publish history')).toBeInTheDocument());
  fireEvent.click(screen.getByText('Choose students…'));
  expect(screen.getByText('Ada')).toBeInTheDocument();
  expectReadable(container, `Published results (${label})`);
});

test.each([
  ['Income & Expenditure', () => <IncomeExpenditure />, 'Where the expected fees come from'],
  ['Finance report', () => <FinanceReport />, 'How the figures are worked out'],
  ['Fee Template for the current term', () => <TermFeeTemplate legacy={<div>Earlier board</div>} />, 'Class fees'],
  ['ICT class teachers', () => <ClassesTab assignOnly />, 'Save This Class'],
  ['Next term card', () => <NextTermCard nextTerm={FEE_OVERVIEW.nextTerm} canEdit onSetup={() => {}} />, 'Set Second Term fees in advance'],
])('the school Finance %s is readable in light and dark mode', async (label, renderPage, ready) => {
  const { container } = render(renderPage());
  await waitFor(() => expect(screen.getAllByText(ready).length).toBeGreaterThan(0));
  expectReadable(container, label);
});

test('a student offline, with a hand-in waiting to send, can read the notice and the status', async () => {
  loadStudentAssignments.mockResolvedValue({
    classId: 'jss1', offline: true, savedAt: new Date().toISOString(),
    assignments: [{ id: 'a2', title: 'Angles', subjectName: 'Mathematics', questions: [], mySubmission: { queued: true, status: 'queued', submittedAt: new Date().toISOString(), content: { answers: {} } } }],
  });
  render(<StudentAssignments />);
  const banner = await screen.findByText(/No connection — showing the copy saved on this device/);
  expectReadable(banner, 'Offline assignments notice');
  fireEvent.click(screen.getByRole('tab', { name: 'Submitted' }));
  expectReadable(screen.getByText('Waiting to send'), 'Waiting-to-send status');
});

test('the parent-linking panel is readable, with a parent to turn off and a link to a turned-off parent', async () => {
  getStudentEmailDomain.mockResolvedValue({ domain: '', inUse: 'genesis.ndovera.com' });
  getLinkOverview.mockResolvedValue({
    success: true, maxParentsPerStudent: 2,
    counts: { students: 2, unlinkedStudents: 1, parents: 1, parentsWithoutChildren: 1 },
    parents: [{ id: 'p1', name: 'Mr Lone', email: 'lone@a.test', children: [] }, { id: 'p3', name: 'Mr Eze', email: 'eze@a.test', children: [{ id: 's3', name: 'Chidi Eze' }] }],
    students: [
      { id: 's1', name: 'Ada Obi', displayId: 'GIS/001', className: 'JSS 1', parents: [{ id: 'p2', name: 'Mrs Obi', email: 'obi@a.test', off: true }] },
      { id: 's2', name: 'Bisi Ola', displayId: 'GIS/002', className: 'JSS 2', parents: [] },
      { id: 's3', name: 'Chidi Eze', displayId: 'GIS/003', className: 'JSS 3', parents: [{ id: 'p3', name: 'Mr Eze', email: 'eze@a.test' }] },
    ],
  });
  const { container } = render(<LinkStudentsPanel />);
  await screen.findByRole('button', { name: /Turn off marked/ });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Mark Mr Lone' }));
  expect(screen.getByRole('button', { name: 'Turn off marked (1)' })).toBeEnabled();
  expectReadable(container, 'Link by parent, a parent marked to turn off');
  fireEvent.click(screen.getByRole('button', { name: 'Link by child' }));
  fireEvent.click(screen.getByRole('button', { name: '1 parent' }));
  expect(screen.queryByRole('button', { name: /Bisi Ola/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Ada Obi/ }));
  await screen.findByText('Mrs Obi (off)');
  expectReadable(container, 'Link by child, linked to a turned-off parent');
  fireEvent.click(screen.getByRole('button', { name: /Chidi Eze/ }));
  expect(screen.getByText('Parent: Mr Eze')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Link another child to Mr Eze' }));
  await screen.findByRole('heading', { name: 'Mr Eze' });
  expectReadable(container, 'Link another child to the same parent');
});

test('the family table is readable: parents typed in, a turned-off parent, and a new student row', async () => {
  getFamilies.mockResolvedValue({
    success: true, maxParentsPerStudent: 2,
    classes: [{ id: 'c1', label: 'JSS 1 A' }],
    students: [
      { id: 's1', name: 'Ada Obi', displayId: 'GIS/001', classId: 'c1', className: 'JSS 1 A', parents: [{ id: 'p1', name: 'Mrs Obi', phone: '2348031234567', email: '' }, { id: 'p2', name: 'Mr Obi', phone: '', email: 'obi@mail.test', off: true }] },
      { id: 's2', name: 'Bisi Ola', displayId: 'GIS/002', classId: 'c1', className: 'JSS 1 A', parents: [] },
    ],
  });
  const { container } = render(<FamilyTablePanel />);
  await screen.findByText('Ada Obi');
  expect(screen.getByDisplayValue('0803 123 4567')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Bisi Ola: parent 1 name' }), { target: { value: 'Mr Ola' } });
  expect(screen.getByRole('button', { name: 'Save changes (1)' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '+ New student' }));
  expectReadable(container, 'Family table');
});

test('the "fees when this term opens" choice is readable on the term card in light and dark mode', () => {
  const { container } = render(
    <div className="rounded-2xl border border-[#c9a96e]/30 bg-white/60 p-3 dark:bg-slate-900/40">
      <FeeStartChoice name="t1-fees" value="bill_all" onChange={() => {}} />
    </div>,
  );
  expect(screen.getByRole('radio', { name: /Bill every student/ }).checked).toBe(true);
  expectReadable(container, 'Fee start choice');
});

test('the Redo fees panel is readable in light and dark mode', async () => {
  listFeeRedos.mockResolvedValue({ success: true, redos: [
    { id: 'r1', status: 'running', reason: 'Wrong tuition', total: 40, done: 12, createdBy: 'Owner', createdAt: '2026-12-07T09:00:00.000Z' },
    { id: 'r2', status: 'done', reason: 'Wrong books fee', total: 30, done: 30, createdBy: 'Owner', createdAt: '2026-12-06T09:00:00.000Z' },
  ] });
  const { container } = render(<RedoFees term={{ id: 't1', name: 'First Term' }} classes={[{ id: 'jss1', name: 'JSS 1' }]} />);
  await screen.findByText(/A redo stopped part-way/);
  expectReadable(container, 'Redo fees panel');
});

test('the new-students and excursions fee cards are readable in light and dark mode', async () => {
  getNewStudentFees.mockResolvedValue({ success: true, canEdit: true, term: { id: 't1', name: 'First Term', startDate: '2026-09-07' }, columns: ['Tuition', 'Books'],
    students: [{ studentId: 'chi', name: 'Chi Eze', classId: 'jss1', className: 'JSS 1', classAmounts: { Tuition: 130000, Books: 20000 }, ownAmounts: { Tuition: 100000 } }] });
  getExcursions.mockResolvedValue({ success: true, canEdit: true, classes: [{ id: 'jss1', name: 'JSS 1' }, { id: 'jss2', name: 'JSS 2' }],
    terms: [{ key: 'current', name: 'First Term (this term)' }, { key: 'next', name: 'Second Term, 2026/2027 (next term)' }],
    excursions: [{ id: 'e1', title: 'Zoo', amount: 5000, termName: 'First Term', upcoming: false, students: 40, classIds: ['jss1'], classes: ['JSS 1'] }] });
  const { container } = render(<div><NewStudentsCard /><ExcursionsCard /></div>);
  await screen.findByText('1 student joined this term');
  await screen.findByText('Zoo');
  fireEvent.click(screen.getByRole('button', { name: '+ New excursion' }));
  expectReadable(container, 'New students and excursions cards');
});

test('the fee groups card and the finance report\'s edit view are readable in light and dark mode', async () => {
  getFeeGroups.mockResolvedValue({ success: true, canEdit: true, sections: ['nursery', 'primary', 'secondary'], fromTerm: 'Second Term, 2026/2027',
    groups: [{ id: 'g1', name: 'Staff child', rates: { primary: 30000, secondary: 40000 }, members: 1 }, { id: 'g2', name: 'Scholarship', rates: {}, members: 0 }],
    students: [{ studentId: 'ada', name: 'Ada Obi', classId: 'jss1', className: 'JSS 1', section: 'secondary', groupId: 'g1' }, { studentId: 'bisi', name: 'Bisi Ola', classId: 'jss1', className: 'JSS 1', section: 'secondary', groupId: '' }] });
  const groups = render(<FeeGroupsCard />);
  await screen.findByText('Staff children, scholarship students and other groups');
  fireEvent.click(screen.getAllByRole('button', { name: 'Add students' })[0]);
  fireEvent.change(screen.getByRole('textbox', { name: 'Find a student for Staff child' }), { target: { value: 'bisi' } });
  expectReadable(groups.container, 'Fee groups card');
  groups.unmount();

  const report = render(<FinanceReport />);
  await screen.findAllByText('How the figures are worked out');
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  await screen.findByRole('textbox', { name: 'Report title' });
  expectReadable(report.container, 'Finance report edit view');
});

const PAYROLL_SETTINGS = {
  attendanceCharges: false,
  earningColumns: [{ key: 'basicSalary', label: 'Basic Salary' }, { key: 'housingAllowance', label: 'Housing Allowance' }, { key: 'transportAllowance', label: 'Transport Allowance' }, { key: 'bonus', label: 'Bonus' }],
  deductionColumns: [{ key: 'tax', label: 'Income Tax' }, { key: 'pension', label: 'Pension' }, { key: 'otherDeduction', label: 'Other Deductions' }, { key: 'deduction_1', label: 'Staff Loan', kind: 'school' }, { key: 'deduction_2', label: 'Cooperative' }],
};

test('the payroll sheet is readable: green income headings, red deductions, empty amount boxes, what is kept and paid on', async () => {
  getPayroll.mockResolvedValue({ success: true, period: '2026-10', approved: false, submitted: false, settings: PAYROLL_SETTINGS,
    payroll: [
      { staffId: 'tola', name: 'Tola Ade', displayId: 'GIS/ST/001', role: 'teacher', basicSalary: 120000, allowancesMap: {}, deductionsMap: { deduction_1: 10000, deduction_2: 5000 }, hasEntry: true },
      { staffId: 'bayo', name: 'Bayo Eze', displayId: 'GIS/ST/002', role: 'clinic', basicSalary: 0, allowancesMap: {}, deductionsMap: {}, hasEntry: false },
    ] });
  getPayrollHistory.mockResolvedValue({ history: [] });
  getPayrollSettings.mockResolvedValue({ settings: PAYROLL_SETTINGS });
  getBranding.mockResolvedValue({ branding: { schoolName: 'Greenfield School' } });
  getWebsiteSections.mockResolvedValue({ sections: [] });
  getPayrollNote.mockResolvedValue({ note: null });
  const { container } = render(<PayrollManagementBoard />);
  await screen.findByText('Tola Ade');
  expect(screen.getByRole('spinbutton', { name: 'Bayo Eze: Basic Salary' })).toHaveValue(null);
  expect(screen.queryByText('Late Charges')).toBeNull();
  expect(screen.getByText('Cooperative: ₦5,000')).toBeInTheDocument();
  expectReadable(container, 'Payroll sheet');
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(screen.getByRole('combobox', { name: 'Staff Loan: where it goes' })).toHaveValue('school');
  expectReadable(container, 'Payroll settings');
});

test('my payslip and my salary account are readable in light and dark mode', async () => {
  getMyPayslip.mockResolvedValue({ success: true, period: '2026-09', available: [{ period: '2026-09', net: 110000 }],
    payslip: { name: 'Tola Ade', period: '2026-09', gross: 120000, deductions: 10000, net: 110000, earnings: [{ key: 'basicSalary', label: 'Basic Salary', amount: 120000 }], deductionBreakdown: [{ key: 'deduction_1', label: 'Staff Loan', amount: 10000 }], branding: { schoolName: 'Greenfield School' } } });
  getMyBankDetails.mockResolvedValue({ details: { bankName: '', accountName: '', accountNumber: '' } });
  getWebsiteSections.mockResolvedValue({ sections: [] });
  const { container } = render(<TeacherPayslip auth={{ user: { name: 'Tola Ade', role: 'teacher' } }} />);
  await screen.findByText('Staff Loan');
  expectReadable(container, 'My payslip');
  fireEvent.click(screen.getByRole('tab', { name: 'Account details' }));
  await screen.findByRole('textbox', { name: 'Account number' });
  expectReadable(container, 'The salary account form');
  fireEvent.click(screen.getByRole('tab', { name: 'Previous payslips' }));
  expectReadable(container, 'Previous payslips with none yet');
});

test('the roles editor is readable, and with every role removed it asks for one', () => {
  const { container } = render(<RolesEditor person={{ id: 'tola', name: 'Tola Ade' }} roles={['teacher', 'accountant']} onSave={jest.fn()} onCancel={() => {}} />);
  expectReadable(container, 'Roles editor');
  fireEvent.click(screen.getByRole('button', { name: 'Remove accountant role' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove teacher role' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a role to assign');
  expect(screen.getByRole('button', { name: 'Save roles' })).toBeDisabled();
  expectReadable(container, 'Roles editor with no role left');
  fireEvent.change(screen.getByRole('combobox', { name: 'Choose a role to assign' }), { target: { value: 'librarian' } });
  expect(screen.getByRole('button', { name: 'Save roles' })).toBeEnabled();
});

test('a parent can choose WhatsApp only, and the page stays readable', async () => {
  commApi.getMyChoices.mockResolvedValue({ choices: {}, schoolConfirmedConsent: true });
  commApi.getInbox.mockResolvedValue({ items: [] });
  commApi.markInboxRead.mockResolvedValue({});
  commApi.saveMyChoices.mockResolvedValue({});
  const { container } = render(<ParentNotifications />);
  const button = await screen.findByRole('button', { name: 'Use WhatsApp only — no emails or SMS' });
  expectReadable(container, 'Parent notifications');
  fireEvent.click(button);
  await screen.findByText('You get WhatsApp only (and notifications here).');
  expect(commApi.saveMyChoices).toHaveBeenCalledWith({ whatsapp: 'granted', sms: 'withdrawn', email: 'withdrawn' });
  expectReadable(container, 'Parent notifications, WhatsApp only');
});

// The premium upgrade's screens: Help Centre, the article editor and premises security.
function mockFetchJson(routes) {
  if (!global.fetch) global.fetch = () => Promise.reject(new Error('no network in tests'));
  return jest.spyOn(global, 'fetch').mockImplementation(async url => {
    const key = Object.keys(routes).find(path => String(url).includes(path));
    return { ok: true, status: 200, json: async () => (key ? routes[key] : {}), text: async () => JSON.stringify(key ? routes[key] : {}) };
  });
}

test('the Help Centre and the article editor are readable in light and dark mode', async () => {
  const spy = mockFetchJson({
    '/api/help/articles/published': { articles: [] },
    '/api/help/articles/editor': { articles: [{ id: 'r1', article_id: 'a1', revision: 1, title: 'How to pay school fees', category: 'Fees', state: 'in_review', created_by: 'own' }] },
  });
  // The help screens only call the server for a signed-in person.
  const payload = btoa(JSON.stringify({ id: 'own', role: 'owner', tenantId: 'school-a', exp: Math.floor(Date.now() / 1000) + 600 }));
  window.localStorage.setItem('token', `x.${payload}.y`);
  window.localStorage.setItem('authUser', JSON.stringify({ id: 'own', role: 'owner', tenantId: 'school-a' }));
  try {
    const help = render(<HelpCentre role="owner" />);
    await screen.findAllByRole('heading');
    expectReadable(help.container, 'Help Centre');
    help.unmount();
    const admin = render(<HelpArticleAdmin role="owner" />);
    await screen.findByText('How to pay school fees');
    expectReadable(admin.container, 'Help article editor');
  } finally {
    spy.mockRestore();
    window.localStorage.removeItem('token');
    window.localStorage.removeItem('authUser');
  }
});

test('the premises security dashboard is readable in light and dark mode', async () => {
  const spy = mockFetchJson({
    '/overview': { summary: [{ kind: 'incident', status: 'open', total: 1 }], records: [{ id: 'r1', kind: 'incident', title: 'Broken fence', location: 'Back field', notes: 'Near the hostel', severity: 'high', status: 'open', created_at: '2026-10-29T08:00:00Z', created_by: 'guard', escalated_at: '2026-10-29T09:00:00Z' }] },
    '/checkpoints': { checkpoints: [{ id: 'c1', name: 'Main gate', location: 'North entrance', active: 1 }], rounds: [{ id: 'p1', checkpoint_name: 'Main gate', officer_id: 'guard', checked_at: '2026-10-29T10:00:00Z', notes: '' }] },
  });
  try {
    const { container } = render(<PremisesSecurityDashboard role="chiefsecurityofficer" />);
    await screen.findAllByText('Broken fence');
    expectReadable(container, 'Premises security dashboard');
  } finally { spy.mockRestore(); }
});

test('the School Outreach page is readable in light and dark mode', async () => {
  mockPath = '/roles/ami/outreach';
  tenantApiForOutreach.getOutreach.mockResolvedValue({
    success: true, emailReady: false, searchReady: false, sentToday: 3,
    countries: { NG: 'Nigeria', GH: 'Ghana', ZA: 'South Africa' },
    settings: { sending: false, dailyCap: 40, noAutoSend: ['ZA'], templates: { first: { subject: 'Hello {schoolName}', body: 'Dear {schoolName} team' }, second: { subject: 'Follow-up', body: 'Body' }, later: { subject: 'News', body: 'Body' } } },
    byStatus: [{ status: 'new', n: 4 }, { status: 'active', n: 2 }, { status: 'opted_out', n: 1 }], byCountry: [{ country: 'NG', n: 6 }, { country: 'GH', n: 1 }],
    thisWeek: { found_new: 5 },
    sources: [{ id: 's1', url: 'https://kingsacademy.edu.ng/', country: 'NG', last_crawled_at: '2026-11-01T02:00:00Z', last_found: 3 }, { id: 's2', url: 'https://blocked.sch.gh/', country: 'GH', last_error: 'robots.txt does not allow this page' }],
    prospects: [
      { id: 'p1', email: 'info@kingsacademy.edu.ng', domain: 'kingsacademy.edu.ng', school_name: 'Kings Academy', country: 'NG', status: 'active', step: 1, next_due_at: '2026-11-16T08:00:00Z' },
      { id: 'p2', email: 'head@hill.sch.gh', domain: 'hill.sch.gh', school_name: null, country: 'GH', status: 'opted_out', step: 2 },
      { id: 'p3', email: 'info@new.edu.ng', domain: 'new.edu.ng', school_name: 'New School', country: 'NG', status: 'bounced', step: 0 },
    ],
  });
  const { container } = render(<AmiOutreachPage />);
  await screen.findByText('Kings Academy');
  expectReadable(container, 'School Outreach');
});

test('Ami Backups is readable: connected, copying files, a failed try, the copies in Drive', async () => {
  mockPath = '/roles/ami/backups';
  tenantApiForOutreach.getBackups.mockResolvedValue({
    success: true, googleReady: true, exportReady: true, connected: true, email: 'ami@example.com', connectedAt: '2026-12-01T10:00:00Z', keep: 8,
    requested: { database: false, files: false },
    database: { status: 'idle', last: { at: '2026-12-14T03:35:00Z', name: 'Ndovera database 2026-12-14 0335 UTC.sql', size: 18_400_000 }, lastError: 'Cloudflare export: token lacks D1 Edit', lastErrorAt: '2026-12-13T03:31:00Z' },
    files: { status: 'running', copiedThisPass: 120, bytesThisPass: 52_000_000, failedThisPass: 1, totalCopied: 900, lastError: 'logos/big.png: Drive upload failed (500)' },
    storage: { usage: 14_000_000_000, limit: 16_106_127_360 },
    copies: [{ id: 'f1', name: 'Ndovera database 2026-12-14 0335 UTC.sql', size: 18_400_000, createdAt: '2026-12-14T03:35:00Z', link: 'https://drive.google.com/file/d/f1' }],
  });
  const { container } = render(<AmiBackupsPage />);
  await screen.findByText('Open in Drive');
  expectReadable(container, 'Ami Backups');
});

test('Ami Backups is readable before Google Drive is connected', async () => {
  mockPath = '/roles/ami/backups';
  tenantApiForOutreach.getBackups.mockResolvedValue({ success: true, googleReady: false, exportReady: false, connected: false, redirectUri: 'https://ndovera.com/api/ami/backups/callback', database: {}, files: {}, requested: {} });
  const { container } = render(<AmiBackupsPage />);
  await screen.findByText('Connect Google Drive', { selector: 'button' });
  expectReadable(container, 'Ami Backups (not connected)');
});

const LINK_COMPETITION = {
  id: 'c1', title: 'Inter-house Spelling Bee', hostName: 'Greenfield School', summary: 'Open to JSS students.', details: 'Three rounds.', rules: 'No phones.', prizes: 'A laptop', venue: 'School hall',
  startsAt: '2026-11-20T09:00:00Z', endsAt: '2026-11-20T14:00:00Z', entriesCloseAt: '2026-11-18T17:00:00Z', fliers: ['https://ndovera.com/files/competitions/a.jpg'],
  fields: [{ key: 'fullName', label: 'Full name', type: 'text', required: true }, { key: 'phone', label: 'Phone number', type: 'text', required: true }, { key: 'q1', label: 'Which house?', type: 'choice', required: true, options: ['Red', 'Blue'] }],
  status: 'active', linkToken: 'abcdefghijklmnopqrstuvwx', entries: 1, maxEntries: null,
};

test('the competitions-by-link page is readable: a shared competition, the editor and the entries', async () => {
  listLinkCompetitions.mockResolvedValue({ success: true, hostName: 'Greenfield School', competitions: [LINK_COMPETITION, { ...LINK_COMPETITION, id: 'c2', title: 'Art contest', status: 'draft', linkToken: null, entries: 0 }] });
  getLinkCompetitionEntries.mockResolvedValue({ success: true, competition: LINK_COMPETITION, entries: [{ id: 'e1', fullName: 'Ada Obi', answers: { fullName: 'Ada Obi', phone: '0803', q1: 'Red' }, createdAt: '2026-11-01T10:00:00Z' }] });
  const { container } = render(<CompetitionLinksPage />);
  await screen.findByText('Inter-house Spelling Bee');
  expectReadable(container, 'Competitions by link');
  fireEvent.click(screen.getByRole('button', { name: 'Entries (1)' }));
  await screen.findByText('Ada Obi');
  fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
  await screen.findByRole('heading', { name: 'Edit competition' });
  expectReadable(container, 'Competition editor and entries');
});

test('the page opened from a competition link is readable, with fliers and the entry form', async () => {
  if (!global.fetch) global.fetch = () => Promise.reject(new Error('no network in tests'));
  const spy = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true, competition: LINK_COMPETITION, entriesOpen: true, closedReason: '' }) });
  try {
    const { container } = render(<CompetitionByLinkPage />);
    await screen.findByRole('heading', { name: 'Inter-house Spelling Bee' });
    expect(document.head.querySelector('meta[name="robots"]').content).toBe('noindex, nofollow');
    expectReadable(container, 'Competition by link');
  } finally { spy.mockRestore(); }
});

test('the Setup Centre is readable in every status, with new-session readiness', async () => {
  mockPath = '/roles/owner/setup';
  const area = (key, title, status, critical = false, problems = []) => ({ key, title, status, critical, summary: `${title}: ${status}`, problems, fix: key });
  getSchoolSetup.mockResolvedValue({
    success: true, checkedAt: '2026-10-30T09:00:00Z', keepTeachers: true,
    progress: { done: 2, applicable: 6, percent: 33 },
    readiness: { ready: false, missing: ['School fees'], unverified: ['Timetable'] },
    areas: [
      area('session', 'Session and current term', 'complete', true), area('classes', 'Sections and classes', 'incomplete', true, ['Blue Room has no section.']),
      area('fees', 'School fees', 'not_started', true), area('subjects', 'Subjects', 'blocked', true), area('timetable', 'Timetable', 'unable_to_verify'), area('website', 'School website', 'not_applicable'),
    ],
    newSession: { session: '2026/2027', endsOn: '2027-07-20', daysLeft: 40, nextSession: null, steps: [area('nextSession', 'Next session created', 'not_started', true), area('carryOver', 'Teachers carried into the new session', 'complete')] },
  });
  const { container } = render(<SetupCentrePage />);
  await screen.findByText('New session readiness');
  expect(screen.getAllByRole('link', { name: 'Fix now' }).length).toBeGreaterThan(0);
  expectReadable(container, 'Setup Centre');
});

test('practice passes are readable: a senior class buying JAMB, its subjects and the note to the school', async () => {
  const bundle = (key, label) => ({ key, label, priceNaira: 3000, schoolPriceNaira: 2100, blurb: `${label} blurb`, ready: true });
  getSchoolPasses.mockResolvedValue({ success: true, discount: 0.3, classes: [{ id: 'ss2a', name: 'SS 2 A', section: 'senior', bundles: [bundle('subject', 'Subject Pass'), bundle('jamb', 'JAMB UTME Prep')] }] });
  getSchoolPassSubjects.mockResolvedValue({ success: true, subjects: [{ key: 'physics', name: 'Physics' }, { key: 'chemistry', name: 'Chemistry' }] });
  const { container } = render(<PracticePassesPage mode="school" />);
  fireEvent.change(await screen.findByLabelText('Class'), { target: { value: 'ss2a' } });
  fireEvent.change(screen.getByLabelText('Pass'), { target: { value: 'jamb' } });
  fireEvent.click(await screen.findByLabelText('Physics'));
  expectReadable(container, 'Practice passes');
});

describe('reviews, home strips, pass codes and country prices', () => {
  const REVIEW = { id: 'r1', rating: 5, body: 'Marking is much faster now.', status: 'pending', name: 'Mrs Bello', detail: 'Teacher, Genesis College' };
  const BATCH = { id: 'b1', label: 'Open day', bundle: 'all', bundleLabel: 'All Subjects', total: 3, used: 1, expiresAt: '2030-01-01T10:00:00Z', passEndsAt: '2030-02-01T10:00:00Z', cancelledAt: '', createdAt: '2029-01-01T10:00:00Z' };
  afterEach(() => { jest.restoreAllMocks(); document.documentElement.classList.remove('dark'); });
  const inBothModes = async (build, ready) => {
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark);
      const { container, unmount } = render(build());
      await screen.findByText(ready);
      expect(describeProblems(findContrastProblems(container))).toEqual('');
      unmount();
    }
  };
  test('the home strips', async () => {
    jest.spyOn(showcaseApi, 'getHomeShowcase').mockResolvedValue({ schools: [{ name: 'Genesis College', logoUrl: '' }], reviews: [{ rating: 5, body: 'Very useful for us.', name: 'Student', detail: 'Genesis College' }] });
    await inBothModes(() => <HomeStrips />, 'Schools on Ndovera');
  });
  test('writing a review', async () => {
    jest.spyOn(showcaseApi, 'getMyReview').mockResolvedValue({ role: 'teacher', review: { rating: 4, body: 'Good so far for my class.', status: 'approved', showName: true } });
    await inBothModes(() => <MyReviewPage />, 'Show my name (otherwise only my role and school)');
  });
  test('Ami choosing reviews and schools', async () => {
    jest.spyOn(showcaseApi, 'getReviews').mockResolvedValue({ reviews: [REVIEW] });
    jest.spyOn(showcaseApi, 'getShowcaseSchools').mockResolvedValue({ schools: [{ id: 's1', name: 'Genesis College', logoUrl: '', hidden: true }] });
    await inBothModes(() => <AmiHomeShowcase />, REVIEW.body);
  });
  test('Ami making pass codes', async () => {
    jest.spyOn(showcaseApi, 'getCodeBatches').mockResolvedValue({ batches: [BATCH], bundles: [{ key: 'all', label: 'All Subjects' }] });
    await inBothModes(() => <AmiPassCodes />, 'Codes made');
  });
  test('Ami setting country prices, with the warning', async () => {
    jest.spyOn(showcaseApi, 'getAiLimits').mockResolvedValue({ limits: { freeAiPerDay: 1, freeReportsPerDay: 2, reportCredits: 50 } });
    jest.spyOn(showcaseApi, 'getCountryPrices').mockResolvedValue({ surcharge: 0.2, defaultDollarRate: 1500, starters: ['GH', 'KE'], presets: [{ code: 'GH', name: 'Ghana', currency: 'GHS' }, { code: 'KE', name: 'Kenya', currency: 'KES' }], rates: [{ country: 'GH', currency: 'GHS', naira_per_unit: 100 }] });
    await inBothModes(() => <AmiCountryPrices />, /pays in dollars until you set a KES rate/);
  });
  test('requesting an exam, and Ami answering', async () => {
    jest.spyOn(showcaseApi, 'getMyExamRequests').mockResolvedValue({ requests: [{ id: 'x1', examName: 'KCSE', country: 'Kenya', status: 'building', note: 'Started on Mathematics.' }] });
    await inBothModes(() => <ExamRequestPage />, 'Started on Mathematics.');
    jest.spyOn(showcaseApi, 'getExamRequests').mockResolvedValue({ requests: [{ id: 'x1', examName: 'KCSE', scope: 'country', country: 'Kenya', status: 'new', note: '', userName: 'Kofi', userRole: 'teacher', schoolName: 'Accra Academy', section: 'senior', subjects: 'Maths', createdAt: '2029-01-01T00:00:00Z', curriculumNote: 'Algebra and geometry topics', hasFile: true, fileName: 'kcse.pdf', link: 'https://example.com/kcse' }] });
    jest.spyOn(showcaseApi, 'getCustomExams').mockResolvedValue({ exams: [{ key: 'x_kcse', label: 'KCSE', country: 'KE', status: 'building', priceNaira: 3000, minStock: 150, ready: 40, stillNeeds: [{ subject: 'english', ready: 3, needed: 30 }], subjects: [{ subject: 'English', topics: 12, status: 'published' }] }] });
    await inBothModes(() => <AmiExamRequests />, 'Algebra and geometry topics');
  });
  test('Ami pausing and focusing the night job', async () => {
    const choices = { examChoices: [{ key: 'waec', label: 'WAEC (WASSCE)' }], levelChoices: [{ rank: 8, label: 'JSS 2' }], onChanged: () => null };
    await inBothModes(() => <AmiBuilderControls settings={{ paused: false, focus: null }} {...choices} />, 'Start the focus');
    await inBothModes(() => <AmiBuilderControls settings={{ paused: true, focus: { label: 'WAEC (WASSCE), English' } }} focusProgress={{ items: 3, target: 120, made: 16 }} {...choices} />, /Focused on WAEC/);
  });
  test('growth partners reading updates and Toolkit messages, and Ami writing them', async () => {
    const update = { id: 'u1', title: 'Bank transfer', body: 'Schools can pay by bank transfer.', explain: 'It needs no card.', status: 'published', publishedAt: '2026-11-04T10:00:00Z', isNew: true };
    const messages = [{ title: 'Introduce Ndovera', body: 'Hello. Onboarding {setupFee}. Register here: {link}' }];
    jest.spyOn(publicSiteApi, 'getPartnerUpdates').mockResolvedValue({ updates: [update] });
    jest.spyOn(publicSiteApi, 'getPartnerToolkitMessages').mockResolvedValue({ messages });
    jest.spyOn(publicSiteApi, 'getAmiPartnerUpdates').mockResolvedValue({ updates: [update, { ...update, id: 'u2', status: 'draft' }] });
    jest.spyOn(publicSiteApi, 'getAmiPartnerToolkit').mockResolvedValue({ messages });
    await inBothModes(() => <WhatsNewPage />, 'It needs no card.');
    await inBothModes(() => <ToolkitMessages link="https://ndovera.com/r/x" setupFee={50000} perUser={500} code="X" />, /Register here: https:\/\/ndovera.com\/r\/x/);
    await inBothModes(() => <AmiPartnerUpdates />, 'Bank transfer · Published');
  });
  test('the public home page sections', async () => {
    await inBothModes(() => <RoleBenefits />, 'School owners and heads');
    await inBothModes(() => <StartSteps />, 'Register your school');
    await inBothModes(() => <PriceTeaser />, 'Simple pricing, with no surprises.');
    await inBothModes(() => <Strengths />, 'Follows the Nigerian curriculum');
    await inBothModes(() => <HomeQuestions />, 'Questions school owners ask.');
  });
  test('Ami reading new questions by subject', async () => {
    jest.spyOn(showcaseApi, 'getNewQuestionsReport').mockResolvedValue({ days: 7, total: 40, capped: true, subjects: [{ key: 'english', name: 'English', total: 40, checked: 12, waiting: 28, forExams: 8 }] });
    const { container, unmount } = render(<AmiNewQuestionsReport />);
    expectReadable(container, 'The report before it is asked for');
    fireEvent.click(screen.getByRole('button', { name: 'Show report' }));
    await screen.findByRole('rowheader', { name: 'English' });
    expectReadable(container, 'New questions by subject');
    unmount();
  });
  test('a parent correcting a child name once', async () => {
    const schoolApi = require('../../features/school/services/schoolApi');
    schoolApi.getChildNameChange.mockResolvedValue({ change: null });
    const { container, unmount } = render(<ChildNameChange student={{ id: 's1', name: 'Ada Obi' }} onChanged={() => null} />);
    expectReadable(container, 'Correct this name link');
    fireEvent.click(screen.getByRole('button', { name: 'Correct this name' }));
    await screen.findByRole('textbox', { name: 'Correct name' });
    expectReadable(container, 'The name form');
    unmount();
  });
  test('a parent saving the home location, and the driver navigating to it', async () => {
    const home = { address: '12 Airport Road', landmark: 'Blue gate', lat: 8.98, lng: 7.38 };
    jest.spyOn(transportApi, 'getMyBus').mockResolvedValue({ canSetHome: true, children: [{ studentId: 'a', name: 'Ada', today: [], home, routes: [{ id: 'r1', routeName: 'Lugbe', directions: 'both', tripNo: 1 }] }] });
    await inBothModes(() => <MyBusPage />, 'Home location for the driver');
    jest.spyOn(transportApi, 'getDriverTransport').mockResolvedValue({ trips: 1, routes: [{ id: 'r1', name: 'Lugbe', students: [] }], runs: [] });
    jest.spyOn(transportApi, 'openDriverRun').mockResolvedValue({ run: { id: 'run1', direction: 'morning', tripNo: 1 }, boarded: [], riders: [{ studentId: 'a', name: 'Ada', className: 'SS 2', home }, { studentId: 'b', name: 'Bayo', className: 'SS 2', home: null }] });
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle('dark', dark);
      const { container, unmount } = render(<DriverTransportPage />);
      fireEvent.click(await screen.findByRole('button', { name: /Start (morning|afternoon) run/ }));
      await screen.findByRole('link', { name: /Navigate/ });
      expect(describeProblems(findContrastProblems(container))).toEqual('');
      unmount();
    }
  });
  test('the features sections', async () => {
    await inBothModes(() => <><HomeFeatures /><FeaturesPageBody /></>, 'What schools get on Ndovera');
  });
  test('the school email page: letterhead, one-button receipts and wording', async () => {
    jest.spyOn(schoolEmailApi, 'getReceiptEmailStatus').mockResolvedValue({ pending: 4 });
    const template = { kind: 'receipt', subject: 'Receipt {{receiptNo}}', body: 'Dear {{parentName}}, thank you.', custom: true, placeholders: ['receiptNo', 'parentName'], defaults: { subject: 'a', body: 'b' } };
    jest.spyOn(schoolEmailApi, 'getEmailTemplates').mockResolvedValue({ templates: [template], letterhead: { schoolName: 'Genesis College', tagline: 'Light', address: '1 School Road', email: 'a@b.c', logoUrl: '' } });
    await inBothModes(() => <SchoolEmailPanel />, 'Your letterhead on every email');
  });
  test('a parent invitation, and the school making one', async () => {
    getParentInvite.mockResolvedValue({ schoolName: 'Genesis College', logoUrl: '', children: [{ name: 'Ada Obi', className: 'JSS 1', code: 'GEN-1' }] });
    await inBothModes(() => <ParentInvitePage />, 'Ada Obi');
    getStudentEmailDomain.mockResolvedValue({ domain: 'xyz.com', inUse: 'xyz.com' });
    await inBothModes(() => <><ParentInvitePanel students={[{ id: 'a', name: 'Ada Obi' }]} /><StudentEmailDomain /></>, 'Invite a parent by link');
  });
  test('the page someone else pays on, and the prompt after mastering questions', async () => {
    const realFetch = global.fetch;
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ success: true, schoolName: 'Genesis College', logoUrl: '', childName: 'Ada', label: 'All Subjects Pass', amountNaira: 1500, paid: false, expired: false }) }));
    await inBothModes(() => <PassPayPage />, 'Help Ada with practice');
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ success: true, id: 'NB1', label: 'All Subjects', payNaira: 1500, bankName: 'Moniepoint', accountName: 'Ndovera Limited', accountNumber: '8064252542', status: 'opened' }) }));
    await inBothModes(() => <BankPayPage />, '8064252542');
    global.fetch = realFetch;
    const result = { questionId: 'q', correct: true, question: { prompt: 'Two plus two' }, credit: 1 };
    await inBothModes(() => <QuizResults outcome={{ results: [result], percent: 100, xp: 0, saved: true, needNewQuestions: true }} onPlayAgain={() => {}} onBack={() => {}} onGetPass={() => {}} />, 'You have mastered these questions! 🎉');
  });
  test('using a pass code', async () => {
    await inBothModes(() => <RedeemCode subjects={[{ key: 'maths', name: 'Mathematics' }]} />, 'Use code');
  });
});

test('mock papers are readable for students: the list, a locked paper, the sitting and the answers', async () => {
  const listed = { id: 'p1', exam: 'waec', examLabel: 'WAEC', subjectName: 'Mathematics', setLabel: 'Mock 1', objectiveCount: 1, objectiveMinutes: 60, theoryCount: 1, theoryMinutes: 120, locked: false, lockedReason: '' };
  getMockPapers.mockResolvedValue({ papers: [listed, { ...listed, id: 'p2', subjectName: 'Biology', locked: true, lockedReason: 'WAEC practice needs its pass.' }] });
  openMockPaper.mockResolvedValue({ paper: { id: 'p1', examLabel: 'WAEC', subjectName: 'Mathematics', setLabel: 'Mock 1', part: 'both', minutes: 180, instructions: 'Answer all.',
    objectives: [{ id: 'q1', position: 1, prompt: 'What is 2 + 2?', options: ['3', '4'] }], theory: [{ id: 't1', position: 1, prompt: 'Solve x + 2 = 5.', marks: 10 }] } });
  submitMockPaper.mockResolvedValue({ result: { score: 0, total: 2,
    objectives: [{ id: 'q1', position: 1, prompt: 'What is 2 + 2?', options: ['3', '4'], picked: 0, answerIndex: 1, correct: false, explanation: 'Add them.' }, { id: 'q2', position: 2, prompt: 'What is 3 + 3?', options: ['5', '6'], picked: 1, answerIndex: 1, correct: true, explanation: '' }],
    theory: [{ id: 't1', position: 1, prompt: 'Solve x + 2 = 5.', marks: 10, modelAnswer: 'x = 3', markingPoints: ['Subtract 2'] }] } });
  const { container } = render(<MockPapersPanel />);
  fireEvent.click(await screen.findByRole('button', { name: 'Both' }));
  expectReadable(container, 'Mock papers list');
  await screen.findByRole('timer');
  expectReadable(container, 'Mock paper sitting');
  fireEvent.click(screen.getByRole('button', { name: 'Hand in' }));
  await screen.findByText('0 / 2');
  expectReadable(container, 'Mock paper answers');
});

test('mock papers are readable for Ami: the prompt, problems, warnings and a paper being read through', async () => {
  const paper = { id: 'p1', examLabel: 'WAEC', subjectName: 'Mathematics', setLabel: 'Mock 1', objectiveCount: 1, objectiveMinutes: 60, theoryCount: 1, theoryMinutes: 120, status: 'draft',
    objectives: [{ id: 'q1', position: 1, prompt: 'What is 2 + 2?', options: ['3', '4'], answerIndex: 1, explanation: 'Add them.', diagram: 'Two blocks and two blocks.', imageUrl: '' }],
    theory: [{ id: 't1', position: 1, prompt: 'Solve x + 2 = 5.', marks: 10, modelAnswer: 'x = 3', markingPoints: ['Subtract 2'], diagram: 'A number line.', imageUrl: '/files/mock-papers/p1/d.png' }] };
  const realFetch = global.fetch;
  global.fetch = jest.fn(async (url, options = {}) => {
    const path = String(url);
    let body = { success: true, papers: [paper] };
    if (path.endsWith('/check')) body = { success: true, problems: ['Objective 1: the question is missing.'], warnings: ['Objective 2 mentions a diagram.'], summary: { subjectName: 'Mathematics', setLabel: 'Mock 1', objectives: 1, theory: 1 } };
    if (path.endsWith('/p1')) body = { success: true, paper };
    return { ok: true, status: 200, json: async () => ({ ...body, method: options.method }) };
  });
  try {
    const { container } = render(<AmiMockPapers />);
    fireEvent.click(await screen.findByRole('button', { name: 'Read' }));
    await screen.findByText('1. What is 2 + 2?');
    fireEvent.change(screen.getByLabelText(/ChatGPT's reply/), { target: { value: '{}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check paper' }));
    await screen.findByText('Objective 1: the question is missing.');
    expectReadable(container, 'Ami mock papers');
    const bundle = new File(['x'], 'bundle.json');
    bundle.text = async () => 'not json';
    fireEvent.change(screen.getByLabelText('Bundle file'), { target: { files: [bundle] } });
    await screen.findByText(/^Stopped:/);
    expectReadable(container, 'Ami bundle import error');
  } finally { global.fetch = realFetch; }
});

test('the Terms Calendar is readable: a version waiting for approval, problems, the session at a glance and history', async () => {
  const types = { break: { label: 'Mid-term break', closesSchool: true }, exam: { label: 'Examinations', closesSchool: false }, open_day: { label: 'Open day / PTA', closesSchool: false } };
  getTermsCalendar.mockResolvedValue({
    success: true, me: { id: 'own', role: 'owner' }, sessions: [{ id: 's26', name: '2026/2027', status: 'active' }],
    calendar: {
      session: { id: 's26', name: '2026/2027', startDate: '2026-09-07', endDate: '2027-07-23', status: 'active' }, terms: [], types,
      reference: [{ kind: 'term_start', title: 'First Term begins', startDate: '2026-09-07', endDate: '2026-09-07', source: 'Sessions & Terms' }, { kind: 'public_holiday', title: 'Independence Day', startDate: '2026-10-01', endDate: '2026-10-01', source: 'Public holiday' }],
      published: { version: 1, status: 'published', decidedBy: 'OWN', decidedAt: '2026-09-01T10:00:00Z', entries: [] },
      working: { version: 2, status: 'submitted', draftedBy: 'HOS', draftedById: 'hos', submittedAt: '2026-10-29T10:00:00Z', entries: [
        { id: 'e1', type: 'break', title: 'Mid-term break', startDate: '2026-10-26', endDate: '2026-10-30', audience: 'everyone', reminderDays: null, note: '' },
        { id: 'e2', type: 'exam', title: 'First Term examinations', startDate: '2026-11-30', endDate: '2026-12-04', audience: 'everyone', reminderDays: 7, note: '' },
      ], conflicts: [{ severity: 'warning', entryId: 'e2', message: '"First Term examinations" overlaps another exam.' }, { severity: 'error', entryId: null, message: 'Something must be fixed.' }] },
      history: [{ version: 2, status: 'submitted', draftedBy: 'HOS', entries: 2 }, { version: 1, status: 'published', draftedBy: 'HOS', decidedBy: 'OWN', decidedAt: '2026-09-01T10:00:00Z', entries: 3 }],
    },
  });
  const { container } = render(<TermsCalendarPage />);
  await screen.findByRole('button', { name: 'Approve and publish' });
  expectReadable(container, 'Terms Calendar');
});

test('the Growth Centre is readable: conversations, a chat with staff, approved answers, gaps and figures', async () => {
  getGrowthCentre.mockResolvedValue({
    success: true, scope: 'school',
    stats: { conversations: 4, contacts: 3, marketingConsents: 1, answeredFromKnowledge: 2, handovers: 1, withStaff: 1, openGaps: 1, approvedAnswers: 2, byConsultant: [{ consultant: 'Vera', conversations: 4 }] },
    conversations: [{ id: 'c1', consultant: 'Vera', status: 'handover', first_question: 'Do you run a bus?', visitor_name: 'Mrs Obi', last_message_at: '2026-10-30T09:00:00Z' }, { id: 'c2', consultant: 'Rex', status: 'human', first_question: 'Fees?', visitor_name: 'Mr Ade', last_message_at: '2026-10-30T08:00:00Z' }],
    gaps: [{ id: 'g1', question: 'Do you run a bus?', asked: 2 }],
    knowledge: [{ id: 'k2', article_key: 'a1', version: 2, question: 'What are the fees?', answer: '₦150,000 a term.', keywords: 'fees', status: 'draft', created_by_name: 'HOS' }, { id: 'k1', article_key: 'a1', version: 1, question: 'What are the fees?', answer: '₦140,000 a term.', keywords: 'fees', status: 'approved', approved_by_name: 'OWN', approved_at: '2026-10-01T00:00:00Z' }],
  });
  getGrowthConversation.mockResolvedValue({ success: true, conversation: { id: 'c1', consultant: 'Vera', status: 'handover', visitor_name: 'Mrs Obi', email: 'obi@mail.ng', phone: '08031234567', privacy_consent_at: '2026-10-30T09:00:00Z', marketing_consent: 0 }, messages: [
    { sender: 'consultant', sender_name: 'Vera', body: "Hello, I'm Vera, a virtual consultant.", source: 'system', created_at: '2026-10-30T09:00:00Z' },
    { sender: 'visitor', sender_name: 'Mrs Obi', body: 'Do you run a bus?', source: 'visitor', created_at: '2026-10-30T09:01:00Z' },
    { sender: 'staff', sender_name: 'HOS', body: 'Yes, from Lekki.', source: 'staff', created_at: '2026-10-30T09:05:00Z' },
  ] });
  const { container } = render(<GrowthCentrePage />);
  await screen.findByText('Mrs Obi');
  fireEvent.click(screen.getByText('Mrs Obi').closest('button'));
  await screen.findByText('Yes, from Lekki.');
  expectReadable(container, 'Growth Centre conversations');
  fireEvent.click(screen.getByRole('tab', { name: 'Approved answers' }));
  expectReadable(container, 'Growth Centre answers');
  fireEvent.click(screen.getByRole('tab', { name: /Unanswered questions/ }));
  expectReadable(container, 'Growth Centre gaps');
  fireEvent.click(screen.getByRole('tab', { name: 'How it is going' }));
  expectReadable(container, 'Growth Centre figures');
});

test('parent–teacher meetings are readable: the parent booking, the teacher’s times and requests, the head’s whole school', async () => {
  const meeting = (extra) => ({ id: 'm1', studentId: 's1', studentName: 'Ada Obi', className: 'JSS 1A', parentId: 'p1', parentName: 'Mrs Obi', teacherId: 't1', teacherName: 'Mrs Class', startsAt: '2030-01-10T09:00', minutes: 15, mode: 'in_person', place: 'Staff room', topic: 'Reading', status: 'confirmed', waitingFor: '', reason: '', attendance: '', outcome: '', followUps: [], ...extra });
  const held = meeting({ id: 'm2', startsAt: '2024-01-10T09:00', status: 'held', attendance: 'held', outcome: 'Read nightly.', privateNotes: 'Family move.', followUps: [{ text: 'Sign the log', owner: 'parent', dueOn: '', done: false, doneBy: '' }] });
  meetingsMock.getMeetingsContext.mockResolvedValue({ success: true, side: 'parent', children: [{ id: 's1', name: 'Ada Obi', className: 'JSS 1A', teachers: [{ id: 't1', name: 'Mrs Class', roles: ['Class teacher'] }] }],
    slots: [{ id: 'x1', teacherId: 't1', teacherName: 'Mrs Class', startsAt: '2030-01-10T10:00', minutes: 15, mode: 'in_person', place: '', status: 'open' }],
    meetings: [meeting({ status: 'proposed', waitingFor: 'parent', reason: 'I teach then' }), { ...held, privateNotes: undefined }] });
  const parent = render(<MeetingsPage />);
  await screen.findByText('Book a meeting');
  fireEvent.change(screen.getByRole('combobox', { name: 'Teacher' }), { target: { value: 't1' } });
  await screen.findByRole('radio', { name: /Thu 10 Jan, 10:00/ });
  fireEvent.click(screen.getByRole('radio', { name: /Thu 10 Jan, 10:00/ }));
  expectReadable(parent.container, 'Meetings (parent)');
  parent.unmount();

  meetingsMock.getMeetingsContext.mockResolvedValue({ success: true, side: 'leader', slots: [{ id: 'x1', teacherId: 'h1', startsAt: '2030-01-10T10:00', minutes: 15, mode: 'in_person', status: 'open' }, { id: 'x2', teacherId: 'h1', startsAt: '2030-01-10T10:15', minutes: 15, mode: 'in_person', status: 'booked' }],
    meetings: [meeting({ status: 'requested', waitingFor: 'teacher' }), held], school: [held, meeting({ status: 'cancelled', reason: 'Travelling' })] });
  meetingsMock.getMeetingsReport.mockResolvedValue({ success: true, report: { total: 2, byStatus: { held: 1, cancelled: 1 }, teachers: [{ teacherId: 't1', teacherName: 'Mrs Class', total: 2, held: 1, missed: 0, waiting: 0 }], openActions: 1 } });
  const staff = render(<MeetingsPage />);
  await screen.findByText(/Waiting for your answer/);
  fireEvent.click(screen.getByRole('button', { name: 'Edit the record' }));
  expectReadable(staff.container, 'Meetings (teacher)');
  fireEvent.click(screen.getByRole('tab', { name: 'Whole school' }));
  await screen.findByText('The last 90 days');
  expectReadable(staff.container, 'Meetings (whole school)');
});

test('school events are readable: registering, planning with people and money, the report', async () => {
  const sports = { id: 'e1', title: 'Inter-house sports', type: 'event', startDate: '2030-03-10', endDate: '2030-03-10', startTime: '09:00', endTime: '12:00', location: 'Field', description: 'Houses compete.', status: 'published', audience: { everyone: true, roles: [], classIds: [] } };
  eventsMock.listEvents.mockResolvedValue({ success: true, canManage: false, today: '2030-03-01', children: [{ id: 's1', name: 'Ada Obi', className: 'JSS 1A' }], events: [{ ...sports, plan: { registration: 'open', capacity: 40, registered: 12, closesOn: '2030-03-08', category: 'sports' }, mine: [{ id: 'r1', forStudentId: 's2', forStudentName: 'Tobi Obi' }] }] });
  const viewer = render(<SchoolEventsPage />);
  await screen.findByRole('button', { name: 'Register my child' });
  expectReadable(viewer.container, 'School events (parent)');
  viewer.unmount();

  getClasses.mockResolvedValue({ classes: [{ id: 'c1', name: 'JSS 1A' }] });
  eventsMock.listEvents.mockResolvedValue({ success: true, canManage: true, today: '2030-03-01', children: [], events: [{ ...sports, plan: { registration: 'open', capacity: 40, registered: 2, category: 'sports', onWebsite: true } }, { ...sports, id: 'e2', title: 'Old day', status: 'cancelled', plan: { registration: 'none', registered: 0 } }] });
  eventsMock.getEvent.mockResolvedValue({ success: true, event: sports, plan: { eventId: 'e1', category: 'sports', registration: 'open', capacity: 40, closesOn: '2030-03-08', onWebsite: true, reportNotes: 'Good.' },
    people: [{ id: 'p1', personName: 'Mrs Obi', personRole: 'parent', forStudentName: 'Ada Obi', attended: true }, { id: 'p2', personName: 'Mr Coach', personRole: 'teacher', forStudentName: '', attended: null }],
    costs: [{ id: 'k1', kind: 'budget', label: 'Approved', amountKobo: 15000000, paidOn: '' }, { id: 'k2', kind: 'spend', label: 'Medals', amountKobo: 2500000, paidOn: '2030-03-02' }],
    money: { budgetKobo: 15000000, spentKobo: 2500000, receivedKobo: 0, leftKobo: 12500000, netKobo: -2500000 }, attendance: { registered: 2, came: 1, absent: 0, unmarked: 1 }, media: [] });
  eventsMock.getEventsReport.mockResolvedValue({ success: true, from: '2029-11-01', to: '2030-03-01', events: [{ id: 'e1', title: 'Inter-house sports', startDate: '2030-03-10', status: 'published', registered: 2, came: 1, budgetKobo: 15000000, spentKobo: 2500000, receivedKobo: 0 }], totals: { events: 1, registered: 2, came: 1, budgetKobo: 15000000, spentKobo: 2500000, receivedKobo: 0 } });
  const manager = render(<SchoolEventsPage />);
  fireEvent.click((await screen.findAllByRole('button', { name: 'Plan and run' }))[0]);
  await screen.findByText(/Mark everyone not marked/);
  fireEvent.click(screen.getByRole('button', { name: '+ New event' }));
  expectReadable(manager.container, 'School events (planning)');
  fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
  await screen.findByText(/1 events/);
  expectReadable(manager.container, 'School events (report)');
});

test('the canteen is readable: selling, stock, report, accounts, parent and buyer views', async () => {
  const pie = { id: 'p1', name: 'Meat pie', category: 'Snacks', priceKobo: 50000, costKobo: 30000, stock: 3, reorderLevel: 5, active: true };
  canteenMock.getCanteen.mockResolvedValue({ success: true, side: 'manager', products: [pie, { ...pie, id: 'p2', name: 'Old cake', active: false }], lowStock: [pie],
    sales: [{ id: 's1', soldOn: '2030-03-02', soldAt: '2030-03-02T09:15:00Z', method: 'cash', totalKobo: 50000, buyerName: 'Ada', lines: [{ name: 'Meat pie', qty: 1 }], voided: false }, { id: 's2', soldOn: '2030-03-02', soldAt: '2030-03-02T09:20:00Z', method: 'pos', totalKobo: 50000, lines: [{ name: 'Meat pie', qty: 1 }], voided: true, voidReason: 'Wrong item' }],
    expiring: [{ batchId: 'b1', productId: 'p1', productName: 'Meat pie', remaining: 2, expiresOn: '2030-03-01', expired: true, supplier: 'Mama Put' }] });
  canteenMock.listBatches.mockResolvedValue({ success: true, batches: [{ batchId: 'b1', productName: 'Meat pie', quantity: 10, remaining: 2, unitCostKobo: 30000, receivedOn: '2030-02-20', expiresOn: '2030-03-01', supplier: 'Mama Put' }] });
  canteenMock.getReport.mockResolvedValue({ success: true, report: { sales: 1, revenueKobo: 50000, costOfGoodsKobo: 30000, grossProfitKobo: 20000, writtenOffKobo: 0, profitKobo: 20000, stockBoughtKobo: 300000, byMethod: { cash: 50000, transfer: 0, pos: 0, allowance: 0 }, bestSellers: [{ name: 'Meat pie', qty: 1 }] } });
  canteenMock.getAccounts.mockResolvedValue({ success: true, accounts: [{ studentId: 'st1', name: 'Ada Obi', className: 'JSS 1A', weeklyLimitKobo: 200000, owedKobo: 50000 }] });
  const manager = render(<CanteenPage />);
  await screen.findByRole('button', { name: 'One more Meat pie' });
  expectReadable(manager.container, 'Canteen (sell)');
  fireEvent.click(screen.getByRole('tab', { name: 'Products & stock' }));
  await screen.findByText(/Deliveries \(last 90 days\)/);
  await screen.findByText(/2030-02-20/);
  expectReadable(manager.container, 'Canteen (stock)');
  fireEvent.click(screen.getByRole('tab', { name: 'Report' }));
  await screen.findByText('Gross profit');
  expectReadable(manager.container, 'Canteen (report)');
  fireEvent.click(screen.getByRole('tab', { name: 'Allowance accounts' }));
  await screen.findByText(/owes ₦500/);
  expectReadable(manager.container, 'Canteen (accounts)');
  manager.unmount();

  canteenMock.getCanteen.mockResolvedValue({ success: true, side: 'parent', menu: [{ id: 'p1', name: 'Meat pie', priceKobo: 50000 }], children: [{ id: 's1', name: 'Ada Obi', className: 'JSS 1A', allowance: { weeklyLimitKobo: 200000, spentThisWeekKobo: 50000, leftThisWeekKobo: 150000, owedKobo: 50000 }, purchases: [] }] });
  const parent = render(<CanteenPage />);
  await screen.findByText(/owed to the school/);
  expectReadable(parent.container, 'Canteen (parent)');
  parent.unmount();

  canteenMock.getCanteen.mockResolvedValue({ success: true, side: 'buyer', menu: [{ id: 'p1', name: 'Meat pie', priceKobo: 50000 }], allowance: { weeklyLimitKobo: 200000, spentThisWeekKobo: 0, leftThisWeekKobo: 200000, owedKobo: 0 }, purchases: [{ id: 'x1', soldOn: '2030-03-02', method: 'cash', totalKobo: 50000, lines: [{ name: 'Meat pie', qty: 1 }], voided: false }] });
  const buyer = render(<CanteenPage />);
  await screen.findByText('My purchases (last 60 days)');
  expectReadable(buyer.container, 'Canteen (buyer)');
});

test("the comment helpers are readable: the teacher's questions and matches, browsing, the head's suggestions", async () => {
  const teacher = render(<TeacherCommentAssistant className="Primary 4" onUse={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Find a suitable comment' }));
  fireEvent.click(screen.getByRole('button', { name: 'Generally well-behaved' }));
  fireEvent.click(screen.getByRole('button', { name: 'Easily distracted' }));
  expectReadable(document.body, 'Teacher comment helper (choices)');
  fireEvent.click(screen.getByRole('button', { name: /Show suggested comments/ }));
  await screen.findByText(/Best match/);
  expectReadable(document.body, 'Teacher comment helper (suggestions)');
  fireEvent.click(screen.getByRole('button', { name: /Back to the choices/ }));
  fireEvent.click(screen.getByRole('button', { name: /Browse all comments/ }));
  expectReadable(document.body, 'Teacher comment helper (browse)');
  teacher.unmount();

  const student = { id: 's1', name: 'Ada', rows: [{ subjectName: 'Maths', total: 88 }, { subjectName: 'English', total: 35 }, { subjectName: 'Basic Science', total: 79 }], profile: { principalRemark: '' } };
  const head = render(<HeadCommentAssistant sheet={{ mode: 'practice', classId: 'c1', period: {} }} student={student} />);
  await screen.findByText(/Best match/);
  expectReadable(head.container, "Head's comment helper");
  head.unmount();
  const incomplete = render(<HeadCommentAssistant sheet={{ mode: 'practice', classId: 'c1', period: {}, published: true }} student={{ ...student, rows: [...student.rows, { subjectName: 'French', total: 0, missing: true }] }} />);
  await screen.findByText(/not complete/);
  expectReadable(incomplete.container, "Head's comment helper (incomplete, published)");
});

test('official documents are readable: the issuer list and form, and a holder', async () => {
  const doc = (status, extra = {}) => ({ id: `d-${status}`, code: 'NDV-2345-6789-AB', kind: 'certificate', kindLabel: 'Certificate', title: 'Certificate of Completion', holderType: 'student', holderId: 's1', holderName: 'Ada Obi', holderClass: 'JSS 3A', summary: 'Completed JSS', issuedOn: '2026-12-07', status, statusReason: status === 'valid' ? '' : 'Wrong name', replacedByCode: status === 'replaced' ? 'NDV-2345-6789-CD' : '', replacesCode: '', issuedBy: 'Mrs Head', verifyCount: 2, link: 'https://ndovera.com/api/public/verify/NDV-2345-6789-AB', ...extra });
  const kinds = [{ value: 'certificate', label: 'Certificate' }];
  documentsMock.listDocuments.mockResolvedValue({ success: true, view: 'issuer', schoolName: 'Genesis', kinds, documents: [doc('valid'), doc('revoked'), doc('replaced')] });
  documentsMock.findPeople.mockResolvedValue({ success: true, people: [{ id: 's1', name: 'Ada Obi', className: 'JSS 3A' }] });
  const issuer = render(<DocumentsPage />);
  await screen.findByText('Official documents');
  await screen.findAllByText('Certificate of Completion');
  expectReadable(issuer.container, 'Documents (issuer list)');
  fireEvent.click(screen.getByRole('button', { name: 'Issue a document' }));
  fireEvent.change(screen.getByLabelText(/Find the student/), { target: { value: 'Ada' } });
  await screen.findByRole('button', { name: /Ada Obi · JSS 3A/ });
  expectReadable(issuer.container, 'Documents (issue form)');
  issuer.unmount();

  documentsMock.listDocuments.mockResolvedValue({ success: true, view: 'holder', schoolName: 'Genesis', kinds, documents: [doc('valid')] });
  const holder = render(<DocumentsPage />);
  await screen.findByText('Certificate of Completion');
  expectReadable(holder.container, 'Documents (holder)');
  holder.unmount();
});

test('Help & Complaints is readable: raising, a queue, a ticket being handled, the report', async () => {
  const context = { success: true, me: { id: 'h-1', name: 'Dr Head' }, staff: true, leader: true, handler: true, myDepartments: ['accounts'], children: [{ id: 's1', name: 'Ada' }],
    categories: [{ value: 'payment', label: 'A payment has not reflected', department: 'accounts' }], departments: [{ value: 'accounts', label: 'Accounts' }], priorities: ['low', 'normal', 'high', 'urgent'], deadlines: {}, mine: [] };
  const t = (status, extra = {}) => ({ id: `k-${status}`, ref: 'T-ABC123', subject: 'Transfer not showing', description: 'Paid', categoryLabel: 'A payment has not reflected', department: 'accounts', departmentLabel: 'Accounts', priority: status === 'open' ? 'urgent' : 'high', status, requesterId: 'p-1', requesterName: 'Mrs Obi', studentName: 'Ada', assigneeId: 'a-1', assigneeName: 'Mr Bursar', escalationLevel: 1, responseOverdue: status === 'open', resolveOverdue: true, reopenedCount: 0, createdAt: '2026-12-07T10:00:00Z', firstResponseDue: '2026-12-08T10:00:00Z', resolveDue: '2026-12-10T10:00:00Z', firstRespondedAt: null, resolvedAt: null, resolution: status === 'resolved' ? 'Credited' : '', rating: null, ratingComment: '', ...extra });
  helpdeskMock.getHelpdeskContext.mockResolvedValue(context);
  helpdeskMock.listTickets.mockResolvedValue({ success: true, tickets: ['open', 'in_progress', 'waiting', 'resolved', 'closed'].map(status => t(status)) });
  helpdeskMock.getTicket.mockResolvedValue({ success: true, ticket: t('in_progress'), canHandle: true, isRequester: false, notes: [
    { id: 'n1', authorName: 'Mrs Obi', side: 'requester', kind: 'comment', internal: false, body: 'Any news?', createdAt: '2026-12-07T11:00:00Z' },
    { id: 'n2', authorName: 'Mr Bursar', side: 'staff', kind: 'comment', internal: true, body: 'Checking', createdAt: '2026-12-07T12:00:00Z' },
    { id: 'n3', authorName: 'Mr Bursar', side: 'staff', kind: 'comment', internal: false, body: 'Send the receipt', createdAt: '2026-12-07T12:00:00Z' },
    { id: 'n4', authorName: 'Mr Bursar', side: 'staff', kind: 'event', internal: false, body: 'Status: Being worked on.', createdAt: '2026-12-07T12:00:00Z' }] });
  helpdeskMock.getTicketReport.mockResolvedValue({ success: true, report: { total: 5, open: 3, overdue: 1, escalated: 1, respondedOnTime: 2, responded: 3, resolvedOnTime: 1, resolved: 2, averageResolveHours: 20.5, averageRating: 4, byDepartment: { accounts: 5 }, byCategory: { payment: 5 }, byStatus: { open: 3 } } });
  const page = render(<HelpdeskPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Raise a ticket' }));
  expectReadable(page.container, 'Help & Complaints (raise)');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Department queue' }));
  await screen.findAllByText('Transfer not showing');
  expectReadable(page.container, 'Help & Complaints (queue)');
  fireEvent.click(screen.getAllByRole('button', { name: /Open ticket T-ABC123/ })[0]);
  await screen.findByText('Any news?');
  expectReadable(page.container, 'Help & Complaints (ticket)');
  fireEvent.click(screen.getByRole('button', { name: /All tickets/ }));
  fireEvent.click(await screen.findByRole('tab', { name: 'Report' }));
  await screen.findByText('Tickets raised');
  expectReadable(page.container, 'Help & Complaints (report)');
});

test('Settings → Features is readable, editable and read-only', async () => {
  const modules = [{ key: 'fees', group: 'Money', label: 'School fees and finance', description: 'Fees.', paths: ['fees'], on: true }, { key: 'hostel', group: 'School life', label: 'Hostel and boarding', description: 'Boarders.', paths: ['hostel'], on: false }];
  schoolModulesMock.fetchSchoolModules.mockResolvedValue({ success: true, editable: true, modules, offPaths: ['hostel'] });
  const editable = render(<SchoolFeaturesPanel />);
  await screen.findByText('Features this school uses');
  expectReadable(editable.container, 'Features (editable)');
  editable.unmount();
  schoolModulesMock.fetchSchoolModules.mockResolvedValue({ success: true, editable: false, modules, offPaths: ['hostel'] });
  const readOnly = render(<SchoolFeaturesPanel />);
  await screen.findByText(/Only the Owner or Head of School/);
  expectReadable(readOnly.container, 'Features (read-only)');
});

test('Purchasing is readable: summary, requests, an order, assets and suppliers', async () => {
  const line = { description: 'Chalk', quantity: 10, unit: 'box', unitPrice: 450, asset: false, received: 4 };
  procurementMock.getPurchasing.mockResolvedValue({ success: true, me: { id: 'h-1', name: 'Dr Head' }, canManage: true, canApprove: true, storeItems: [], suppliers: [{ id: 's1', name: 'Paper Co', phone: '0803', email: '', address: '' }],
    summary: { requestsWaiting: 2, ordersOpen: 1, stockValue: 5400, assets: 3, assetValue: 175000, lowStock: [{ id: 'p', name: 'A4 paper', quantity: 1, unit: 'ream' }] },
    mine: [{ id: 'r1', ref: 'PR-ABC', requesterId: 'h-1', requesterName: 'Dr Head', department: '', reason: 'Lessons', neededBy: '', lines: [line, { ...line, description: 'Projector', asset: true }], estimatedTotal: 4500, status: 'rejected', decidedBy: 'Owner', decisionNote: 'Too dear', createdAt: '2026-12-08' }] });
  procurementMock.listRequests.mockResolvedValue({ success: true, requests: [] });
  procurementMock.listOrders.mockResolvedValue({ success: true, orders: [{ id: 'o1', ref: 'PO-XYZ', supplierName: 'Paper Co', lines: [line], total: 4500, status: 'partly_received', paymentStatus: 'part_paid' }] });
  procurementMock.getOrder.mockResolvedValue({ success: true, order: { id: 'o1', ref: 'PO-XYZ', supplierName: 'Paper Co', lines: [line], total: 4500, status: 'partly_received', paymentStatus: 'part_paid', invoiceNo: 'INV-1', invoiceAmount: 4500, paidAmount: 2000, balance: 2500, receipts: [{ id: 'g', receivedBy: 'Mr Store', createdAt: '2026-12-08T10:00:00Z', note: '' }], payments: [{ id: 'p', amount: 2000, method: 'cash', reference: '', paidOn: '2026-12-08', recordedBy: 'Mr Bursar' }] } });
  procurementMock.listAssets.mockResolvedValue({ success: true, assets: [{ id: 'a', assetNo: 'AST-1', name: 'Projector', location: 'ICT room', assignedTo: '', condition: 'good', cost: 175000 }] });
  const page = render(<ProcurementPage />);
  await screen.findByText(/Running low/);
  expectReadable(page.container, 'Purchasing (summary and my requests)');
  fireEvent.click(screen.getByRole('tab', { name: 'Purchase orders' }));
  fireEvent.click(await screen.findByRole('button', { name: /Open order PO-XYZ/ }));
  await screen.findByText('Goods received');
  expectReadable(page.container, 'Purchasing (order)');
  fireEvent.click(screen.getByRole('button', { name: /Orders/ }));
  fireEvent.click(await screen.findByRole('tab', { name: 'Assets' }));
  await screen.findByText(/AST-1/);
  expectReadable(page.container, 'Purchasing (assets)');
  fireEvent.click(screen.getByRole('tab', { name: 'Suppliers' }));
  expectReadable(page.container, 'Purchasing (suppliers)');
});

test('Hostel is readable: beds, roll, exeats, and the parent view', async () => {
  const hostel = { id: 'h1', name: 'Queens House', gender: 'girls', feeItem: 'Boarding fee', supervisors: [{ id: 'm', name: 'Mrs Matron' }], beds: 2, occupied: 1, free: 1,
    rooms: [{ id: 'r1', name: 'Room 1', floor: 'Ground', beds: 2, occupants: [{ id: 'a1', roomId: 'r1', bedNo: 1, studentId: 's', studentName: 'Ada Obi', className: 'JSS 1' }] }] };
  const exeat = { id: 'e1', studentId: 's', studentName: 'Ada Obi', reason: 'Wedding', leavesOn: '2026-12-09', returnsBy: '2026-12-10', collectedBy: 'Mrs Obi', status: 'out', late: true, requestedBy: 'Mrs Obi', decidedBy: 'Mrs Matron' };
  hostelMock.getHostel.mockResolvedValue({ success: true, view: 'staff', me: { id: 'o', name: 'Owner' }, leader: true, myHostels: [], hostels: [hostel], exeats: [exeat, { ...exeat, id: 'e2', status: 'requested', late: false }], repairs: [{ id: 'x', hostelId: 'h1', roomId: 'r1', issue: 'Broken latch', reportedBy: 'Mrs Matron', createdAt: '2026-12-08' }], visits: [] });
  hostelMock.getRoll.mockResolvedValue({ success: true, date: '2026-12-08', boarders: [{ studentId: 's', studentName: 'Ada Obi', bedNo: 1 }], rolls: [] });
  const page = render(<HostelPage />);
  await screen.findByText('Queens House');
  expectReadable(page.container, 'Hostel (beds)');
  fireEvent.click(screen.getByRole('button', { name: 'Roll call' }));
  await screen.findByText(/bed 1/);
  expectReadable(page.container, 'Hostel (roll)');
  fireEvent.click(screen.getByRole('button', { name: /Exeats/ }));
  await screen.findByText('Late back');
  expectReadable(page.container, 'Hostel (exeats)');
  fireEvent.click(screen.getByRole('button', { name: 'Repairs' }));
  expectReadable(page.container, 'Hostel (repairs)');
  page.unmount();
  hostelMock.getHostel.mockResolvedValue({ success: true, view: 'parent', children: [{ id: 's', name: 'Ada Obi' }], beds: [{ id: 'a1', studentId: 's', studentName: 'Ada Obi', hostelName: 'Queens House', roomName: 'Room 1', bedNo: 1, boardingType: 'full', startDate: '2026-12-01' }], exeats: [exeat], visits: [] });
  const parent = render(<HostelPage />);
  await screen.findByText(/Queens House, Room 1/);
  expectReadable(parent.container, 'Hostel (parent)');
});

test('Family prompts are readable: parent email and date of birth', () => {
  const page = render(<><ParentEmailPrompt user={{ role: 'parent', email: 'p@ndovera.local' }} /><BirthdayPrompt students={[{ id: 's', name: 'Ada Obi', needsBirthday: true }]} activeStudentId="s" /></>);
  expectReadable(page.container, 'Family prompts');
});

test('The grading “Below X%” band is readable, set and not set', () => {
  const rows = [{ minScore: 70, grade: 'A', remark: 'Excellent' }, { minScore: 40, grade: 'E', remark: 'Pass' }];
  const page = render(<><BelowBand rows={rows} onChange={() => {}} /><BelowBand rows={[...rows, { minScore: 0, grade: 'F', remark: 'Fail' }]} onChange={() => {}} /></>);
  expect(screen.getAllByText('Below 40%')).toHaveLength(2);
  expect(screen.getByText(/Not set: scores under 40%/)).toBeInTheDocument();
  expectReadable(page.container, 'Grading below band');
});

test('Class score sheets are readable in every colour: no scores, entering, submitted, approved', async () => {
  getClasses.mockResolvedValue({ success: true, classes: [{ id: 'a', name: 'Creche' }, { id: 'b', name: 'Grade 1' }, { id: 'c', name: 'Grade 2' }, { id: 'd', name: 'Grade 3' }] });
  getResultOverview.mockResolvedValue({ success: true, batches: [
    { classId: 'b', status: 'draft', sessionName: '2026/2027', termName: 'First Term' },
    { classId: 'c', status: 'submitted', sessionName: '2026/2027', termName: 'First Term' },
    { classId: 'd', status: 'submitted', approvedAt: '2026-12-08', sessionName: '2026/2027', termName: 'First Term' },
  ] });
  const page = render(<SchoolClassResults analyticsMode="hos" roleTitle="Head of School Dashboard" />);
  await screen.findByText('Approved — waiting to be published');
  expectReadable(page.container, 'Class score sheets');
});

const onRoute = (path, route, element) => {
  const names = route.split('/'); const parts = path.split('/');
  mockRouteParams = Object.fromEntries(names.map((name, i) => [name, parts[i]]).filter(([name]) => name.startsWith(':')).map(([name, value]) => [name.slice(1), value]));
  return render(element);
};

test('Paying the school, wallets and the admission office are readable', async () => {
  const fee = { percent: 1.505, capNaira: 2150 };
  payMock.getPayOptions.mockResolvedValue({ success: true, online: true, fee, walletOn: true, bank: null, items: [{ id: 'i', name: 'Uniform', amountKobo: 1200000, active: true }],
    students: [{ id: 'ada', name: 'Ada Obi', feesOwedKobo: 1500000, wallet: { balanceKobo: 25000 } }],
    payments: [{ id: 'p', label: 'School fees', studentName: 'Ada Obi', amountKobo: 500000, applied: true, createdAt: '2026-12-08', paidAt: '2026-12-08' }, { id: 'q', label: 'Uniform', studentName: 'Ada Obi', amountKobo: 1200000, applied: false, createdAt: '2026-12-08' }] });
  let page = onRoute('/roles/parent/pay-school', '/roles/:role/pay-school', <PaySchoolPage />);
  await screen.findByText(/Fees owed/);
  fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: '5000' } });
  expectReadable(page.container, 'Pay the school');
  page.unmount();

  payMock.getPayAdmin.mockResolvedValue({ success: true, fee, canChangeAccount: true, canEditItems: true, account: { ready: true, bankName: 'Zenith', last4: '6789', accountName: 'GENESIS', setBy: 'Owner', setAt: '2026-12-08' },
    items: [{ id: 'i', name: 'Uniform', amountKobo: 1200000, active: true }, { id: 'j', name: 'Old tie', amountKobo: 50000, active: false }],
    payments: [{ id: 'p', purpose: 'fees', label: 'School fees', studentName: 'Ada', payerName: 'Mrs Obi', amountKobo: 500000, status: 'paid', applied: false, note: 'Student moved', createdAt: '2026-12-08' }, { id: 'q', purpose: 'item', label: 'Uniform', amountKobo: 1, status: 'failed', applied: false, createdAt: '2026-12-08' }] });
  page = onRoute('/roles/owner/school-pay', '/roles/:role/school-pay', <SchoolPayAdminPage />);
  await screen.findByText('Not recorded yet');
  expectReadable(page.container, 'Online payments (school)');
  page.unmount();

  const wallet = { balanceKobo: 250000, dailyLimitKobo: 100000, leftTodayKobo: 40000, frozen: true };
  const history = [{ id: 'e1', kind: 'topup', amountKobo: 300000, status: 'done', method: 'bank', createdAt: '2026-12-08' }, { id: 'e2', kind: 'spend', amountKobo: -60000, status: 'done', note: 'Lunch', createdAt: '2026-12-08' },
    { id: 'e3', kind: 'topup', amountKobo: 1000, status: 'pending', createdAt: '2026-12-08' }, { id: 'e4', kind: 'topup', amountKobo: 1000, status: 'rejected', createdAt: '2026-12-08' }, { id: 'e5', kind: 'spend', amountKobo: -100, status: 'refunded', createdAt: '2026-12-08' }];
  payMock.getMyWallets.mockResolvedValue({ success: true, online: true, canControl: true, canClaim: true, bank: { bankName: 'Zenith', accountName: 'G', accountNumber: '1' }, children: [{ id: 'ada', name: 'Ada Obi', wallet, history }] });
  page = onRoute('/roles/parent/wallet', '/roles/:role/wallet', <WalletPage />);
  await screen.findByText('Frozen');
  expectReadable(page.container, 'Wallet (parent)');
  page.unmount();
  payMock.getSchoolWallets.mockResolvedValue({ success: true, manager: true, heldKobo: 250000, wallets: [{ studentId: 'ada', studentName: 'Ada Obi', balanceKobo: 250000, frozen: true }, { studentId: 'b', studentName: 'Bola', balanceKobo: 0 }],
    claims: [{ id: 'c1', studentId: 'ada', amountKobo: 300000, payerName: 'Mrs Obi', paidOn: '2026-12-08', reference: 'T1' }] });
  page = onRoute('/roles/accountant/wallet', '/roles/:role/wallet', <WalletPage />);
  await screen.findByText(/Transfers to check/);
  expectReadable(page.container, 'Wallets (bursary)');
  page.unmount();

  const app = { id: 'a1', status: 'approved', studentName: 'Chika Obi', desiredClass: 'JSS 1', parentName: 'Mrs Obi', parentEmail: 'm@o.t', parentPhone: '', createdAt: '2026-12-08', feeNaira: 5000, paymentStatus: 'claimed',
    student: { dateOfBirth: '2014-05-02' }, academic: {}, parent: {}, medical: { allergies: 'Nuts' }, transport: { required: true, area: 'Lekki' }, hostel: { required: true }, payment: { method: 'bank', payerName: 'N', amount: 5000, paidOn: '2026-12-08' }, reviewNotes: 'Good',
    examCode: 'ABCD2345', exam: { score: 40, max: 100, source: 'typed', enteredBy: 'HOS' }, documents: [{ id: 'd1', label: 'Birth certificate' }] };
  payMock.getAdmissionDesk.mockResolvedValue({ success: true, canManage: true, canScore: true, examLink: 'https://ndovera.com/entrance-exam', link: 'https://ndovera.com/apply/abc', classes: [{ id: 'k', label: 'JSS 1' }],
    applications: [app, { ...app, id: 'a2', status: 'pending', paymentStatus: 'paid' }, { ...app, id: 'a3', status: 'rejected', paymentStatus: 'rejected' },
      { ...app, id: 'a4', studentName: 'Emeka Obi', status: 'enrolled', paymentStatus: 'paid', offer: { classId: 'k', className: 'JSS 1', amountNaira: 60000, offeredAt: '2026-12-08', offeredBy: 'HOS' }, acceptance: { status: 'paid', method: 'bank', payerName: 'N', amount: 60000, paidOn: '2026-12-08', recordedOnFees: false, feeNote: 'No fees set' } }],
    settings: { open: true, feeNaira: 5000, payBank: true, payOnline: true, onlineReady: true, onlineAccount: 'Zenith ••••6789', intro: '', bank: { bankName: 'Z', accountName: 'G', accountNumber: '1' }, formCode: 'abc',
      examMode: 'online', examOpen: true, exam: { maxScore: 100, passMark: 50, durationMinutes: 30, instructions: '', questions: [{ id: 'q1', text: '2+2', options: ['3', '4'], answer: 1 }] }, requiredDocs: ['Birth certificate'] } });
  page = onRoute('/roles/hos/admission-office', '/roles/:role/admission-office', <AdmissionOfficePage />);
  await screen.findByText('https://ndovera.com/apply/abc');
  payMock.getOfferQuote.mockResolvedValue({ success: true, termId: 't1', termName: 'First Term', termFeeNaira: 150000, percent: 40, amountNaira: 60000, items: [{ name: 'Tuition', amount: 150000, required: true }] });
  fireEvent.click(screen.getAllByRole('button', { name: 'Chika Obi' })[0]);
  fireEvent.click(screen.getAllByRole('button', { name: 'Offer a place' })[0]);
  await screen.findByText(/Total fees/);
  fireEvent.click(screen.getByRole('button', { name: 'Emeka Obi' }));
  fireEvent.click(screen.getByRole('button', { name: 'Fee, exam and settings' }));
  expectReadable(page.container, 'Admission office');
  page.unmount();

  payMock.getAdmissionForm.mockResolvedValue({ success: true, school: { name: 'Genesis School', logoUrl: '' }, open: true, intro: 'Welcome', feeNaira: 5000, payBank: true, payOnline: true, classes: ['JSS 1'] });
  page = onRoute('/apply/abc', '/apply/:code', <AdmissionFormPage />);
  await screen.findByText('Genesis School');
  expectReadable(page.container, 'Admission form');
  page.unmount();
  payMock.getMyApplication.mockResolvedValue({ success: true, application: { id: 'a1', schoolName: 'Genesis School', studentName: 'Chika', desiredClass: 'JSS 1', status: 'pending', createdAt: '2026-12-08', feeNaira: 5000, paymentStatus: 'rejected', payment: { rejectNote: 'Not found' }, payBank: true, payOnline: true, bank: { bankName: 'Z', accountName: 'G', accountNumber: '1' },
    submitted: false, examMode: 'online', requiredDocs: ['Birth certificate', 'Photo'], documents: [{ id: 'd1', label: 'Photo', uploadedAt: '2026-12-08' }] } });
  page = onRoute('/admission/tok', '/admission/:token', <AdmissionTrackPage />);
  await screen.findByText(/Pay the admission fee/);
  expectReadable(page.container, 'Admission (parent page)');
  page.unmount();
  payMock.getMyApplication.mockResolvedValue({ success: true, application: { id: 'a1', schoolName: 'Genesis School', studentName: 'Chika', desiredClass: 'JSS 1', status: 'enrolled', createdAt: '2026-12-08', feeNaira: 5000, paymentStatus: 'paid', payment: { method: 'online', amount: 5000 }, payBank: true, payOnline: true, bank: null,
    submitted: true, examMode: 'manual', examTaken: true, requiredDocs: [], documents: [] } });
  page = onRoute('/admission/tok', '/admission/:token', <AdmissionTrackPage />);
  await screen.findByText(/The school has opened/);
  expectReadable(page.container, 'Admission (parent page, admitted)');
  page.unmount();
  payMock.getMyApplication.mockResolvedValue({ success: true, application: { id: 'a1', schoolName: 'Genesis School', studentName: 'Chika', desiredClass: 'JSS 1', status: 'offered', createdAt: '2026-12-08', feeNaira: 0, paymentStatus: 'none', payment: {}, payBank: true, payOnline: true, bank: { bankName: 'Z', accountName: 'G', accountNumber: '1' },
    submitted: true, examMode: 'off', requiredDocs: [], documents: [], offer: { className: 'JSS 1', amountNaira: 60000, message: 'Welcome', respondBy: '2026-12-20', offeredAt: '2026-12-08', termName: 'First Term', termFeeNaira: 150000, feeLines: [{ name: 'Tuition', amount: 150000 }] }, acceptance: { status: 'rejected', rejectNote: 'Not found' } } });
  page = onRoute('/admission/tok', '/admission/:token', <AdmissionTrackPage />);
  await screen.findByText('Offer of admission');
  expectReadable(page.container, 'Admission (parent page, offer)');
  page.unmount();
  payMock.openEntranceExam.mockResolvedValue({ success: true, schoolName: 'Genesis School', studentName: 'Chika', desiredClass: 'JSS 1', instructions: 'Answer all', durationMinutes: 30, endsAt: new Date(Date.now() + 1_800_000).toISOString(), questions: [{ id: 'q1', text: '2 + 2', options: ['3', '4'] }] });
  page = render(<EntranceExamPage />);
  expectReadable(page.container, 'Entrance exam (code)');
  fireEvent.change(screen.getByLabelText(/Exam code/), { target: { value: 'ABCD2345' } });
  fireEvent.click(screen.getByRole('button', { name: 'Start the exam' }));
  await screen.findByText('2 + 2');
  expectReadable(page.container, 'Entrance exam (questions)');
  page.unmount();

  payMock.getAmiSchoolPay.mockResolvedValue({ success: true, schools: [{ id: 's1', name: 'Genesis', account: { ready: true, bankName: 'Zenith', last4: '6789', source: 'pasted' } }, { id: 's2', name: 'Other', account: null }] });
  page = render(<AmiSchoolPayments />);
  await screen.findByText('Genesis');
  fireEvent.click(screen.getByRole('button', { name: 'Paste a subaccount' }));
  expectReadable(page.container, 'Ami school payments');
  page.unmount();

  payMock.getPayAdmin.mockResolvedValue({ success: true, canChangeAccount: true, account: { ready: false }, pending: { bankName: 'Zenith', last4: '6789', error: 'Invalid account' } });
  page = render(<PayAccountReminder />);
  await screen.findByText(/Online payments are not set up/);
  expectReadable(page.container, 'Pay account reminder');
});
