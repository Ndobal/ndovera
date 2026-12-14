import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  XMarkIcon, ChevronDoubleLeftIcon, ChevronDoubleRightIcon, ChevronDownIcon,
  HomeIcon, AcademicCapIcon, DocumentTextIcon, ClipboardDocumentListIcon, ClipboardDocumentCheckIcon,
  VideoCameraIcon, CalendarDaysIcon, ChatBubbleLeftRightIcon, BanknotesIcon, UserGroupIcon,
  BuildingOffice2Icon, BookOpenIcon, BeakerIcon, SparklesIcon, Cog6ToothIcon, ChartBarIcon,
  ShieldCheckIcon, TrophyIcon, TruckIcon, HomeModernIcon, HeartIcon, ShoppingBagIcon, BellIcon,
  PencilSquareIcon, Squares2X2Icon, ArrowUpTrayIcon, BookmarkSquareIcon, CpuChipIcon, ScaleIcon, MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import { buildSearchIndex, searchIndex } from './sidebarSearch';
import { activeGroupKey, groupSidebarItems } from './sidebarGroups';
import { HELP_ARTICLES } from '../../features/help/helpArticles';
import useFeatureFlags from '../hooks/useFeatureFlags';
import useSchoolModules, { isPathOff } from '../hooks/useSchoolModules';
import { getTenantPwaInfo } from '../hooks/useTenantPwaManifest';
import StaffSubmissionPanel from '../../features/submissions/StaffSubmissionPanel';

const noop = () => {};

function getSidebarIcon(name, path) {
  const t = `${String(name || '')} ${String(path || '')}`.toLowerCase();
  if (t.includes('overview') || t.includes('dashboard')) return HomeIcon;
  if (t.includes('shareholder') || t.includes('shares')) return UserGroupIcon;
  if (t.includes('profit')) return ScaleIcon;
  if (t.includes('billing') || t.includes('finance')) return BanknotesIcon;
  if (t.includes('/ami/tenants') || t.includes('closures')) return BuildingOffice2Icon;
  if (t.includes('library admin') || t.includes('library-admin')) return BookmarkSquareIcon;
  if (t.includes('submit work')) return ArrowUpTrayIcon;
  if (t.includes('classroom') || t.includes('class') || t.includes('academics')) return AcademicCapIcon;
  if (t.includes('material') || t.includes('lesson') || t.includes('note')) return DocumentTextIcon;
  if (t.includes('score') || t.includes('result') || t.includes('ca ') || t.includes('offline ca')) return ClipboardDocumentCheckIcon;
  if (t.includes('assignment') || t.includes('approval') || t.includes('admission')) return ClipboardDocumentListIcon;
  if (t.includes('exam') || t.includes('question')) return PencilSquareIcon;
  if (t.includes('practice')) return BeakerIcon;
  if (t.includes('live')) return VideoCameraIcon;
  if (t.includes('timetable') || t.includes('attendance') || t.includes('schedule')) return CalendarDaysIcon;
  if (t.includes('messag') || t.includes('chat') || t.includes('inbox') || t.includes('communication') || t.includes('newsroom')) return ChatBubbleLeftRightIcon;
  if (t.includes('finance') || t.includes('fee') || t.includes('payroll') || t.includes('payslip') || t.includes('receipt') || t.includes('expense') || t.includes('reconcil')) return BanknotesIcon;
  if (t.includes('meeting')) return UserGroupIcon;
  if (t.includes('school event')) return CalendarDaysIcon;
  if (t.includes('canteen')) return ShoppingBagIcon;
  if (t.includes('people') || t.includes('staff') || t.includes('teacher') || t.includes('children') || t.includes('patient')) return UserGroupIcon;
  if (t.includes('school') || t.includes('tenant')) return BuildingOffice2Icon;
  if (t.includes('library')) return BookOpenIcon;
  if (t.includes('ndovera ai') || t.includes('ai ') || t.includes('aura') || t.includes('professor')) return SparklesIcon;
  if (t.includes('systems') || t.includes('ict') || t.includes('asset') || t.includes('access')) return CpuChipIcon;
  if (t.includes('report') || t.includes('analytics')) return ChartBarIcon;
  if (t.includes('security') || t.includes('audit') || t.includes('compliance') || t.includes('integrity')) return ShieldCheckIcon;
  if (t.includes('discipline') || t.includes('behavior') || t.includes('policy') || t.includes('policies')) return ScaleIcon;
  if (t.includes('reward') || t.includes('champion') || t.includes('team') || t.includes('event')) return TrophyIcon;
  if (t.includes('route') || t.includes('fleet') || t.includes('transport')) return TruckIcon;
  if (t.includes('hostel') || t.includes('room')) return HomeModernIcon;
  if (t.includes('welfare') || t.includes('clinic') || t.includes('medication') || t.includes('hygiene')) return HeartIcon;
  if (t.includes('tuck') || t.includes('shop') || t.includes('order') || t.includes('inventory') || t.includes('menu') || t.includes('sales') || t.includes('pricing')) return ShoppingBagIcon;
  if (t.includes('notification') || t.includes('bell')) return BellIcon;
  if (t.includes('setting')) return Cog6ToothIcon;
  return Squares2X2Icon;
}

const defaultSidebarItems = [
  { name: 'Dashboard', path: '/' },
  { name: 'Classroom', path: '/classroom' },
  { name: 'Assignments', path: '/assignments' },
  { name: 'Exams', path: '/exams' },
  { name: 'AI Tutor', path: '/ai-tutor' },
  { name: 'Attendance', path: '/attendance' },
  { name: 'Rewards', path: '/rewards' },
  { name: 'Teacher Tuck Shop', path: '/roles/teacher/tuck-shop' },
  { name: 'Class Teacher Tuck Shop', path: '/roles/classteacher/tuck-shop' },
  { name: 'Settings', path: '/settings' },
];

const staffAiEligibleRoles = new Set([
  'hos',
  'accountant',
  'bursar',
  'teacher',
  'librarian',
  'sanitation',
  'tuckshopmanager',
  'storekeeper',
  'transport',
  'hostel',
  'cafeteria',
  'clinic',
  'ict',
  
  'classteacher',
  'hod',
  'hodassistant',
  'principal',
  'viceprincipal',
  'headteacher',
  'nurseryhead',
  'examofficer',
  'sportsmaster',
  'chiefsecurityofficer',
  'securityofficer',
]);

// Staff roles that can submit work (documents, PDFs, audios, exam questions).
const SUBMISSION_ROLES = new Set([
  'teacher', 'hos', 'owner', 'admin', 'accountant', 'librarian', 'ict',
  'classteacher', 'hod', 'hodassistant', 'principal', 'viceprincipal', 'headteacher', 'nurseryhead', 'examofficer', 'sportsmaster',
]);

// Every salaried role sees its own payslips (released by the Owner / Head of School).
const PAYSLIP_ROLES = new Set([...staffAiEligibleRoles, 'driver']);

export function getRoleSidebarItems(roleKey) {
  let items = buildRoleSidebarItems(roleKey);
  if (['owner', 'hos'].includes(roleKey) && !items.some(item => String(item.path || '').endsWith('/own-website'))) {
    const settingsIndex = items.findIndex(item => String(item.path || '').endsWith('/settings'));
    const insertAt = settingsIndex >= 0 ? settingsIndex : items.length;
    items = [...items.slice(0, insertAt), { name: 'Use Your Own Website', path: `/roles/${roleKey}/own-website` }, ...items.slice(insertAt)];
  }
  if (['student', 'parent', 'teacher', 'owner', 'hos'].includes(roleKey) && !items.some(item => String(item.path || '').endsWith('/exam-requests'))) {
    const settingsIndex = items.findIndex(item => String(item.path || '').endsWith('/settings'));
    const insertAt = settingsIndex >= 0 ? settingsIndex : items.length;
    items = [...items.slice(0, insertAt), { name: 'Request an Exam', path: `/roles/${roleKey}/exam-requests` }, ...items.slice(insertAt)];
  }
  // Every member of staff can ask to buy things; store and finance staff run the rest there.
  if (!['ami', 'shareholder', 'growthpartner', 'student', 'parent'].includes(roleKey) && !items.some(item => String(item.path || '').endsWith('/procurement'))) {
    const settingsIndex = items.findIndex(item => String(item.path || '').endsWith('/settings'));
    const insertAt = settingsIndex >= 0 ? settingsIndex : items.length;
    items = [...items.slice(0, insertAt), { name: 'Purchasing', path: `/roles/${roleKey}/procurement` }, ...items.slice(insertAt)];
  }
  // Hostel and boarding: hidden while the school has it turned off (it starts off).
  if (['owner', 'hos', 'parent', 'student'].includes(roleKey) && !items.some(item => String(item.path || '').endsWith('/hostel'))) {
    const settingsIndex = items.findIndex(item => String(item.path || '').endsWith('/settings'));
    const insertAt = settingsIndex >= 0 ? settingsIndex : items.length;
    items = [...items.slice(0, insertAt), { name: 'Hostel', path: `/roles/${roleKey}/hostel` }, ...items.slice(insertAt)];
  }
  // Anyone at a school raises tickets and complaints (and handlers work on them) in one place.
  if (!['ami', 'shareholder', 'growthpartner'].includes(roleKey) && !items.some(item => String(item.path || '').endsWith('/helpdesk'))) {
    const settingsIndex = items.findIndex(item => String(item.path || '').endsWith('/settings'));
    const insertAt = settingsIndex >= 0 ? settingsIndex : items.length;
    items = [...items.slice(0, insertAt), { name: 'Help & Complaints', path: `/roles/${roleKey}/helpdesk` }, ...items.slice(insertAt)];
  }
  // Anyone at a school can review Ndovera (Ami chooses what reaches the home page).
  if (!['ami', 'shareholder'].includes(roleKey) && !items.some(item => String(item.path || '').endsWith('/feedback'))) {
    const settingsIndex = items.findIndex(item => String(item.path || '').endsWith('/settings'));
    const insertAt = settingsIndex >= 0 ? settingsIndex : items.length;
    items = [...items.slice(0, insertAt), { name: 'Give Feedback', path: `/roles/${roleKey}/feedback` }, ...items.slice(insertAt)];
  }
  if (PAYSLIP_ROLES.has(roleKey) && !items.some(item => String(item.path || '').endsWith('/payslip'))) {
    const settingsIndex = items.findIndex(item => String(item.path || '').endsWith('/settings'));
    const insertAt = settingsIndex >= 0 ? settingsIndex : items.length;
    items = [...items.slice(0, insertAt), { name: 'My Payslip', path: `/roles/${roleKey}/payslip` }, ...items.slice(insertAt)];
  }
  if (SUBMISSION_ROLES.has(roleKey) && !items.some(item => item.path === '#submit-work')) {
    const settingsIndex = items.findIndex(item => String(item.path || '').endsWith('/settings'));
    const insertAt = settingsIndex >= 0 ? settingsIndex : items.length;
    return [...items.slice(0, insertAt), { name: 'Submit Work', path: '#submit-work' }, ...items.slice(insertAt)];
  }
  return items;
}

function buildRoleSidebarItems(roleKey) {
  // library entry lives inside each role context
  const libEntry = { name: 'Library', path: `/roles/${roleKey}/library` };

  if (roleKey === 'chiefsecurityofficer' || roleKey === 'securityofficer') {
    return [
      { name: 'Security Overview', path: `/roles/${roleKey}` },
      { name: 'Security Help', path: `/roles/${roleKey}/help` },
      { name: 'Settings', path: `/roles/${roleKey}/settings` },
    ];
  }

  if (roleKey === 'admin') {
    return [
      { name: 'Overview', path: '/roles/admin' },
      { name: 'Library Admin', path: '/library/admin' },
    ];
  }

  if (roleKey === 'student') {
    return [
      { name: 'Overview', path: '/roles/student' },
      { name: 'Classroom', path: '/roles/student/classroom' },
      { name: 'Assignments', path: '/roles/student/assignments' },
      { name: 'Materials', path: '/roles/student/materials' },
      { name: 'Offline Notes', path: '/roles/student/offline-notes' },
      { name: 'Academic History', path: '/roles/student/academic-history' },
      { name: 'Practice', path: '/roles/student/practice' },
      { name: 'Exams', path: '/roles/student/exams' },
      { name: 'Exam Readiness', path: '/roles/student/exam-readiness' },
      { name: 'Results', path: '/roles/student/results' },
      { name: 'My Documents', path: '/roles/student/documents' },
      { name: 'My Medals', path: '/roles/student/medals' },
      { name: 'Championships', path: '/roles/student/championships' },
      { name: 'Birthdays', path: '/roles/student/birthdays' },
      { name: 'Clubs', path: '/roles/student/clubs' },
      { name: 'School Events', path: '/roles/student/school-events' },
      { name: 'Canteen', path: '/roles/student/canteen' },
      { name: 'Pay the School', path: '/roles/student/pay-school' },
      { name: 'Wallet', path: '/roles/student/wallet' },
      { name: 'Timetable', path: '/roles/student/timetable' },
      { name: 'Attendance', path: '/roles/student/attendance' },
      { name: 'School Bus', path: '/roles/student/transport' },
      { name: 'Tuck Shop', path: '/roles/student/tuck-shop' },
      { name: 'Ndovera AI', path: '/roles/student/professor-vera' },
      { name: 'Messaging', path: '/roles/student/messaging' },
      { name: 'Settings', path: '/roles/student/settings' },
      libEntry,
    ];
  }

  if (roleKey === 'parent') {
    return [
      { name: 'Overview', path: '/roles/parent' },
      { name: 'Children', path: '/roles/parent/children' },
      { name: 'Classroom', path: '/roles/parent/classroom' },
      { name: 'Materials', path: '/roles/parent/materials' },
      { name: 'Live', path: '/roles/parent/live' },
      { name: 'Exams', path: '/roles/parent/exams' },
      { name: 'Results', path: '/roles/parent/results' },
      { name: 'Championships', path: '/roles/parent/championships' },
      { name: 'Birthdays', path: '/roles/parent/birthdays' },
      { name: 'Practice Passes', path: '/roles/parent/practice-passes' },
      { name: 'Assignments', path: '/roles/parent/assignments' },
      { name: 'Attendance', path: '/roles/parent/attendance' },
      { name: 'Timetable', path: '/roles/parent/timetable' },
      { name: 'Fees & Receipts', path: '/roles/parent/fees' },
      { name: 'Pay the School', path: '/roles/parent/pay-school' },
      { name: 'Wallet', path: '/roles/parent/wallet' },
      { name: 'School Bus', path: '/roles/parent/transport' },
      { name: 'Health', path: '/roles/parent/health' },
      { name: 'Teacher Meetings', path: '/roles/parent/meetings' },
      { name: 'My Documents', path: '/roles/parent/documents' },
      { name: 'School Events', path: '/roles/parent/school-events' },
      { name: 'Canteen', path: '/roles/parent/canteen' },
      { name: 'Tuck Shop', path: '/roles/parent/tuck-shop' },
      { name: 'Ndovera AI', path: '/roles/parent/professor-vera' },
      { name: 'PTA Attendance', path: '/roles/parent/pta' },
      { name: 'Messaging', path: '/roles/parent/messaging' },
      { name: 'Notifications', path: '/roles/parent/notifications' },
      { name: 'Newsroom', path: '/roles/parent/newsroom' },
      { name: 'Settings', path: '/roles/parent/settings' },
      libEntry,
    ];
  }

  if (roleKey === 'teacher') {
    return [
      { name: 'Overview', path: '/roles/teacher' },
      { name: 'Classroom', path: '/roles/teacher/classroom' },
      { name: 'Materials', path: '/roles/teacher/materials' },
      { name: 'Parent Notifications', path: '/roles/teacher/notifications' },
      { name: 'Academic History', path: '/roles/teacher/academic-history' },
      { name: 'My Staff File', path: '/roles/teacher/staff/me' },
      { name: 'My Submissions', path: '/roles/teacher/compliance' },
      { name: 'Submit Work', path: '/roles/teacher/submissions' },
      { name: 'Class Report', path: '/roles/teacher/class-report' },
      { name: 'Staff Evaluation', path: '/roles/teacher/staff-evaluation' },
      { name: 'Assignments', path: '/roles/teacher/assignments' },
      { name: 'Live', path: '/roles/teacher/live' },
      { name: 'Timetable', path: '/roles/teacher/timetable' },
      { name: 'Attendance', path: '/roles/teacher/attendance' },
      { name: 'Report Health Incident', path: '/roles/teacher/health' },
      { name: 'Parent Meetings', path: '/roles/teacher/meetings' },
      { name: 'My Documents', path: '/roles/teacher/documents' },
      { name: 'School Events', path: '/roles/teacher/school-events' },
      { name: 'Canteen', path: '/roles/teacher/canteen' },
      { name: 'Subject Scores', path: '/roles/teacher/scores' },
      { name: 'Offline CA', path: '/roles/teacher/offline-ca' },
      { name: 'Resource Library', path: '/roles/teacher/resources' },
      { name: 'Exams', path: '/roles/teacher/exams' },
      { name: 'Championships', path: '/roles/teacher/championships' },
      { name: 'Birthdays', path: '/roles/teacher/birthdays' },
      { name: 'Clubs', path: '/roles/teacher/clubs' },
      { name: 'Auras', path: '/roles/teacher/auras' },
      { name: 'Ndovera AI', path: '/roles/teacher/ai-assistant' },
      { name: 'Messaging', path: '/roles/teacher/messaging' },
      { name: 'Farming Mode', path: '/roles/teacher/farming' },
      { name: 'Reports', path: '/roles/teacher/reports' },
      { name: 'Settings', path: '/roles/teacher/settings' },
      { name: 'Payslip', path: '/roles/teacher/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'hos') {
    return [
      { name: 'Overview', path: '/roles/hos' },
      { name: 'Setup Centre', path: '/roles/hos/setup' },
      { name: 'People', path: '/roles/hos/people' },
      { name: 'Results & Academics', path: '/roles/hos/academics' },
      { name: 'Admissions', path: '/roles/hos/admissions' },
      { name: 'Admission Office', path: '/roles/hos/admission-office' },
      { name: 'Admissions Chat', path: '/roles/hos/growth' },
      { name: 'Finance', path: '/roles/hos/finance' },
      { name: 'Financial Report', path: '/roles/hos/finance-report' },
      { name: 'Transport', path: '/roles/hos/transport' },
      { name: 'Health', path: '/roles/hos/health' },
      { name: 'Parent Meetings', path: '/roles/hos/meetings' },
      { name: 'Official Documents', path: '/roles/hos/documents' },
      { name: 'School Events', path: '/roles/hos/school-events' },
      { name: 'Canteen', path: '/roles/hos/canteen' },
      { name: 'Online Payments', path: '/roles/hos/school-pay' },
      { name: 'Student Wallets', path: '/roles/hos/wallet' },
      { name: 'Supervision', path: '/roles/hos/classroom' },
      { name: 'Teacher Submissions', path: '/roles/hos/submissions' },
      { name: 'Submissions & Compliance', path: '/roles/hos/compliance' },
      { name: 'Staff Evaluation', path: '/roles/hos/staff-evaluation' },
      { name: 'School Calendar', path: '/roles/hos/calendar' },
      { name: 'Terms Calendar', path: '/roles/hos/terms-calendar' },
      { name: 'Staff Punctuality', path: '/roles/hos/punctuality' },
      { name: 'Exam Letterhead', path: '/roles/hos/exam-letterhead' },
      { name: 'Curriculum & Ndovera AI', path: '/roles/hos/curriculum' },
      { name: 'Parent Notifications', path: '/roles/hos/communications' },
      { name: 'Evaluate Colleagues', path: '/roles/hos/evaluate-colleagues' },
      { name: 'Attendance', path: '/roles/hos/attendance' },
      { name: 'Payroll', path: '/roles/hos/payroll' },
      { name: 'Teacher Review', path: '/roles/hos/teacher-review' },
      { name: 'Timetable', path: '/roles/hos/timetable' },
      { name: 'Resource Library', path: '/roles/hos/resources' },
      { name: 'Store Keeper', path: '/roles/hos/store' },
      { name: 'Discipline', path: '/roles/hos/discipline' },
      { name: 'Audit Trail', path: '/roles/hos/audits' },
      { name: 'Exams', path: '/roles/hos/exams' },
      { name: 'Championships', path: '/roles/hos/championships' },
      { name: 'Competitions', path: '/roles/hos/competitions' },
      { name: 'Birthdays', path: '/roles/hos/birthdays' },
      { name: 'Clubs', path: '/roles/hos/clubs' },
      { name: 'Practice Passes', path: '/roles/hos/practice-passes' },
      { name: 'Approvals', path: '/roles/hos/approvals' },
      { name: 'Reports', path: '/roles/hos/reports' },
      { name: 'Messaging', path: '/roles/hos/messaging' },
      { name: 'Settings', path: '/roles/hos/settings' },
      libEntry,
    ];
  }

  if (roleKey === 'accountant') {
    return [
      // Financial records only; managing fees is the bursar's (a school can give one person both roles).
      { name: 'Overview', path: '/roles/accountant' },
      { name: 'Fee Records', path: '/roles/accountant/fee-records' },
      { name: 'Receipts', path: '/roles/accountant/receipts' },
      { name: 'Expenses', path: '/roles/accountant/expenses' },
      { name: 'Payroll', path: '/roles/accountant/payroll' },
      { name: 'Reconciliation', path: '/roles/accountant/reconciliation' },
      { name: 'Tuck Shop', path: '/roles/accountant/tuck-shop' },
      { name: 'Reports', path: '/roles/accountant/reports' },
      { name: 'Financial Report', path: '/roles/accountant/finance-report' },
      { name: 'My Staff File', path: '/roles/accountant/staff/me' },
      { name: 'Settings', path: '/roles/accountant/settings' },
      libEntry,
    ];
  }

  if (roleKey === 'bursar') {
    return [
      { name: 'Fees & Billing', path: '/roles/bursar' },
      { name: 'Fee Management', path: '/roles/bursar/fees' },
      { name: 'Receipts', path: '/roles/bursar/receipts' },
      { name: 'Online Payments', path: '/roles/bursar/school-pay' },
      { name: 'Student Wallets', path: '/roles/bursar/wallet' },
      { name: 'Practice Passes', path: '/roles/bursar/practice-passes' },
      { name: 'Parent Notifications', path: '/roles/bursar/communications' },
      { name: 'Financial Report', path: '/roles/bursar/finance-report' },
      { name: 'My Staff File', path: '/roles/bursar/staff/me' },
      { name: 'Settings', path: '/roles/bursar/settings' },
      libEntry,
    ];
  }

  if (roleKey === 'owner') {
    return [
      { name: 'Overview', path: '/roles/owner' },
      { name: 'Setup Centre', path: '/roles/owner/setup' },
      { name: 'Schools', path: '/roles/owner/schools' },
      { name: 'Finance', path: '/roles/owner/finance' },
      { name: 'Financial Report', path: '/roles/owner/finance-report' },
      { name: 'Transport', path: '/roles/owner/transport' },
      { name: 'Health', path: '/roles/owner/health' },
      { name: 'Parent Meetings', path: '/roles/owner/meetings' },
      { name: 'Official Documents', path: '/roles/owner/documents' },
      { name: 'School Events', path: '/roles/owner/school-events' },
      { name: 'Canteen', path: '/roles/owner/canteen' },
      { name: 'Online Payments', path: '/roles/owner/school-pay' },
      { name: 'Student Wallets', path: '/roles/owner/wallet' },
      { name: 'Payroll', path: '/roles/owner/payroll' },
      { name: 'Admissions', path: '/roles/owner/admissions' },
      { name: 'Admission Office', path: '/roles/owner/admission-office' },
      { name: 'Admissions Chat', path: '/roles/owner/growth' },
      { name: 'Classroom', path: '/roles/owner/classroom' },
      { name: 'Teacher Submissions', path: '/roles/owner/submissions' },
      { name: 'Teacher Review', path: '/roles/owner/teacher-review' },
      { name: 'Timetable', path: '/roles/owner/timetable' },
      { name: 'Exams', path: '/roles/owner/exams' },
      { name: 'Discipline', path: '/roles/owner/discipline' },
      { name: 'Staff Evaluation', path: '/roles/owner/staff-evaluation' },
      { name: 'School Calendar', path: '/roles/owner/calendar' },
      { name: 'Terms Calendar', path: '/roles/owner/terms-calendar' },
      { name: 'Staff Punctuality', path: '/roles/owner/punctuality' },
      { name: 'Exam Letterhead', path: '/roles/owner/exam-letterhead' },
      { name: 'Curriculum & Ndovera AI', path: '/roles/owner/curriculum' },
      { name: 'Parent Notifications', path: '/roles/owner/communications' },
      { name: 'Close School', path: '/roles/owner/school-closure' },
      { name: 'Attendance', path: '/roles/owner/attendance' },
      { name: 'Results & Academics', path: '/roles/owner/academics' },
      { name: 'Championships', path: '/roles/owner/championships' },
      { name: 'Competitions', path: '/roles/owner/competitions' },
      { name: 'Birthdays', path: '/roles/owner/birthdays' },
      { name: 'Clubs', path: '/roles/owner/clubs' },
      { name: 'Practice Passes', path: '/roles/owner/practice-passes' },
      { name: 'Resource Library', path: '/roles/owner/resources' },
      { name: 'Store Keeper', path: '/roles/owner/store' },
      { name: 'People', path: '/roles/owner/people' },
      { name: 'Messaging', path: '/roles/owner/messaging' },
      { name: 'Submissions & Compliance', path: '/roles/owner/compliance' },
      { name: 'Audit Trail', path: '/roles/owner/audits' },
      { name: 'Approvals', path: '/roles/owner/approvals' },
      { name: 'Reports', path: '/roles/owner/reports' },
      { name: 'Settings', path: '/roles/owner/settings' },
      { name: 'Library Admin', path: '/roles/owner/library-admin' },
    ];
  }

  if (roleKey === 'librarian') {
    return [
      { name: 'Overview', path: '/roles/librarian' },
      { name: 'Catalogue', path: '/roles/librarian/catalogue' },
      { name: 'Borrowing', path: '/roles/librarian/borrowing' },
      { name: 'Returns', path: '/roles/librarian/returns' },
      { name: 'Digital Library', path: '/roles/librarian/digital-library' },
      { name: 'Reports', path: '/roles/librarian/reports' },
      { name: 'Settings', path: '/roles/librarian/settings' },
      { name: 'Payslip', path: '/roles/librarian/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'sanitation') {
    return [
      { name: 'Overview', path: '/roles/sanitation' },
      { name: 'Inspections', path: '/roles/sanitation/inspections' },
      { name: 'Schedule', path: '/roles/sanitation/schedule' },
      { name: 'Incidents', path: '/roles/sanitation/incidents' },
      { name: 'Reports', path: '/roles/sanitation/reports' },
      { name: 'Settings', path: '/roles/sanitation/settings' },
      { name: 'Payslip', path: '/roles/sanitation/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'tuckshopmanager') {
    return [
      { name: 'Overview', path: '/roles/tuckshopmanager' },
      { name: 'Canteen', path: '/roles/tuckshopmanager/canteen' },
      { name: 'Student Wallets', path: '/roles/tuckshopmanager/wallet' },
      { name: 'Orders', path: '/roles/tuckshopmanager/orders' },
      { name: 'Inventory', path: '/roles/tuckshopmanager/inventory' },
      { name: 'Pricing', path: '/roles/tuckshopmanager/pricing' },
      { name: 'Sales', path: '/roles/tuckshopmanager/sales' },
      { name: 'Reports', path: '/roles/tuckshopmanager/reports' },
      { name: 'Settings', path: '/roles/tuckshopmanager/settings' },
      { name: 'Payslip', path: '/roles/tuckshopmanager/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'storekeeper') {
    return [
      { name: 'Overview', path: '/roles/storekeeper' },
      { name: 'Receiving', path: '/roles/storekeeper/receiving' },
      { name: 'Requisitions', path: '/roles/storekeeper/requisitions' },
      { name: 'Inventory', path: '/roles/storekeeper/inventory' },
      { name: 'Audits', path: '/roles/storekeeper/audits' },
      { name: 'Reports', path: '/roles/storekeeper/reports' },
      { name: 'Settings', path: '/roles/storekeeper/settings' },
      { name: 'Payslip', path: '/roles/storekeeper/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'driver') {
    return [
      { name: 'My School Runs', path: '/roles/driver' },
    ];
  }

  if (roleKey === 'transport') {
    return [
      { name: 'Overview', path: '/roles/transport' },
      { name: 'Admissions', path: '/roles/transport/admissions' },
      { name: 'Routes', path: '/roles/transport/routes' },
      { name: 'Attendance', path: '/roles/transport/attendance' },
      { name: 'Fleet', path: '/roles/transport/fleet' },
      { name: 'Incidents', path: '/roles/transport/incidents' },
      { name: 'Reports', path: '/roles/transport/reports' },
      { name: 'Settings', path: '/roles/transport/settings' },
      { name: 'Payslip', path: '/roles/transport/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'hostel') {
    return [
      { name: 'Overview', path: '/roles/hostel' },
      { name: 'Admissions', path: '/roles/hostel/admissions' },
      { name: 'Hostel & Boarders', path: '/roles/hostel/hostel' },
      { name: 'Welfare', path: '/roles/hostel/welfare' },
      { name: 'Incidents', path: '/roles/hostel/incidents' },
      { name: 'Reports', path: '/roles/hostel/reports' },
      { name: 'Settings', path: '/roles/hostel/settings' },
      { name: 'Payslip', path: '/roles/hostel/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'cafeteria') {
    return [
      { name: 'Overview', path: '/roles/cafeteria' },
      { name: 'Canteen', path: '/roles/cafeteria/canteen' },
      { name: 'Student Wallets', path: '/roles/cafeteria/wallet' },
      { name: 'Menu', path: '/roles/cafeteria/menu' },
      { name: 'Service', path: '/roles/cafeteria/service' },
      { name: 'Inventory', path: '/roles/cafeteria/inventory' },
      { name: 'Hygiene', path: '/roles/cafeteria/hygiene' },
      { name: 'Reports', path: '/roles/cafeteria/reports' },
      { name: 'Settings', path: '/roles/cafeteria/settings' },
      { name: 'Payslip', path: '/roles/cafeteria/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'clinic') {
    return [
      { name: 'Overview', path: '/roles/clinic' },
      { name: 'Admissions', path: '/roles/clinic/admissions' },
      { name: 'Patients', path: '/roles/clinic/patients' },
      { name: 'Visits', path: '/roles/clinic/visits' },
      { name: 'Medication', path: '/roles/clinic/medication' },
      { name: 'Emergencies', path: '/roles/clinic/emergencies' },
      { name: 'Reports', path: '/roles/clinic/reports' },
      { name: 'Settings', path: '/roles/clinic/settings' },
      { name: 'Payslip', path: '/roles/clinic/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'ict') {
    return [
      { name: 'Overview', path: `/roles/${roleKey}` },
      { name: 'Results', path: `/roles/${roleKey}/results` },
      { name: 'Championships', path: `/roles/${roleKey}/championships` },
      { name: 'Birthdays', path: `/roles/${roleKey}/birthdays` },
      { name: 'Clubs', path: `/roles/${roleKey}/clubs` },
      { name: 'People', path: `/roles/${roleKey}/people` },
      { name: 'Official Documents', path: `/roles/${roleKey}/documents` },
      { name: 'Classes & Subjects', path: `/roles/${roleKey}/classes` },
      { name: 'Setup Centre', path: `/roles/${roleKey}/setup` },
      { name: 'Support Tickets', path: `/roles/${roleKey}/helpdesk` },
      { name: 'Systems', path: `/roles/${roleKey}/systems` },
      { name: 'Access', path: `/roles/${roleKey}/access` },
      { name: 'Assets', path: `/roles/${roleKey}/assets` },
      { name: 'Reports', path: `/roles/${roleKey}/reports` },
      { name: 'Settings', path: `/roles/${roleKey}/settings` },
      { name: 'Payslip', path: `/roles/${roleKey}/payslip` },
      libEntry,
    ];
  }

  if (roleKey === 'classteacher') {
    return [
      { name: 'Overview', path: '/roles/classteacher' },
      { name: 'Results', path: '/roles/classteacher/results' },
      { name: 'Championships', path: '/roles/classteacher/championships' },
      { name: 'Birthdays', path: '/roles/classteacher/birthdays' },
      { name: 'Clubs', path: '/roles/classteacher/clubs' },
      { name: 'Attendance', path: '/roles/classteacher/attendance' },
      { name: 'Behavior', path: '/roles/classteacher/behavior' },
      { name: 'Assignments', path: '/roles/classteacher/assignments' },
      { name: 'Messaging', path: '/roles/classteacher/messaging' },
      { name: 'Reports', path: '/roles/classteacher/reports' },
      { name: 'Settings', path: '/roles/classteacher/settings' },
      { name: 'Payslip', path: '/roles/classteacher/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'hod') {
    return [
      { name: 'Overview', path: '/roles/hod' },
      { name: 'Lesson Plans', path: '/roles/hod/lessons' },
      { name: 'Assessments', path: '/roles/hod/assessments' },
      { name: 'Teachers', path: '/roles/hod/teachers' },
      { name: 'Analytics', path: '/roles/hod/analytics' },
      { name: 'Reports', path: '/roles/hod/reports' },
      { name: 'Settings', path: '/roles/hod/settings' },
      { name: 'Payslip', path: '/roles/hod/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'hodassistant') {
    return [
      { name: 'Overview', path: '/roles/hodassistant' },
      { name: 'Coordination', path: '/roles/hodassistant/coordination' },
      { name: 'Quality', path: '/roles/hodassistant/quality' },
      { name: 'Communication', path: '/roles/hodassistant/communication' },
      { name: 'Reports', path: '/roles/hodassistant/reports' },
      { name: 'Settings', path: '/roles/hodassistant/settings' },
      { name: 'Payslip', path: '/roles/hodassistant/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'principal') {
    return [
      { name: 'Overview', path: '/roles/principal' },
      { name: 'Results & Academics', path: '/roles/principal/academics' },
      { name: 'Discipline', path: '/roles/principal/discipline' },
      { name: 'Staff', path: '/roles/principal/staff' },
      { name: 'Submissions & Compliance', path: '/roles/principal/compliance' },
      { name: 'My Staff File', path: '/roles/principal/staff/me' },
      { name: 'Messaging', path: '/roles/principal/messaging' },
      { name: 'Reports', path: '/roles/principal/reports' },
      { name: 'Settings', path: '/roles/principal/settings' },
      { name: 'Payslip', path: '/roles/principal/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'viceprincipal') {
    return [
      { name: 'Overview', path: '/roles/viceprincipal' },
      { name: 'Results & Academics', path: '/roles/viceprincipal/academics' },
      { name: 'Discipline', path: '/roles/viceprincipal/discipline' },
      { name: 'Staff', path: '/roles/viceprincipal/staff' },
      { name: 'Submissions & Compliance', path: '/roles/viceprincipal/compliance' },
      { name: 'Messaging', path: '/roles/viceprincipal/messaging' },
      { name: 'Reports', path: '/roles/viceprincipal/reports' },
      { name: 'Settings', path: '/roles/viceprincipal/settings' },
      { name: 'Payslip', path: '/roles/viceprincipal/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'caregiver') {
    return [
      { name: 'Overview', path: '/roles/caregiver' },
      { name: 'My Classes', path: '/roles/caregiver/classes' },
      { name: 'Welfare', path: '/roles/caregiver/welfare' },
      { name: 'Messaging', path: '/roles/caregiver/messaging' },
      { name: 'Settings', path: '/roles/caregiver/settings' },
      libEntry,
    ];
  }

  if (roleKey === 'headteacher') {
    return [
      { name: 'Overview', path: '/roles/headteacher' },
      { name: 'Classes', path: '/roles/headteacher/classes' },
      { name: 'Staff', path: '/roles/headteacher/staff' },
      { name: 'Submissions & Compliance', path: '/roles/headteacher/compliance' },
      { name: 'My Staff File', path: '/roles/headteacher/staff/me' },
      { name: 'Welfare', path: '/roles/headteacher/welfare' },
      { name: 'Reports', path: '/roles/headteacher/reports' },
      { name: 'Settings', path: '/roles/headteacher/settings' },
      { name: 'Payslip', path: '/roles/headteacher/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'nurseryhead') {
    return [
      { name: 'Overview', path: '/roles/nurseryhead' },
      { name: 'Classes', path: '/roles/nurseryhead/classes' },
      { name: 'Submissions & Compliance', path: '/roles/nurseryhead/compliance' },
      { name: 'My Staff File', path: '/roles/nurseryhead/staff/me' },
      { name: 'Welfare', path: '/roles/nurseryhead/welfare' },
      { name: 'Communication', path: '/roles/nurseryhead/communication' },
      { name: 'Reports', path: '/roles/nurseryhead/reports' },
      { name: 'Settings', path: '/roles/nurseryhead/settings' },
      { name: 'Payslip', path: '/roles/nurseryhead/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'examofficer') {
    return [
      { name: 'Overview', path: '/roles/examofficer' },
      { name: 'Timetable', path: '/roles/examofficer/timetable' },
      { name: 'Question Bank', path: '/roles/examofficer/questionbank' },
      { name: 'Invigilation', path: '/roles/examofficer/invigilation' },
      { name: 'Integrity', path: '/roles/examofficer/integrity' },
      { name: 'Reports', path: '/roles/examofficer/reports' },
      { name: 'Settings', path: '/roles/examofficer/settings' },
      { name: 'Payslip', path: '/roles/examofficer/payslip' },
      libEntry,
    ];
  }

  if (roleKey === 'sportsmaster') {
    return [
      { name: 'Overview', path: '/roles/sportsmaster' },
      { name: 'Teams', path: '/roles/sportsmaster/teams' },
      { name: 'Training', path: '/roles/sportsmaster/training' },
      { name: 'Events', path: '/roles/sportsmaster/events' },
      { name: 'Welfare', path: '/roles/sportsmaster/welfare' },
      { name: 'Reports', path: '/roles/sportsmaster/reports' },
      { name: 'Settings', path: '/roles/sportsmaster/settings' },
      { name: 'Payslip', path: '/roles/sportsmaster/payslip' },
      libEntry,
    ];
  }

  // Ndovera's command centre, in groups (drawn as a dark, grouped sidebar).
  if (roleKey === 'ami') {
    return [
      { name: 'Dashboard', path: '/roles/ami', group: 'Main' },
      { name: 'Schools', path: '/roles/ami/tenants', group: 'Schools' },
      { name: 'Billing & Pricing', path: '/roles/ami/billing', group: 'Schools' },
      { name: 'School Closures', path: '/roles/ami/school-closures', group: 'Schools' },
      { name: 'Finance', path: '/roles/ami/finance', group: 'Money' },
      { name: 'Profit & Loss', path: '/roles/ami/profit-loss', group: 'Money' },
      { name: 'Shareholders', path: '/roles/ami/shareholders', group: 'Money' },
      { name: 'Growth Partners', path: '/roles/ami/growth-partners', group: 'Money' },
      { name: 'Country Prices', path: '/roles/ami/country-prices', group: 'Money' },
      { name: 'School Payments', path: '/roles/ami/school-payments', group: 'Money' },
      { name: 'Pass Codes', path: '/roles/ami/pass-codes', group: 'Money' },
      { name: 'School Outreach', path: '/roles/ami/outreach', group: 'Schools' },
      { name: 'Growth Centre', path: '/roles/ami/growth', group: 'Schools' },
      { name: 'Championships', path: '/roles/ami/championships', group: 'Content' },
      { name: 'Competitions', path: '/roles/ami/competitions', group: 'Content' },
      { name: 'Question Bank', path: '/roles/ami/question-bank', group: 'Content' },
      { name: 'Exam Requests', path: '/roles/ami/exam-requests', group: 'Content' },
      { name: 'Curriculum Library', path: '/roles/ami/curriculum', group: 'Content' },
      { name: 'Website', path: '/roles/ami/website', group: 'Content' },
      { name: 'Reviews & Home Schools', path: '/roles/ami/home-showcase', group: 'Content' },
      { name: 'Communications', path: '/roles/ami/communications', group: 'Content' },
      { name: 'Inbox', path: '/roles/ami/messaging', group: 'Platform' },
      { name: 'Security', path: '/roles/ami/security', group: 'Platform' },
      { name: 'Backups', path: '/roles/ami/backups', group: 'Platform' },
      { name: 'Policies', path: '/roles/ami/policies', group: 'Platform' },
      { name: 'Audits', path: '/roles/ami/audits', group: 'Platform' },
      { name: 'Reports', path: '/roles/ami/reports', group: 'Platform' },
      { name: 'Settings', path: '/roles/ami/settings', group: 'Platform' },
      { ...libEntry, group: 'Platform' },
    ];
  }

  // Shareholders read Ndovera's finances; nothing else.
  if (roleKey === 'shareholder') {
    return [
      { name: 'Finance', path: '/roles/shareholder', group: 'Ndovera' },
      { name: 'Profit & Loss', path: '/roles/shareholder/profit-loss', group: 'Ndovera' },
      { name: 'Shares & payouts', path: '/roles/shareholder/shares', group: 'Ndovera' },
    ];
  }

  return [
    { name: 'Overview', path: `/roles/${roleKey}` },
    { name: 'Settings', path: `/roles/${roleKey}/settings` },
    libEntry,
  ];
}

export default function Sidebar({ auth = null, mobileOpen = false, onClose = noop }) {
  const location = useLocation();
  const inRoleMode = location.pathname.startsWith('/roles/');
  const roleKey = inRoleMode ? location.pathname.split('/')[2] : null;
  const { featureFlags } = useFeatureFlags();
  const [tenantBranding, setTenantBranding] = useState(() => (
    auth?.user?.tenantId && auth?.user?.role !== 'ami' ? getTenantPwaInfo() : null
  ));
  const sidebarItemsRaw = inRoleMode && roleKey ? getRoleSidebarItems(roleKey) : defaultSidebarItems;
  const sidebarItemsWithAiAssistant = roleKey && staffAiEligibleRoles.has(roleKey) && !sidebarItemsRaw.some(item => item.path === `/roles/${roleKey}/ai-assistant`)
    ? (() => {
        const aiEntry = { name: 'Ndovera AI', path: `/roles/${roleKey}/ai-assistant` };
        const settingsIndex = sidebarItemsRaw.findIndex(item => String(item.path || '').endsWith('/settings'));
        const insertAt = settingsIndex >= 0 ? settingsIndex : sidebarItemsRaw.length;
        return [...sidebarItemsRaw.slice(0, insertAt), aiEntry, ...sidebarItemsRaw.slice(insertAt)];
      })()
    : sidebarItemsRaw;
  const newsroomEligibleRoles = new Set([
    'student',
    'parent',
    'teacher',
    'hos',
    'accountant',
    'bursar',
    'owner',
    'librarian',
    'sanitation',
    'tuckshopmanager',
    'storekeeper',
    'transport',
    'hostel',
    'cafeteria',
    'clinic',
    'ict',
    
    'classteacher',
    'hod',
    'hodassistant',
    'principal',
    'viceprincipal',
    'headteacher',
    'nurseryhead',
    'examofficer',
    'sportsmaster',
  ]);
  const sidebarItemsWithNewsroom = roleKey && newsroomEligibleRoles.has(roleKey) && !sidebarItemsWithAiAssistant.some(item => item.path === `/roles/${roleKey}/newsroom`)
    ? (() => {
        const newsroomEntry = { name: 'Newsroom', path: `/roles/${roleKey}/newsroom` };
        const settingsIndex = sidebarItemsWithAiAssistant.findIndex(item => String(item.path || '').endsWith('/settings'));
        const insertAt = settingsIndex >= 0 ? settingsIndex : sidebarItemsWithAiAssistant.length;
        return [...sidebarItemsWithAiAssistant.slice(0, insertAt), newsroomEntry, ...sidebarItemsWithAiAssistant.slice(insertAt)];
      })()
    : sidebarItemsWithAiAssistant;
  const adminEntry = { name: 'Library Admin', path: '/library/admin' };
  // Only library administrators may see Library Admin (removed from teachers / other staff).
  const adminRoles = new Set(['admin', 'librarian']);
  // Features the school has turned off (Settings → Features) leave every role's sidebar.
  const schoolModules = useSchoolModules(Boolean(roleKey) && !['ami', 'shareholder', 'growthpartner'].includes(roleKey));
  const offPaths = schoolModules?.offPaths || [];
  const sidebarItems = ((roleKey && adminRoles.has(roleKey)) ? [...sidebarItemsWithNewsroom, adminEntry] : sidebarItemsWithNewsroom)
    .filter(item => {
      const normalizedPath = String(item.path || '').toLowerCase();
      if (isPathOff(normalizedPath, offPaths)) return false;
      if (!featureFlags.aurasEnabled && normalizedPath.includes('/auras')) return false;
      if (!featureFlags.farmingModeEnabled && (normalizedPath.includes('/farming') || normalizedPath.includes('/cashout'))) return false;
      return true;
    });
  // Ndovera's own staff and shareholders get the command-centre look: a grouped sidebar, white in light mode, navy in dark.
  const commandTheme = roleKey === 'ami' || roleKey === 'shareholder';
  const schoolName = tenantBranding?.schoolName || auth?.user?.schoolName || auth?.user?.tenantName || 'NDOVERA';
  const schoolLogoUrl = tenantBranding?.logoUrl || auth?.user?.logoUrl || '';
  const tenantSubdomain = tenantBranding?.subdomain || auth?.user?.subdomain || '';
  const schoolWebsiteUrl = tenantSubdomain ? `https://${tenantSubdomain}.ndovera.com` : '';
  const [submitOpen, setSubmitOpen] = useState(false);
  // Search: any page or Settings section, by the words people use; a direct link to it.
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);
  const searchIndexEntries = useMemo(() => buildSearchIndex(roleKey, sidebarItems, HELP_ARTICLES), [roleKey, sidebarItems]);
  const results = useMemo(() => searchIndex(searchIndexEntries, query), [searchIndexEntries, query]);
  const openResult = entry => { setQuery(''); onClose(); navigate(entry.path); };
  useEffect(() => {
    // "/" anywhere (not while typing) jumps to the search box.
    const onKey = event => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = String(event.target?.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || event.target?.isContentEditable) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [collapsed, setCollapsed] = useState(() => {
    try { return window.localStorage.getItem('ndovera:sidebarCollapsed') === '1'; } catch { return false; }
  });
  const toggleCollapsed = () => setCollapsed((prev) => {
    const next = !prev;
    try { window.localStorage.setItem('ndovera:sidebarCollapsed', next ? '1' : '0'); } catch { /* ignore */ }
    return next;
  });

  useEffect(() => {
    if (!auth?.user?.tenantId || auth?.user?.role === 'ami') {
      setTenantBranding(null);
      return undefined;
    }

    const syncTenantBranding = () => {
      setTenantBranding(getTenantPwaInfo());
    };

    syncTenantBranding();
    window.addEventListener('storage', syncTenantBranding);
    window.addEventListener('ndovera:tenant-pwa-updated', syncTenantBranding);

    return () => {
      window.removeEventListener('storage', syncTenantBranding);
      window.removeEventListener('ndovera:tenant-pwa-updated', syncTenantBranding);
    };
  }, [auth?.user?.role, auth?.user?.tenantId]);

  useEffect(() => {
    onClose();
  }, [location.pathname, onClose]);

  // The menu in groups of like things; a group opens on a click and the one holding the
  // open page starts open. Which groups are open is remembered on this device.
  const sidebarGroups = useMemo(() => groupSidebarItems(sidebarItems), [sidebarItems]);
  const flatIndex = useMemo(() => new Map(sidebarItems.map((item, index) => [item.path, index])), [sidebarItems]);
  // Ami and shareholders: their own headings (item.group), each opening the same way.
  const commandGroups = useMemo(() => {
    const out = [];
    for (const item of sidebarItems) {
      const label = item.group || '';
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, key: `cmd-${label}`, items: [] });
      out[out.length - 1].items.push(item);
    }
    return out;
  }, [sidebarItems]);
  const activeGroup = commandTheme ? activeGroupKey(commandGroups, location.pathname) : activeGroupKey(sidebarGroups, location.pathname);
  const groupsKey = `ndovera.sidebar.open.${roleKey || 'default'}`;
  const [openGroups, setOpenGroups] = useState(() => {
    try { return new Set(JSON.parse(window.localStorage.getItem(groupsKey) || '[]')); } catch { return new Set(); }
  });
  const [closedActive, setClosedActive] = useState('');
  const isGroupOpen = key => openGroups.has(key) || (key === activeGroup && closedActive !== key);
  const toggleGroup = key => {
    const open = isGroupOpen(key);
    setOpenGroups(current => {
      const next = new Set(current);
      if (open) next.delete(key); else next.add(key);
      try { window.localStorage.setItem(groupsKey, JSON.stringify([...next])); } catch { /* private mode */ }
      return next;
    });
    setClosedActive(open && key === activeGroup ? key : '');
  };
  const renderSidebarItem = (item, index) => {
            const Icon = getSidebarIcon(item.name, item.path);
            const iconCls = 'h-5 w-5 shrink-0 transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-6';
            const rowBase = 'group flex items-center gap-3 px-5 py-2.5 rounded-2xl transition-all duration-200 hover:translate-x-1';
            return (
            <li key={item.path} className="motion-safe:opacity-0 motion-safe:animate-[sidebarItemIn_0.32s_ease-out_forwards]" style={{ animationDelay: `${Math.min(index * 28, 420)}ms` }}>
              {item.path === '#submit-work' ? (
                <button
                  type="button"
                  onClick={() => { onClose(); setSubmitOpen(true); }}
                  className={`${rowBase} w-full text-left font-semibold text-[#2447d8] dark:text-white dark:font-bold hover:bg-blue-50 dark:hover:bg-indigo-500/20`}
                >
                  <Icon className={iconCls} />
                  <span>{item.name}</span>
                </button>
              ) : item.path.includes('#') ? (
                <a
                  href={item.path}
                  onClick={onClose}
                  className={`${rowBase} text-slate-700 dark:text-white dark:font-bold hover:bg-emerald-50 hover:text-slate-900 dark:hover:bg-indigo-500/20 dark:hover:text-white${item.name === 'Overview' ? ' sidebar-overview' : ''}`}
                >
                  <Icon className={iconCls} />
                  <span>{item.name}</span>
                </a>
              ) : (
                <NavLink
                  to={item.path}
                  onClick={onClose}
                  className={({ isActive }) =>
                    isActive
                      ? `sidebar-item-active ${rowBase} font-semibold dark:font-bold dark:text-white${item.name === 'Overview' ? ' sidebar-overview' : ''}`
                      : `${rowBase} text-slate-700 dark:text-white dark:font-bold hover:bg-emerald-50 hover:text-slate-900 dark:hover:bg-indigo-500/20 dark:hover:text-white${item.name === 'Overview' ? ' sidebar-overview' : ''}`
                  }
                  end
                >
                  <Icon className={iconCls} />
                  <span>{item.name}</span>
                </NavLink>
              )}
            </li>
            );
  };

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[1.5px] transition-opacity duration-300 md:hidden ${
          mobileOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
        aria-hidden={!mobileOpen}
      />

      {collapsed ? (
        <button
          type="button"
          onClick={toggleCollapsed}
          className="hidden md:flex fixed left-0 top-24 z-50 items-center rounded-r-xl border border-l-0 border-slate-200/60 bg-white/90 p-2 text-slate-700 shadow-md transition-colors hover:bg-white dark:border-indigo-500/25 dark:bg-slate-900/90 dark:text-[#b5e3f4]"
          aria-label="Open sidebar"
          title="Open sidebar"
        >
          <ChevronDoubleRightIcon className="h-5 w-5" />
        </button>
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[84vw] overflow-y-auto border-r transform transition-all duration-300 md:static md:z-auto md:max-w-none md:translate-x-0 ${commandTheme ? 'border-slate-200 bg-white text-slate-700 dark:border-[#0a1a33] dark:bg-[#0b1f3a] dark:text-slate-200' : 'border-slate-200/60 dark:border-indigo-500/20 frost-panel dashboard-bg dark:bg-transparent'} ${
          collapsed ? 'md:w-0 md:min-w-0 md:overflow-hidden md:border-0 md:opacity-0 md:pointer-events-none' : 'md:w-64'
        } ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-hidden={!mobileOpen}
      >
        <div className="px-6 pt-[calc(1.5rem+var(--safe-top))] pb-[calc(1.5rem+var(--safe-bottom))]">
          <div className="mb-4 flex items-start justify-between gap-3">
            {commandTheme ? (
              <div className="flex items-center gap-3">
                <img src={`${process.env.PUBLIC_URL || ''}/apple-touch-icon.png`} alt="" className="h-11 w-11 rounded-xl bg-white p-1" />
                <div>
                  <p className="text-lg font-black tracking-tight text-[#0b1f3a] dark:text-white">NDOVERA</p>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#8a6a2f] dark:text-[#c9a96e]">{roleKey === 'shareholder' ? 'Shareholders' : 'Command Centre'}</p>
                </div>
              </div>
            ) : (() => {
              const brandInner = (
                <>
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200/60 bg-white/80 p-1.5 dark:border-indigo-500/25 dark:bg-slate-950/40">
                    {schoolLogoUrl ? (
                      <img src={schoolLogoUrl} alt={`${schoolName} logo`} className="h-full w-full animate-[spin_18s_linear_infinite] object-contain" />
                    ) : (
                      <span className="text-lg font-black text-indigo-700 dark:text-[#b5e3f4]">{String(schoolName).charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="font-black tracking-tighter text-xl text-indigo-700 dark:text-[#b5e3f4]">{schoolName}</div>
                </>
              );
              return schoolWebsiteUrl ? (
                <a href={schoolWebsiteUrl} target="_blank" rel="noopener noreferrer" title={`Visit ${schoolName} website`} className="flex items-center gap-3 transition-opacity hover:opacity-80">
                  {brandInner}
                </a>
              ) : (
                <div className="flex items-center gap-3">{brandInner}</div>
              );
            })()}
            <button
              type="button"
              onClick={toggleCollapsed}
              className="hidden md:flex glass-chip p-2 rounded-xl text-slate-700 dark:text-[#b5e3f4] hover:bg-white/70 dark:hover:bg-slate-700/60 transition-colors"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <ChevronDoubleLeftIcon className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="md:hidden glass-chip p-2 rounded-xl text-slate-700 dark:text-[#b5e3f4] hover:bg-white/70 dark:hover:bg-slate-700/60 transition-colors"
              aria-label="Close menu"
            >
              <XMarkIcon className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="px-4 pb-3">
          <label className={`flex items-center gap-2 rounded-2xl border px-3 py-2 focus-within:ring-2 focus-within:ring-indigo-400 ${commandTheme ? 'border-slate-200 bg-slate-50 dark:border-white/15 dark:bg-white/10' : 'border-slate-200/70 bg-white/80 dark:border-indigo-500/25 dark:bg-slate-950/40'}`}>
            <MagnifyingGlassIcon className={`h-4 w-4 shrink-0 ${commandTheme ? 'text-slate-600 dark:text-slate-300' : 'text-slate-500 dark:text-slate-300'}`} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && results[0]) { event.preventDefault(); openResult(results[0]); }
                if (event.key === 'Escape') { setQuery(''); event.currentTarget.blur(); }
              }}
              placeholder="Search… (press /)"
              aria-label="Search the app"
              className={`w-full bg-transparent text-sm outline-none ${commandTheme ? 'text-slate-900 placeholder:text-slate-500 dark:text-white dark:placeholder:text-slate-400' : 'text-slate-800 placeholder:text-slate-400 dark:text-white'}`}
            />
          </label>
        </div>
        {query.trim() ? (
          <div className="px-3 pb-4" role="region" aria-label="Search results">
            {results.length ? (
              <ul className="space-y-1">
                {results.map(entry => (
                  <li key={entry.path}>
                    <button type="button" onClick={() => openResult(entry)} className={`w-full rounded-2xl px-3 py-2 text-left transition ${commandTheme ? 'hover:bg-slate-100 dark:hover:bg-white/10' : 'hover:bg-emerald-50 dark:hover:bg-indigo-500/20'}`}>
                      <span className={`block text-sm font-semibold ${commandTheme ? 'text-slate-900 dark:text-white' : 'text-slate-800 dark:text-white'}`}>{entry.name}</span>
                      <span className={`block text-[11px] ${commandTheme ? 'text-slate-600 dark:text-slate-300' : 'text-slate-600 dark:text-slate-400'}`}>{entry.section}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className={`px-3 text-sm ${commandTheme ? 'text-slate-600 dark:text-slate-300' : 'text-slate-600 dark:text-slate-300'}`}>Nothing found for “{query}”. Try another word — e.g. fees, receipt, class, results.</p>}
          </div>
        ) : (
        commandTheme ? (
          <nav className="pb-6" aria-label="Command centre">
            {commandGroups.map(group => {
              const open = !group.label || isGroupOpen(`cmd-${group.label}`);
              return (
                <React.Fragment key={group.label || 'top'}>
                  {group.label ? (
                    <button type="button" onClick={() => toggleGroup(`cmd-${group.label}`)} aria-expanded={open} className="mt-2 flex w-full items-center gap-2 px-6 pb-1 pt-2 text-left text-[10px] font-bold uppercase tracking-[0.22em] text-[#8a6a2f] hover:underline dark:text-[#c9a96e]">
                      <span className="flex-1">{group.label}</span>
                      <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                  ) : null}
                  {open ? group.items.map(item => {
                    const Icon = getSidebarIcon(item.name, item.path);
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        onClick={onClose}
                        end
                        className={({ isActive }) => `mx-3 flex items-center gap-3 rounded-lg border-l-4 px-3 py-2 text-sm font-semibold transition-colors ${isActive ? 'border-[#c9a96e] bg-[#0b1f3a]/5 text-[#0b1f3a] dark:bg-white/10 dark:text-white' : 'border-transparent text-slate-700 hover:bg-slate-100 hover:text-[#0b1f3a] dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white'}`}
                      >
                        <Icon className="h-5 w-5 shrink-0" />
                        <span>{item.name}</span>
                      </NavLink>
                    );
                  }) : null}
                </React.Fragment>
              );
            })}
          </nav>
        ) : (
        <ul className="pb-4">
          {sidebarGroups.map(group => (group.key === 'top' || group.items.length === 1 ? group.items.map(item => renderSidebarItem(item, flatIndex.get(item.path) || 0)) : (
            <li key={`group-${group.key}`}>
              <button
                type="button"
                onClick={() => toggleGroup(group.key)}
                aria-expanded={isGroupOpen(group.key)}
                className="group flex w-full items-center gap-3 rounded-2xl px-5 py-2.5 text-left text-sm font-bold text-slate-700 transition hover:bg-emerald-50 hover:text-slate-900 dark:text-white dark:hover:bg-indigo-500/20"
              >
                <span className="flex-1">{group.label}</span>
                <span className="rounded-full bg-slate-100 px-2 text-[11px] font-bold text-slate-700 dark:bg-white/10 dark:text-slate-200">{group.items.length}</span>
                <ChevronDownIcon className={`h-4 w-4 shrink-0 transition-transform ${isGroupOpen(group.key) ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              {isGroupOpen(group.key) ? (
                <ul className="ml-4 border-l border-slate-200 pl-1 dark:border-white/10">
                  {group.items.map(item => renderSidebarItem(item, flatIndex.get(item.path) || 0))}
                </ul>
              ) : null}
            </li>
          )))}
        </ul>
        ))}
      </aside>

      {submitOpen ? (
        <div className="fixed inset-0 z-[120] flex items-end justify-center overflow-y-auto bg-slate-950/60 backdrop-blur-sm p-0 sm:items-center sm:p-4" onClick={() => setSubmitOpen(false)} role="presentation">
          <div className="w-full max-w-lg pb-[var(--safe-bottom)] sm:pb-0" onClick={event => event.stopPropagation()}>
            <div className="mb-2 flex justify-end">
              <button type="button" onClick={() => setSubmitOpen(false)} className="rounded-full bg-white/90 p-2 text-[#191970] shadow">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <StaffSubmissionPanel role={roleKey} />
          </div>
        </div>
      ) : null}
    </>
  );
}
