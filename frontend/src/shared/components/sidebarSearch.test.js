import { buildSearchIndex, searchIndex } from './sidebarSearch';

const OWNER = [
  { name: 'Overview', path: '/roles/owner' },
  { name: 'People', path: '/roles/owner/people' },
  { name: 'Fees & Billing', path: '/roles/owner/finance' },
  { name: 'Practice Passes', path: '/roles/owner/practice-passes' },
  { name: 'Settings', path: '/roles/owner/settings' },
];

test('finds pages by the words people use, and Settings sections with a direct link', () => {
  const index = buildSearchIndex('owner', OWNER);
  expect(searchIndex(index, 'receipt')[0].path).toBe('/roles/owner/finance');
  expect(searchIndex(index, 'unplaced')[0].path).toBe('/roles/owner/settings?tab=Class%20Register');
  expect(searchIndex(index, 'promote')[0].name).toBe('Settings › Promotion');
  expect(searchIndex(index, 'peo')[0].name).toBe('People');
  expect(searchIndex(index, 'jamb pass')[0].name).toBe('Practice Passes');
  expect(searchIndex(index, 'zzz')).toEqual([]);
  expect(searchIndex(index, '')).toEqual([]);
});

test('Settings sections are offered only to the Owner and Head of School', () => {
  const index = buildSearchIndex('student', [{ name: 'Practice', path: '/roles/student/practice' }, { name: 'Settings', path: '/roles/student/settings' }]);
  expect(searchIndex(index, 'class register')).toEqual([]);
  expect(searchIndex(index, 'quiz')[0].path).toBe('/roles/student/practice');
});

const MORE = [
  ...OWNER,
  { name: 'Payroll', path: '/roles/owner/payroll' },
  { name: 'Parent Notifications', path: '/roles/owner/communications' },
  { name: 'Canteen', path: '/roles/owner/canteen' },
  { name: 'Classroom', path: '/roles/owner/classroom' },
];

test('related words, plurals, parts of words and small typos all find the page', () => {
  const index = buildSearchIndex('owner', MORE);
  expect(searchIndex(index, 'roles')[0].name).toBe('People');
  expect(searchIndex(index, 'permission')[0].name).toBe('People');
  expect(searchIndex(index, 'salary')[0].name).toBe('Payroll');
  expect(searchIndex(index, 'whatsapp')[0].name).toBe('Parent Notifications');
  expect(searchIndex(index, 'payrol')[0].name).toBe('Payroll');
  expect(searchIndex(index, 'payrolll')[0].name).toBe('Payroll');
  expect(searchIndex(index, 'canten')[0].name).toBe('Canteen');
  expect(searchIndex(index, 'pupils')[0].name).toBe('People');
  expect(searchIndex(index, 'homework')[0].name).toBe('Classroom');
});

test('how-to questions find the guide, after the page itself', () => {
  const guides = [{ id: 'roles', title: 'Give someone a role (or more than one)', roles: ['owner'], category: 'People', keywords: 'role permission access assign' }];
  const index = buildSearchIndex('owner', MORE, guides);
  const results = searchIndex(index, 'how do I assign a role');
  expect(results.map(entry => entry.name)).toContain('How to: Give someone a role (or more than one)');
  expect(results.find(entry => entry.help).path).toBe('/roles/owner/help?article=roles');
  expect(searchIndex(index, 'roles')[0].name).toBe('People');
  expect(buildSearchIndex('student', MORE, guides).some(entry => entry.help)).toBe(false);
});
