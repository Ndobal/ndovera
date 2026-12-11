import { classKey, importSessionPlan, nameKey, parseCsv, roleList, sheetClassNames, sheetHasFees, suggestedTerm } from './peopleCsv';

// From Cotter's Academy's sheet (Dec 2026): every column must reach the import, and repeats are caught before upload.
const SHEET = [
  'name,email,role,password,className,parentName,parentPhone,parentEmail',
  'Gift Adeniji,gift.adeniji@cottersacademy.com,student,abcABC@123,Grade 2,Samson Adeniji,07031118489,olayinkasam28@gmail.com',
  'Michael Michelle,michael.michelle@cottersacademy.com,student,abcABC@123, Grade 4,Ugwoke Michael,07063494408,www.mp.1984@gmail.com',
  'Arome Gabriel,arome.gabriel@cottersacademy.com,student,abcABC@123,Nursery 1,Esther Gabriel,09136659155,Wuba bakassi',
  'Daniel Ejike,daniel.ejike@cottersacademy.com,student,abcABC@123,Grade 5,Mr/Mrs Ejike,"07066729275 / 08064833825",nicholasejike50@gmail.com',
  'Daniel Ejike,daniel.ejike@cottersacademy.com,student,abcABC@123,Grade 5,Mr/Mrs Ejike,07066729275,nicholasejike50@gmial.com',
  'ENEOJO SAMUEL,eneojo.samuel@cottersacademy.com,student,abcABC@123,Pre.nursery 2,ENEOJO OJONUGWA QUEEN,09023780633,ojonugwaqueen7@gmail.com',
  'Eneojo  Samuel,eneojo2@cottersacademy.com,student,abcABC@123,Nursery 2,,,',
  'Zion Adeniji,zion.adeniji@cottersacademy.com,student,abcABC@123,SS 1,Tosin Adeniji,07044367677,ayindet637@gmail.com\uFFFD',
].join('\r\n');

test('every column of the template reaches the row, whatever its capitals', () => {
  const rows = parseCsv(SHEET);
  expect(rows[0]).toMatchObject({ name: 'Gift Adeniji', className: 'Grade 2', parentName: 'Samson Adeniji', parentPhone: '07031118489', parentEmail: 'olayinkasam28@gmail.com' });
  expect(rows[1].className).toBe('Grade 4');
  expect(rows[3].parentPhone).toBe('07066729275 / 08064833825');
  expect(rows[7].parentEmail).toBe('ayindet637@gmail.com');
  expect(parseCsv('Name,EMAIL,Class Name,Parent Email\nA B,a@b.c,JSS 1,p@q.r')[0]).toMatchObject({ className: 'JSS 1', parentEmail: 'p@q.r' });
});

test('repeated rows and same names are left out before upload, and bad parent emails are named', () => {
  const rows = parseCsv(SHEET);
  expect(rows[4].skip).toBe(true);
  expect(rows[4].problems[0]).toMatch(/repeats row 5/);
  expect(rows[6].skip).toBe(true);
  expect(rows[6].problems[0]).toMatch(/same name as row 7/);
  expect(rows[2].skip).toBe(false);
  expect(rows[2].problems[0]).toMatch(/not an email — skipped; the parent signs in with their phone/);
  expect(nameKey('ENEOJO SAMUEL')).toBe(nameKey('Eneojo  Samuel'));
  expect(nameKey('Prince-Amber Samuel')).toBe(nameKey('Prince Amber Samuel'));
});

test('the students sheet reads the fee and what was paid; the staff sheet its roles, subjects and class', () => {
  const [student] = parseCsv('name,email,className,fee,Discount,Balance from previous term,Amount Paid\nAda Obi,,JSS 1A,"₦150,000","10,000",30000,50000');
  expect(student).toMatchObject({ name: 'Ada Obi', className: 'JSS 1A', fee: '₦150,000', discount: '10,000', previousBalance: '30000', amountPaid: '50000' });
  expect(parseCsv('name,className,Previous Balance,Discount Amount\nB,JSS 1A,5000,200')[0]).toMatchObject({ previousBalance: '5000', discount: '200' });
  const [teacher] = parseCsv('name,email,roles,subjects,Class Teacher Of\nMr Musa,musa@a.test,"teacher; hod","Mathematics: JSS 1A, Grade 2; English: jss 1 a",JSS 1A');
  expect(roleList(teacher.roles)).toEqual(['teacher', 'hod']);
  expect(teacher.classTeacherOf).toBe('JSS 1A');
  // Every class named, once: "jss 1 a" is "JSS 1A".
  expect(sheetClassNames([student, teacher])).toEqual(['JSS 1A', 'Grade 2']);
  expect(classKey('jss 1 a')).toBe(classKey('JSS 1A'));
});

test('fees on a sheet with no running term: the session and that one term to create', () => {
  expect(sheetHasFees([{ fee: '' }, { amountPaid: '₦5,000' }])).toBe(true);
  expect(sheetHasFees([{ fee: '0' }, { fee: '', skip: false }])).toBe(false);
  expect(suggestedTerm(new Date('2026-12-11T10:00:00Z'))).toMatchObject({ sessionName: '2026/2027', sequence: 1, startDate: '2026-12-11' });
  expect(suggestedTerm(new Date('2027-02-01T10:00:00Z'))).toMatchObject({ sessionName: '2026/2027', sequence: 2 });
  expect(importSessionPlan({ sessionName: '2026/2027', sequence: 1, startDate: '2026-09-08', endDate: '2026-12-18' }).body).toEqual({
    name: '2026/2027', startDate: '2026-09-01', endDate: '2027-08-31',
    terms: [{ sequence: 1, name: 'First Term', startDate: '2026-09-08', endDate: '2026-12-18' }],
  });
  // A term starting before September stretches the session to hold it.
  expect(importSessionPlan({ sessionName: '2026/2027', sequence: 1, startDate: '2026-08-25', endDate: '2026-12-18' }).body.startDate).toBe('2026-08-25');
  expect(importSessionPlan({ sessionName: '', sequence: 1, startDate: '2026-09-08', endDate: '2026-12-18' }).error).toMatch(/name/);
  expect(importSessionPlan({ sessionName: '2026/2027', sequence: 1, startDate: '2026-12-18', endDate: '2026-09-08' }).error).toMatch(/end after/);
});
