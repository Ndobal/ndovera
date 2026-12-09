/**
 * Step-by-step guides for Ndovera's real pages: each names the menu item to open, the buttons
 * on it, and what happens next. `page` is the menu path after /roles/<role>/ (per role where it
 * differs), so the Help Centre can open the page directly. `tips` answer the usual problems.
 * No tenant data lives here.
 */
const OWNER_HOS = ['owner', 'hos'];
const FEE_PEOPLE = ['owner', 'hos', 'accountant'];
const STAFF = ['owner', 'hos', 'teacher'];
const EVERYONE = ['student', 'parent', 'teacher', 'hos', 'accountant', 'owner'];

export const FEATURE_GUIDES = [
  // ── Getting started ──────────────────────────────────────────────────────
  {
    id: 'setup-school', title: 'Set up a new school, step by step', roles: OWNER_HOS, category: 'Getting started', page: 'setup',
    keywords: 'start setup centre onboarding first time new school begin configure checklist',
    steps: [
      'Open Setup Centre in the menu. It lists what is done and what is left, in order.',
      'Settings › Sessions & Terms: create this academic session and open the current term. Fees, results and attendance all work per term.',
      'Settings › Class Levels, then Settings › Classes: add each class (and arm) and choose its class teacher.',
      'Settings › Subjects: add the subjects each class takes and the teacher of each.',
      'People: add or import your staff, students and parents (see "Add or import people").',
      'Settings › Class Register: place every student in a class. Students without a class get no class fees, results or timetable.',
      'Finance: set this term’s fees and publish them, so every student gets a fee account.',
    ],
    tips: ['Do the steps in this order: classes before students, students before fees.', 'School Branding (logo and colours) and Website can be done any time.'],
  },
  {
    id: 'add-people', title: 'Add or import students, staff and parents', roles: OWNER_HOS, category: 'People', page: 'people',
    keywords: 'add person import upload excel csv spreadsheet students staff parents teachers new user account create bulk',
    steps: [
      'Open People in the menu.',
      'To add one person: press the + button, enter the name, role and email or phone, and save. If you leave the password blank, the default is abcABC@123 and they must change it at first sign-in.',
      'To add many: use the import on the People page and upload your spreadsheet (one row per person). People are added a few at a time; keep the page open until it finishes.',
      'Parents can sign in with their phone number; enter it on the parent’s record.',
      'Students: after importing, put each one in a class under Settings › Class Register.',
    ],
    tips: ['Use each person’s own email or phone. Two people cannot share one sign-in.', 'If a name already exists, check before adding again: the same student added twice gets two fee accounts.'],
  },
  {
    id: 'roles', title: 'Give someone a role (or more than one)', roles: OWNER_HOS, category: 'People', page: 'people',
    keywords: 'role roles permission permissions access assign make admin accountant hos head of school class teacher librarian chef tuck shop manager change role',
    steps: [
      'Open People and find the person (search by name).',
      'On their card, add a role from the role list. A person can hold several roles, for example Teacher and Class Teacher.',
      'Save. They switch between their roles from the role switcher at the top of their dashboard.',
    ],
    tips: ['Only the Owner can appoint the Head of School or close the school.', 'The canteen is run by the Tuck Shop Manager and the Chef (Cafeteria) role.'],
  },
  {
    id: 'turn-off-person', title: 'Turn off a student who left (and bring them back)', roles: OWNER_HOS, category: 'People', page: 'people',
    keywords: 'deactivate turn off remove student left withdrawn did not resume past students restore inactive delete',
    steps: [
      'Open People and find the student.',
      'Press Off on their card and confirm. They move to Past Students and can no longer sign in.',
      'Their results, payments and records are kept. To bring them back, open the Past Students tab and restore them.',
      'Their parents can be turned off too: open the Link tab, choose the parents and turn them off with a reason.',
    ],
    tips: ['A turned-off student is not billed and does not count towards Ndovera’s per-student fee.'],
  },
  {
    id: 'link-parents', title: 'Link parents to their children (and siblings)', roles: OWNER_HOS, category: 'People', page: 'people',
    keywords: 'link parent child children siblings brother sister family families guardian connect same parent',
    steps: [
      'Open People, then the Link tab.',
      'Choose Link by child, pick the child, and tick their parent(s). Or choose Link by parent and tick all of that parent’s children.',
      'For siblings, link each child to the same parent account, so the parent sees all of them under one sign-in.',
      'The Families tab (Family Table) shows each family together, which is useful for family discounts.',
    ],
    tips: ['If a parent was imported twice, link the children to one account and turn the other off.'],
  },
  {
    id: 'class-teacher', title: 'Assign class teachers and subject teachers', roles: OWNER_HOS, category: 'Classes', page: 'settings?tab=Classes',
    keywords: 'class teacher assign teacher subject teacher co-teacher form teacher class assignment arm',
    steps: [
      'Open Settings › Classes and choose the class teacher for each class. Settings › Sessions & Terms also lists every teaching assignment for the session (class teacher, subject teacher, co-teacher).',
      'Open Settings › Subjects to choose who teaches each subject in each class.',
      'Teachers see their classes in Classroom straight away.',
    ],
    tips: ['A new session keeps last session’s assignments; change only what changed.'],
  },
  {
    id: 'place-students', title: 'Put students in classes (and move them)', roles: OWNER_HOS, category: 'Classes', page: 'settings?tab=Class%20Register',
    keywords: 'class register unplaced students without class no class place move student change class transfer',
    steps: [
      'Open Settings › Class Register. Students with no class are listed first.',
      'Choose the class for each student (or several at once) and save.',
      'If a student moves class mid-term, their fee account shows "moved class". On Finance, press Charge their new class fees (or Keep what they were billed).',
    ],
  },
  {
    id: 'new-term', title: 'Start a new term or session', roles: OWNER_HOS, category: 'Classes', page: 'settings?tab=Sessions%20%26%20Terms',
    keywords: 'new term new session open term next term promotion promote end of year session terms calendar',
    steps: [
      'Open Settings › Sessions & Terms and open the new term (or create the new session first).',
      'At the end of the year, use Settings › Promotion to move students to their next class.',
      'Open Finance: press "Same as last term: open every account now" to reuse last term’s fees in one press, or Reuse … and change some first.',
      'Teachers’ classes and subjects carry over; change only what changed.',
    ],
  },

  // ── Money ────────────────────────────────────────────────────────────────
  {
    id: 'set-fees', title: 'Set this term’s fees and open every student’s fee account', roles: FEE_PEOPLE, category: 'Fees', page: { owner: 'finance', hos: 'finance', accountant: 'fees' },
    keywords: 'set fees fee setup publish fees class fees tuition fee account open accounts reuse last term carry forward term fees',
    steps: [
      'Open Finance (Owner, Head of School) or Fees (Accountant).',
      'Quickest: press "Same as … : open every account now". Last term’s fees become this term’s and every student gets an account at their class fees.',
      'To change amounts first: press Reuse … and change some first (or Start New). Enter each class’s fees in the table, then Review & publish.',
      'Publishing creates or updates every student’s account. A draft changes nobody’s account.',
      'Change a fee later with Set Up / Edit Fees; changes to students already billed ask you first.',
    ],
    tips: ['Students who join later get their account automatically at their class fees.', 'If students "have no fee account", the dashboard says why: no class (press Put them in classes) or their class has no fees (press Set fees for these classes).'],
  },
  {
    id: 'record-payment', title: 'Record a fee payment and give a receipt', roles: FEE_PEOPLE, category: 'Fees', page: { owner: 'finance', hos: 'finance', accountant: 'fees' },
    keywords: 'record payment pay paid cash transfer pos receipt print share whatsapp part payment installment balance',
    steps: [
      'Open Finance (or Fees) and press Record Payment.',
      'Find the student, enter the amount, the method (cash, transfer, POS) and the date, and save.',
      'The receipt is issued at once. Print it, download it, or share it to the parent by WhatsApp.',
      'Part payments are fine: the oldest debt is paid first and the balance is shown.',
      'A payment recorded by mistake can be reversed with a reason; the original stays in the history.',
    ],
  },
  {
    id: 'owing', title: 'See who owes and send fee reminders', roles: FEE_PEOPLE, category: 'Fees', page: { owner: 'finance', hos: 'finance', accountant: 'fees' },
    keywords: 'owing debtors debt balance outstanding reminder remind parents unpaid list defaulters report by class',
    steps: [
      'Open Finance (or Fees) › Student Accounts and filter by Owing.',
      'Reports shows owing by class; download or print the list.',
      'Select students and send reminders to their parents (in-app, and SMS or WhatsApp where the school has them switched on).',
    ],
  },
  {
    id: 'parent-fees', title: 'See your child’s fees and receipts', roles: ['parent'], category: 'Fees', page: 'fees',
    keywords: 'fees receipts balance pay school fees owing how much paid my child',
    steps: [
      'Open Fees & Receipts.',
      'Each child’s term fee, what is paid and the balance are shown, with every receipt.',
      'If you paid by transfer and it is not shown, tell the school with the payment date and reference. Do not pay twice.',
    ],
  },
  {
    id: 'pay-ndovera', title: 'Pay Ndovera’s invoice (and tell us about a transfer)', roles: ['owner'], category: 'Fees', page: 'finance',
    keywords: 'ndovera invoice pay subscription per student bill bank transfer already paid tell us account details receipt',
    steps: [
      'Open the invoice link Ndovera sends by email (also shown in your dashboard).',
      'Pay online, or by bank transfer to the account shown on the invoice.',
      'After a transfer, fill in "Already paid? Tell us" (amount, date, the name it was paid in, reference).',
      'Ndovera confirms it when the money arrives and emails your receipt. Part payments are fine.',
    ],
  },
  {
    id: 'payroll', title: 'Run payroll and release payslips', roles: FEE_PEOPLE, category: 'Staff pay', page: 'payroll',
    keywords: 'payroll salary salaries wages payslip pay staff deductions allowances release month',
    steps: [
      'Open Payroll and choose the month.',
      'Check each staff member’s pay, allowances and deductions.',
      'Release the payslips. Staff see them under Payslip.',
    ],
  },
  {
    id: 'canteen', title: 'Run the canteen: sell, stock and allowances', roles: ['owner', 'hos', 'parent', 'student', 'teacher'], category: 'Canteen', page: 'canteen',
    keywords: 'canteen tuck shop sell sale stock products expiry write off allowance weekly limit food snacks chef',
    steps: [
      'Open Canteen. The Tuck Shop Manager and the Chef run it (the Owner and Head of School can too).',
      'Sell: tap + on each item, choose how it was paid, and press Record sale. A sale can be undone the same day, with a reason.',
      'Products & stock: add products with their price, record each delivery (quantity, cost, expiry date), and write off expired or damaged stock.',
      'Parents set each child’s weekly allowance on their Canteen page; purchases on the allowance are paid to the school later, and the canteen records those payments under Allowance accounts.',
      'Report shows takings, profit and best sellers for any dates.',
    ],
  },

  // ── Results and attendance ───────────────────────────────────────────────
  {
    id: 'enter-scores', title: 'Enter C.A. and exam scores', roles: STAFF, category: 'Results', page: { teacher: 'scores', owner: 'academics', hos: 'academics' },
    keywords: 'scores ca continuous assessment exam score sheet enter marks subject scores offline ca hand in submit does not take subject remove student from subject not offering subject put back',
    steps: [
      'Teachers: open Subject Scores, choose the class and subject, and enter each student’s scores. They save as you go (Offline CA works without internet and sends when you are back online).',
      'When a subject is complete (every C.A. and exam entered; type 0 for a real 0), submit it to the class teacher.',
      'The class teacher submits the whole class once every subject is in. An empty C.A. or exam box stops Submit.',
    ],
    tips: ['A student who does not take a subject: press ✕ Doesn’t take this subject under the subject on their score sheet. It comes off their sheet and result, nobody is asked for that score, and any score typed is kept. "Put back" under the table undoes it. The subject’s teacher, the class teacher, ICT, HoS or Owner can do it.', 'Submitted by mistake? The class teacher opens the class and presses ↩ Take back submission to correct; the HoS or Owner can also send it back.', 'The C.A. score sheet is the only source of results: change a score there, not on the report card.', 'Scores are never cut down automatically; a score above the maximum is shown so you can correct it.'],
  },
  {
    id: 'result-attendance', title: 'Enter attendance on report cards', roles: STAFF, category: 'Results', page: { teacher: 'class-report', owner: 'academics', hos: 'academics' },
    keywords: 'attendance report card times school opened times present times absent percentage days present',
    steps: [
      'Open the student’s result (Class Report for class teachers).',
      'Enter Times school opened, Times present and Times absent. Type any two; the third is worked out.',
      'The attendance percentage is Times present ÷ Times school opened × 100, and it prints on the report card.',
    ],
    tips: ['If the numbers do not add up (present more than opened), no percentage is saved until they are corrected.'],
  },
  {
    id: 'result-comments', title: 'Write report-card comments with the comment helpers', roles: STAFF, category: 'Results', page: { teacher: 'scores', owner: 'academics', hos: 'academics' },
    keywords: 'comment remark teacher remark principal remark head comment hos comment report card comment suggestion comment bank find a suitable comment browse comments',
    steps: [
      'Class teachers: on the C.A. score sheet, open a student’s Behaviour & remarks and press Find a suitable comment under Teacher Remark.',
      'Choose everything that describes the learner (behaviour, attitude, participation, relationships, discipline, improvement). Strengths and areas to improve can be chosen together. The closest of 100 comments come up, best first; or use Browse comments to search them all.',
      'Press Use this comment, change any word in the box, and save as usual.',
      'HoS, Owner, Head Teacher or Principal: the Head’s comment box on each student shows the average, last term’s average (when it is on Ndovera), subjects below the pass mark and suggested comments from 50. Use one, edit it and press Save head’s comment. This works after the class is handed in, until the results are published.',
    ],
    tips: ['No AI is used and nothing is charged: the matching is done on your device from the results already on the sheet.', 'No performance comment is suggested while a subject still has no score.', 'Change which average counts as Outstanding, Excellent… and the pass mark in Result settings › Head’s comment bands.', 'A head’s comment is kept when a teacher saves the sheet later.'],
  },
  {
    id: 'publish-results', title: 'Approve, publish and print results', roles: OWNER_HOS, category: 'Results', page: 'academics',
    keywords: 'publish results approve report cards print pdf zip download release results parents see results send back return reopen correct mistake owner hos',
    steps: [
      'Once class teachers submit their classes, open Results & Academics. Each class shows “Submitted — awaiting approval”; open it to check the scores.',
      'Check and approve each class, then press Publish for the approved ones. Parents and students see results only after publishing.',
      'Print report cards or download a ZIP with one PDF per student.',
    ],
    tips: ['To return a class for corrections, open it and press ↩ Send back to teachers to correct: it becomes a draft again and the class teacher submits it again.', 'To return one subject, open the class’s last step (Submit) and press Return on that subject, with a note for its teacher.', 'Results are held when Ndovera’s invoice for the term is unpaid; paying releases them.'],
  },
  {
    id: 'mark-attendance', title: 'Mark the daily register', roles: STAFF, category: 'Attendance', page: 'attendance',
    keywords: 'attendance register mark present absent late daily roll call class register morning afternoon half day hospital left early',
    steps: [
      'Open Attendance › Mark Students and choose your class and the date. Every learner in the class is listed.',
      'Mark each learner for the Morning and the Afternoon (Present or Absent). ✓ Both or ✗ Both marks the whole day at once; a learner at the hospital in the morning is Absent in the morning and Present in the afternoon.',
      'Give the reason for any absence, morning or afternoon.',
      'Press Record Student Attendance. Nothing is recorded while any learner (or half of a day) is left unmarked; the rows to fix are shown in red.',
    ],
    tips: ['Morning and afternoon count 1 each on the report card: a full day is 2 and a full week present is 10.', 'Opening a day already marked shows its marks; recording again replaces them.'],
  },
  {
    id: 'see-results', title: 'See results and report cards', roles: ['student', 'parent'], category: 'Results', page: 'results',
    keywords: 'results report card grades scores position term result my result child result',
    steps: [
      'Open Results and choose the session and term.',
      'If nothing shows, the school has not published that term’s results yet.',
    ],
  },

  // ── Teaching ─────────────────────────────────────────────────────────────
  {
    id: 'classroom', title: 'Post materials, assignments and lesson notes', roles: ['teacher', 'owner', 'hos'], category: 'Teaching', page: 'classroom',
    keywords: 'classroom post material notes upload assignment homework lesson notes topic stream curriculum import topics',
    steps: [
      'Open Classroom and choose the class and subject.',
      'Post notes or upload a file under Materials; set homework under Assignments with a due date.',
      'Students see them at once; they can submit assignments and read materials offline.',
      'To fill your topics for the term, import them from the curriculum library (they arrive as drafts for you to check).',
    ],
  },
  {
    id: 'student-work', title: 'Do assignments and practice', roles: ['student'], category: 'Learning', page: 'assignments',
    keywords: 'assignment homework submit practice questions waec neco jamb exam prep offline',
    steps: [
      'Open Assignments, choose one, do it and press submit. It works offline and sends when you are back online.',
      'Open Practice to practise past-question style questions. One subject is free each term; others open with a practice pass.',
    ],
  },
  {
    id: 'timetable', title: 'Build and read the timetable', roles: ['owner', 'hos', 'teacher', 'student', 'parent'], category: 'Teaching', page: 'timetable',
    keywords: 'timetable periods schedule lessons time table',
    steps: ['Open Timetable. The school builds it from classes, subjects and teachers; teachers, students and parents see their own week.'],
  },

  // ── School life ──────────────────────────────────────────────────────────
  {
    id: 'meetings', title: 'Book and hold parent–teacher meetings', roles: ['parent', 'teacher', 'owner', 'hos'], category: 'School life', page: 'meetings',
    keywords: 'meeting meetings pta appointment book slot parent teacher conference',
    steps: [
      'Teachers: open Parent Meetings and offer the times you are free.',
      'Parents: open Teacher Meetings, choose a teacher of your child and book a time.',
      'The teacher accepts, proposes another time or declines. Both are reminded on the morning of the meeting.',
      'Afterwards the teacher records whether it happened, the outcome and any follow-ups.',
    ],
  },
  {
    id: 'events', title: 'Plan an event and register for it', roles: ['parent', 'student', 'teacher', 'owner', 'hos'], category: 'School life', page: 'school-events',
    keywords: 'event events excursion sports day register child plan budget attendance calendar',
    steps: [
      'The school adds the event in School Calendar, then opens School Events › Plan and run to set registration, places and a closing date.',
      'Parents open School Events and press Register my child.',
      'On the day, mark who came. Record the budget and spending as you go, for the report afterwards.',
    ],
  },
  {
    id: 'clubs', title: 'Run a club', roles: ['owner', 'hos', 'teacher', 'student'], category: 'School life', page: 'clubs',
    keywords: 'club clubs society patron members join quiz',
    steps: ['Open Clubs. The school creates a club and names its patron; the patron adds members and runs its activities and quizzes.'],
  },
  {
    id: 'messages-staff', title: 'Message parents, staff or students', roles: EVERYONE, category: 'Messages', page: 'messaging',
    keywords: 'message chat inbox send message contact teacher contact parent conversation',
    steps: [
      'Open Messaging and start a conversation, or open one from the list.',
      'Parents and teachers can message each other about a child; keep private details to the people who need them.',
    ],
  },
  {
    id: 'parent-notifications', title: 'Send parents an SMS or WhatsApp notice', roles: ['owner', 'hos', 'teacher', 'accountant'], category: 'Messages', page: { owner: 'communications', hos: 'communications', accountant: 'communications', teacher: 'notifications' },
    keywords: 'sms whatsapp notice parents broadcast bulk message alert reminder notification',
    steps: [
      'Open Parent Notifications and choose who to reach (a class, or the whole school).',
      'Write the message and send. Parents also see it in the app.',
    ],
    tips: ['SMS and WhatsApp work once the school has them switched on; until then, notices go in-app only.'],
  },
];

/** The menu path of a guide for a role (or ''), e.g. 'finance' → /roles/owner/finance. */
export function guidePath(guide, role) {
  const page = typeof guide?.page === 'string' ? guide.page : guide?.page?.[role];
  return page ? `/roles/${role}/${page}` : '';
}
