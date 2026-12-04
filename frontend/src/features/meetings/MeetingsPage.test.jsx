import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MeetingsPage from './MeetingsPage';
import * as api from './meetingsApi';

jest.mock('./meetingsApi', () => ({ ...jest.requireActual('./meetingsApi'), getMeetingsContext: jest.fn(), bookMeeting: jest.fn(), respondToMeeting: jest.fn(), getMeetingsReport: jest.fn() }));

const parentContext = {
  success: true, side: 'parent',
  children: [{ id: 's1', name: 'Ada Obi', className: 'JSS 1A', teachers: [{ id: 't1', name: 'Mrs Class', roles: ['Class teacher'] }, { id: 't2', name: 'Mr Maths', roles: ['Mathematics'] }] }],
  slots: [{ id: 'x1', teacherId: 't2', startsAt: '2030-01-10T10:00', minutes: 15, mode: 'in_person', status: 'open' }],
  meetings: [],
};

test('a parent books an offered time, or asks for a time of their own', async () => {
  api.getMeetingsContext.mockResolvedValue(parentContext);
  api.bookMeeting.mockResolvedValue({ success: true });
  render(<MeetingsPage />);
  await screen.findByText('Book a meeting');
  fireEvent.change(screen.getByRole('combobox', { name: 'Teacher' }), { target: { value: 't2' } });
  fireEvent.click(await screen.findByRole('radio', { name: /Thu 10 Jan, 10:00/ }));
  fireEvent.change(screen.getByRole('textbox', { name: /talk about/ }), { target: { value: 'Fractions' } });
  fireEvent.click(screen.getByRole('button', { name: 'Book this time' }));
  await waitFor(() => expect(api.bookMeeting).toHaveBeenCalledWith({ studentId: 's1', teacherId: 't2', topic: 'Fractions', slotId: 'x1' }));
  expect(await screen.findByText(/Booked. The teacher has been told/)).toBeInTheDocument();

  // Mrs Class offers no times: the parent asks for one.
  fireEvent.change(screen.getByRole('combobox', { name: 'Teacher' }), { target: { value: 't1' } });
  expect(screen.getByText(/No times offered yet/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Or ask for a time'), { target: { value: '2030-01-11T14:00' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'How' }), { target: { value: 'phone' } });
  fireEvent.change(screen.getByRole('textbox', { name: /talk about/ }), { target: { value: 'Behaviour' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
  await waitFor(() => expect(api.bookMeeting).toHaveBeenLastCalledWith({ studentId: 's1', teacherId: 't1', topic: 'Behaviour', startsAt: '2030-01-11T14:00', mode: 'phone' }));
});

test('a teacher answers a request waiting for them', async () => {
  api.getMeetingsContext.mockResolvedValue({ success: true, side: 'teacher', slots: [], meetings: [{ id: 'm1', studentId: 's1', studentName: 'Ada Obi', className: 'JSS 1A', parentId: 'p1', parentName: 'Mrs Obi', teacherId: 't1', teacherName: 'Mrs Class', startsAt: '2030-01-10T09:00', minutes: 15, mode: 'phone', place: '', topic: 'Reading', status: 'requested', waitingFor: 'teacher', reason: '', attendance: '', outcome: '', followUps: [] }] });
  api.respondToMeeting.mockResolvedValue({ success: true });
  render(<MeetingsPage />);
  expect(await screen.findByText('Waiting for your answer (1)')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
  await waitFor(() => expect(api.respondToMeeting).toHaveBeenCalledWith('m1', { action: 'accept' }));
});
