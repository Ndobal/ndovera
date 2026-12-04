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
  saveClassRegister.mockImplementation(() => Promise.resolve({ success: true, present: 2, absent: 1 }));
});

test('the class register: names on the left, present/absent with a reason, refused while anyone is skipped, then sent at once', async () => {
  render(<TeacherAttendancePage />);
  fireEvent.click(screen.getByRole('button', { name: /Mark Students/ }));
  await screen.findByText('Ada Obi');
  const record = () => fireEvent.click(screen.getByRole('button', { name: 'Record Student Attendance' }));

  fireEvent.click(screen.getByRole('radio', { name: 'Ada Obi present' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Bola Ade absent' }));
  record();
  expect(await screen.findByText(/Not submitted: 1 learner is not marked \(Chidi Eze\)/)).toBeTruthy();
  expect(screen.getByText(/Give a reason for each absence \(Bola Ade\)/)).toBeTruthy();
  expect(screen.getByText('not marked')).toBeTruthy();
  expect(saveClassRegister).not.toHaveBeenCalled();

  fireEvent.change(screen.getByRole('textbox', { name: 'Reason Bola Ade is absent' }), { target: { value: 'Sick' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Chidi Eze present' }));
  expect(screen.getByText('3 of 3 marked')).toBeTruthy();
  record();
  await waitFor(() => expect(saveClassRegister).toHaveBeenCalledTimes(1));
  expect(saveClassRegister.mock.calls[0][0]).toBe('c1');
  expect(saveClassRegister.mock.calls[0][1].marks).toEqual([
    { studentId: 's1', status: 'present', reason: '' }, { studentId: 's2', status: 'absent', reason: 'Sick' }, { studentId: 's3', status: 'present', reason: '' },
  ]);
  expect(await screen.findByText(/2 present, 1 absent/)).toBeTruthy();
});

test("a day already marked shows its marks", async () => {
  getAttendanceForDate.mockImplementation(() => Promise.resolve({ attendance: [{ studentId: 's1', status: 'Present' }, { studentId: 's2', status: 'Absent', notes: 'Travelled' }] }));
  render(<TeacherAttendancePage />);
  fireEvent.click(screen.getByRole('button', { name: /Mark Students/ }));
  await screen.findByDisplayValue('Travelled');
  expect(screen.getByRole('radio', { name: 'Ada Obi present' }).checked).toBe(true);
  expect(screen.getByText('2 of 3 marked')).toBeTruthy();
});

test('the register is readable in light and dark mode, with a refused submit showing', async () => {
  const { container } = render(<TeacherAttendancePage />);
  fireEvent.click(screen.getByRole('button', { name: /Mark Students/ }));
  await screen.findByText('Ada Obi');
  fireEvent.click(screen.getByRole('radio', { name: 'Bola Ade absent' }));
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
