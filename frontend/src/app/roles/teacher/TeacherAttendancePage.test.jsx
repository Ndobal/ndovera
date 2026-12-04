import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import TeacherAttendancePage from './TeacherAttendancePage';
import { describeProblems, findContrastProblems } from '../../../shared/testing/contrast';
import { getAssignedClasses, getAttendanceForDate, getClassStudents, saveClassRegister } from '../../../features/classroom/classroomService';

jest.mock('../../../features/classroom/classroomService', () => ({
  getAssignedClasses: jest.fn(), getClassStudents: jest.fn(), getAttendanceForDate: jest.fn(), saveClassRegister: jest.fn(),
}));
jest.mock('../../../features/school/services/schoolApi', () => new Proxy({}, { get: (target, key) => (key === '__esModule' ? false : () => Promise.resolve({})) }));
jest.mock('../../../features/attendance/staffAttendanceQueue', () => ({
  flushStaffAttendanceQueue: () => Promise.resolve({ sent: 0 }), getQueuedStaffAttendanceActions: () => Promise.resolve([]), queueStaffAttendanceAction: () => Promise.resolve(),
  removeQueuedStaffAttendanceAction: () => Promise.resolve(), retryQueuedStaffAttendanceAction: () => Promise.resolve(), subscribeToStaffAttendanceQueue: () => () => {},
}));
jest.mock('../../../features/auth/services/authApi', () => ({ getStoredAuth: () => ({ user: { name: 'Mrs Tosin' } }) }));
jest.mock('../student/StudentSectionShell', () => ({ children }) => <div>{children}</div>);

beforeEach(() => {
  getAssignedClasses.mockImplementation(() => Promise.resolve({ classes: [{ id: 'c1', className: 'Primary 1', isClassTeacher: true }] }));
  getClassStudents.mockImplementation(() => Promise.resolve({ students: [{ id: 's1', name: 'Ada Obi' }, { id: 's2', name: 'Bola Ade' }, { id: 's3', name: 'Chidi Eze' }] }));
  getAttendanceForDate.mockImplementation(() => Promise.resolve({ attendance: [] }));
  saveClassRegister.mockImplementation(() => Promise.resolve({ success: true, present: 1, part: 1, absent: 1 }));
});

test('the class register: morning and afternoon for each learner, a reason for any absence, refused while anyone is skipped', async () => {
  render(<TeacherAttendancePage />);
  fireEvent.click(screen.getByRole('button', { name: /Mark Students/ }));
  await screen.findByText('Ada Obi');
  const record = () => fireEvent.click(screen.getByRole('button', { name: 'Record Student Attendance' }));
  const pick = (name, half, value) => fireEvent.click(screen.getByRole('radio', { name: `${name} ${half} ${value}` }));

  // Ada: both at once. Bola: absent all day. Chidi: only the morning marked so far.
  fireEvent.click(screen.getByRole('button', { name: 'Ada Obi present all day' }));
  fireEvent.click(screen.getByRole('button', { name: 'Bola Ade absent all day' }));
  pick('Chidi Eze', 'morning', 'absent');
  record();
  expect(await screen.findByText(/Not submitted: 1 learner is not marked \(Chidi Eze\)/)).toBeTruthy();
  expect(screen.getByText(/Give a reason for each absence, morning or afternoon \(Bola Ade\)/)).toBeTruthy();
  expect(screen.getByText('afternoon not marked')).toBeTruthy();
  expect(saveClassRegister).not.toHaveBeenCalled();

  // Chidi was at the hospital in the morning and came in the afternoon.
  pick('Chidi Eze', 'afternoon', 'present');
  fireEvent.change(screen.getByRole('textbox', { name: 'Reason Bola Ade was absent' }), { target: { value: 'Sick' } });
  record();
  expect(await screen.findByText(/\(Chidi Eze\)/)).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox', { name: 'Reason Chidi Eze was absent' }), { target: { value: 'Hospital in the morning' } });
  expect(screen.getByText('3 of 3 marked')).toBeTruthy();
  record();
  await waitFor(() => expect(saveClassRegister).toHaveBeenCalledTimes(1));
  expect(saveClassRegister.mock.calls[0][0]).toBe('c1');
  expect(saveClassRegister.mock.calls[0][1].marks).toEqual([
    { studentId: 's1', morning: 'present', afternoon: 'present', reason: '' },
    { studentId: 's2', morning: 'absent', afternoon: 'absent', reason: 'Sick' },
    { studentId: 's3', morning: 'absent', afternoon: 'present', reason: 'Hospital in the morning' },
  ]);
  expect(await screen.findByText(/1 present all day, 1 present half the day, 1 absent all day/)).toBeTruthy();
});

test("a day already marked shows its marks", async () => {
  getAttendanceForDate.mockImplementation(() => Promise.resolve({ attendance: [{ studentId: 's1', status: 'Present' }, { studentId: 's2', status: 'Morning only', notes: 'Left early' }] }));
  render(<TeacherAttendancePage />);
  fireEvent.click(screen.getByRole('button', { name: /Mark Students/ }));
  await screen.findByDisplayValue('Left early');
  expect(screen.getByRole('radio', { name: 'Ada Obi morning present' }).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByRole('radio', { name: 'Bola Ade afternoon absent' }).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByText('2 of 3 marked')).toBeTruthy();
});

test('the register is readable in light and dark mode, with a refused submit showing', async () => {
  const { container } = render(<TeacherAttendancePage />);
  fireEvent.click(screen.getByRole('button', { name: /Mark Students/ }));
  await screen.findByText('Ada Obi');
  fireEvent.click(screen.getByRole('button', { name: 'Bola Ade absent all day' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Ada Obi morning present' }));
  fireEvent.click(screen.getByRole('button', { name: 'Record Student Attendance' }));
  await screen.findByText(/Not submitted/);
  const register = screen.getByRole('table', { name: 'Class register' }).closest('form');
  for (const mode of ['light', 'dark']) {
    const problems = findContrastProblems(register, mode);
    if (problems.length) throw new Error(`Class register (${mode}):
${describeProblems(problems)}`);
  }
  expect(container).toBeTruthy();
});
