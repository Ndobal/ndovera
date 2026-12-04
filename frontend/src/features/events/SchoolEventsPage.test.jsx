import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SchoolEventsPage from './SchoolEventsPage';
import * as api from './eventsApi';

jest.mock('./eventsApi', () => ({ ...jest.requireActual('./eventsApi'), listEvents: jest.fn(), register: jest.fn(), getEvent: jest.fn(), savePlan: jest.fn(), addCost: jest.fn(), getEventsReport: jest.fn() }));
jest.mock('../school/services/schoolApi', () => ({ getClasses: jest.fn(), uploadEventMedia: jest.fn() }));
// eslint-disable-next-line import/first
import { getClasses } from '../school/services/schoolApi';

const sports = { id: 'e1', title: 'Inter-house sports', type: 'event', startDate: '2030-03-10', endDate: '2030-03-10', startTime: '09:00', endTime: '', location: 'Field', description: '', status: 'published', audience: { everyone: true, roles: [], classIds: [] } };

test('a parent registers a child for an event with open registration', async () => {
  api.listEvents.mockResolvedValue({ success: true, canManage: false, today: '2030-03-01', children: [{ id: 's1', name: 'Ada Obi', className: 'JSS 1A' }], events: [{ ...sports, plan: { registration: 'open', capacity: 40, registered: 39, closesOn: '2030-03-08', category: 'sports' }, mine: [] }] });
  api.register.mockResolvedValue({ success: true });
  render(<SchoolEventsPage />);
  expect(await screen.findByText('Inter-house sports')).toBeInTheDocument();
  expect(screen.getByText(/1 place left/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Register my child' }));
  await waitFor(() => expect(api.register).toHaveBeenCalledWith('e1', 's1'));
  expect(await screen.findByText('Registered.')).toBeInTheDocument();
});

test('the school plans an event: registration, places and money', async () => {
  getClasses.mockResolvedValue({ classes: [{ id: 'c1', name: 'JSS 1A' }] });
  api.listEvents.mockResolvedValue({ success: true, canManage: true, today: '2030-03-01', children: [], events: [{ ...sports, plan: { registration: 'none', capacity: null, registered: 0, category: 'other', onWebsite: false } }] });
  api.getEvent.mockResolvedValue({ success: true, event: sports, plan: { eventId: 'e1', category: 'other', registration: 'none', capacity: null, closesOn: '', onWebsite: false, reportNotes: '' }, people: [], costs: [], money: { budgetKobo: 0, spentKobo: 0, receivedKobo: 0, leftKobo: 0, netKobo: 0 }, attendance: { registered: 0, came: 0, absent: 0, unmarked: 0 }, media: [] });
  api.savePlan.mockResolvedValue({ success: true });
  api.addCost.mockResolvedValue({ success: true });
  render(<SchoolEventsPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Plan and run' }));
  await screen.findByRole('form', { name: 'Plan' });
  fireEvent.change(screen.getByRole('combobox', { name: 'Category' }), { target: { value: 'sports' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Registration' }), { target: { value: 'open' } });
  fireEvent.change(screen.getByRole('textbox', { name: /Places/ }), { target: { value: '40' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save the plan' }));
  await waitFor(() => expect(api.savePlan).toHaveBeenCalledWith('e1', { category: 'sports', registration: 'open', capacity: 40, closesOn: '', reportNotes: '' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'What for' }), { target: { value: 'Medals' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Amount (₦)' }), { target: { value: '25000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add line' }));
  await waitFor(() => expect(api.addCost).toHaveBeenCalledWith('e1', { kind: 'spend', label: 'Medals', amount: '25000', paidOn: '' }));
});
