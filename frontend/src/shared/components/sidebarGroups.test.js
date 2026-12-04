import { activeGroupKey, groupOf, groupSidebarItems } from './sidebarGroups';

test('menu items fall into groups of like things', () => {
  const groupsOf = names => Object.fromEntries(names.map(name => [name, groupOf({ name })]));
  expect(groupsOf(['Overview', 'Fees & Receipts', 'Financial Report', 'Practice Passes', 'Subject Scores', 'Attendance', 'People', 'Admissions', 'Messaging', 'Parent Meetings', 'Clubs', 'School Bus', 'Settings', 'Classroom', 'Practice', 'Live'])).toEqual({
    Overview: 'top', 'Fees & Receipts': 'money', 'Financial Report': 'money', 'Practice Passes': 'money', 'Subject Scores': 'results', Attendance: 'results',
    People: 'people', Admissions: 'people', Messaging: 'messages', 'Parent Meetings': 'messages', Clubs: 'school', 'School Bus': 'school', Settings: 'account',
    Classroom: 'teaching', Practice: 'teaching', Live: 'teaching',
  });
});

test('groups keep the menu order inside, Overview first, and the open page’s group is found', () => {
  const items = [
    { name: 'Overview', path: '/roles/parent' }, { name: 'Results', path: '/roles/parent/results' }, { name: 'Fees & Receipts', path: '/roles/parent/fees' },
    { name: 'Attendance', path: '/roles/parent/attendance' }, { name: 'Something New', path: '/roles/parent/new' },
  ];
  const groups = groupSidebarItems(items);
  expect(groups.map(group => [group.key, group.items.map(item => item.name)])).toEqual([
    ['top', ['Overview']], ['results', ['Results', 'Attendance']], ['money', ['Fees & Receipts']], ['more', ['Something New']],
  ]);
  expect(activeGroupKey(groups, '/roles/parent/fees/receipt/2')).toBe('money');
  expect(activeGroupKey(groups, '/roles/parent')).toBe('top');
});

test("leaders find results under Results: 'Results & Academics' is in the Results group", () => {
  expect(groupOf({ name: 'Results & Academics' })).toBe('results');
});
