import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import HelpdeskPage from './HelpdeskPage';
import * as api from './helpdeskApi';

jest.mock('./helpdeskApi', () => ({ ...jest.requireActual('./helpdeskApi'), getHelpdeskContext: jest.fn(), listTickets: jest.fn(), getTicket: jest.fn(), raiseTicket: jest.fn(), addTicketNote: jest.fn(), updateTicket: jest.fn(), confirmTicket: jest.fn() }));

const base = {
  success: true, me: { id: 'p-1', name: 'Mrs Obi' }, staff: false, leader: false, handler: false, myDepartments: [], children: [{ id: 's-ada', name: 'Ada Obi' }],
  categories: [{ value: 'payment', label: 'A payment has not reflected', department: 'accounts' }, { value: 'technical', label: 'Ndovera app or sign-in problem', department: 'ict' }],
  departments: [{ value: 'accounts', label: 'Accounts' }, { value: 'ict', label: 'ICT and technical support' }],
  priorities: ['low', 'normal', 'high', 'urgent'], deadlines: {}, mine: [],
};
export const ticket = (extra = {}) => ({ id: 'k1', ref: 'T-ABC123', subject: 'Transfer not showing', description: 'Paid Monday', category: 'payment', categoryLabel: 'A payment has not reflected', department: 'accounts', departmentLabel: 'Accounts', priority: 'high', status: 'open', requesterId: 'p-1', requesterName: 'Mrs Obi', studentName: 'Ada Obi', assigneeId: '', assigneeName: '', escalationLevel: 0, responseOverdue: false, resolveOverdue: false, reopenedCount: 0, createdAt: '2026-12-07T10:00:00Z', firstResponseDue: '2026-12-08T10:00:00Z', resolveDue: '2026-12-10T10:00:00Z', firstRespondedAt: null, resolvedAt: null, resolution: '', rating: null, ratingComment: '', ...extra });

test('a parent raises a ticket about a child; it says where it goes; no urgent choice for parents', async () => {
  api.getHelpdeskContext.mockResolvedValue(base);
  api.raiseTicket.mockResolvedValue({ success: true, ticket: ticket() });
  render(<HelpdeskPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Raise a ticket' }));
  expect(screen.getByText('Accounts')).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'Urgent' })).toBeNull();
  expect(screen.queryByRole('tab')).toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: /which child/ }), { target: { value: 's-ada' } });
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Transfer not showing' } });
  fireEvent.change(screen.getByLabelText(/what happened/), { target: { value: 'Paid Monday' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(api.raiseTicket).toHaveBeenCalledWith({ category: 'payment', priority: 'normal', subject: 'Transfer not showing', description: 'Paid Monday', studentId: 's-ada' }));
  expect(await screen.findByText(/Sent as T-ABC123/)).toBeInTheDocument();
});

test('the bursar works the department queue: a staff-only note, then resolves', async () => {
  api.getHelpdeskContext.mockResolvedValue({ ...base, me: { id: 'a-1', name: 'Mr Bursar' }, staff: true, handler: true, myDepartments: ['accounts'], children: [] });
  api.listTickets.mockResolvedValue({ success: true, tickets: [ticket({ responseOverdue: true })] });
  api.getTicket.mockResolvedValue({ success: true, ticket: ticket(), notes: [{ id: 'n1', authorName: 'Mrs Obi', side: 'requester', kind: 'comment', internal: false, body: 'Any news?', createdAt: '2026-12-07T11:00:00Z' }], canHandle: true, isRequester: false });
  api.addTicketNote.mockResolvedValue({ success: true });
  api.updateTicket.mockResolvedValue({ success: true });
  render(<HelpdeskPage />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Department queue' }));
  expect(await screen.findByText('Reply overdue')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Open ticket T-ABC123/ }));
  await screen.findByText('Any news?');
  fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'Checking with the bank' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /Staff-only note/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(api.addTicketNote).toHaveBeenCalledWith('k1', { body: 'Checking with the bank', internal: true }));
  fireEvent.change(screen.getByLabelText(/How was it resolved/), { target: { value: 'Found and credited' } });
  fireEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
  await waitFor(() => expect(api.updateTicket).toHaveBeenCalledWith('k1', { status: 'resolved', resolution: 'Found and credited' }));
});

test('the parent confirms a resolved ticket with a rating', async () => {
  api.getHelpdeskContext.mockResolvedValue({ ...base, mine: [ticket({ status: 'resolved', resolution: 'Credited', resolvedAt: '2026-12-08T09:00:00Z' })] });
  api.getTicket.mockResolvedValue({ success: true, ticket: ticket({ status: 'resolved', resolution: 'Credited', resolvedAt: '2026-12-08T09:00:00Z' }), notes: [], canHandle: false, isRequester: true });
  api.confirmTicket.mockResolvedValue({ success: true });
  render(<HelpdeskPage />);
  fireEvent.click(await screen.findByRole('button', { name: /Open ticket T-ABC123/ }));
  await screen.findByText(/Is it sorted/);
  expect(screen.queryByRole('button', { name: 'Mark resolved' })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: '4' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and close' }));
  await waitFor(() => expect(api.confirmTicket).toHaveBeenCalledWith('k1', 4, ''));
});
