import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ClassHandInPanel from './ClassHandInPanel';
import * as service from '../service/resultEngineService';
import * as api from '../../school/services/schoolApi';

jest.mock('../service/resultEngineService', () => ({ __esModule: true, reviewCa: jest.fn(), scheduleClassHandIn: jest.fn(), submitSubjectToClassTeacher: jest.fn(), submitTeacherResults: jest.fn() }));
jest.mock('../../school/services/schoolApi', () => ({ __esModule: true, approveClassResults: jest.fn() }));
jest.mock('../../../shared/components/AppDialog', () => ({ __esModule: true, askConfirm: jest.fn(), askText: jest.fn() }));

const base = { classId: 'c1', batch: { classId: 'c1', sessionName: '2026/2027', termName: 'First Term' }, subjects: [], caSubmissions: [], students: [], missingScores: [], missingCount: 0 };

test('the HoS approves instead of handing in: one press hands in and approves', async () => {
  const sheet = { ...base, permissions: { canHandIn: true, canApproveClass: true } };
  service.submitTeacherResults.mockResolvedValue({ ...sheet, submitted: true, submittedAt: '2026-12-08T10:00:00Z' });
  api.approveClassResults.mockResolvedValue({ success: true });
  let current = sheet;
  const { rerender } = render(<ClassHandInPanel sheet={current} onSheet={next => { current = next; }} />);
  expect(screen.queryByRole('button', { name: 'Hand in' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  await waitFor(() => expect(api.approveClassResults).toHaveBeenCalledWith({ classId: 'c1', sessionName: '2026/2027', termName: 'First Term', approve: true }));
  await screen.findByText(/Class results approved/);
  rerender(<ClassHandInPanel sheet={current} onSheet={() => {}} />);
  expect(screen.getByText(/Approved by you/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Withdraw approval' })).toBeInTheDocument();
});

test('the class teacher sees that the HoS approved, not "awaiting"', () => {
  render(<ClassHandInPanel sheet={{ ...base, permissions: { canHandIn: true }, submitted: true, submittedAt: '2026-12-08T10:00:00Z', classApprovedAt: '2026-12-08T11:00:00Z', classApprovedBy: 'Head of School' }} onSheet={() => {}} />);
  expect(screen.getByText(/Approved by Head of School/)).toBeInTheDocument();
  expect(screen.queryByText(/awaiting the HoS/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
});

test('before approval the teacher still sees "awaiting the HoS"', () => {
  render(<ClassHandInPanel sheet={{ ...base, permissions: { canHandIn: true }, submitted: true, submittedAt: '2026-12-08T10:00:00Z' }} onSheet={() => {}} />);
  expect(screen.getByText(/awaiting the HoS/)).toBeInTheDocument();
});
