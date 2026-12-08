import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import HostelPage from './HostelPage';
import * as api from './hostelApi';

jest.mock('./hostelApi', () => ({ __esModule: true, ...jest.requireActual('./hostelApi'), getHostel: jest.fn(), findStudents: jest.fn(), allocateBed: jest.fn(), askExeat: jest.fn(), moveExeat: jest.fn(), billBoarders: jest.fn() }));

const hostel = { id: 'h1', name: 'Queens House', gender: 'girls', feeItem: 'Boarding fee', supervisors: [{ id: 'm', name: 'Mrs Matron' }], beds: 2, occupied: 1, free: 1,
  rooms: [{ id: 'r1', name: 'Room 1', floor: '', beds: 2, occupants: [{ id: 'a1', roomId: 'r1', bedNo: 1, studentId: 's', studentName: 'Ada Obi', className: 'JSS 1' }] }] };
const staff = { success: true, view: 'staff', me: { id: 'm', name: 'Mrs Matron' }, leader: false, myHostels: ['h1'], hostels: [hostel], exeats: [{ id: 'e1', studentId: 's', studentName: 'Ada Obi', reason: 'Wedding', leavesOn: '2026-12-09', returnsBy: '2026-12-10', status: 'requested', requestedBy: 'Mrs Obi', decidedBy: '' }], repairs: [], visits: [] };

test('the matron gives a free bed and approves an exeat', async () => {
  api.getHostel.mockResolvedValue(staff);
  api.findStudents.mockResolvedValue({ success: true, students: [{ id: 'b', name: 'Bola Ade', className: 'JSS 2' }] });
  api.allocateBed.mockResolvedValue({ success: true });
  api.moveExeat.mockResolvedValue({ success: true });
  render(<HostelPage />);
  expect(await screen.findByText('Ada Obi · JSS 1')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Bill boarders' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Give bed' }));
  fireEvent.change(screen.getByPlaceholderText('Type a name'), { target: { value: 'Bo' } });
  fireEvent.click(await screen.findByRole('button', { name: /Bola Ade/ }, { timeout: 2000 }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Give bed' }).pop());
  await waitFor(() => expect(api.allocateBed).toHaveBeenCalledWith(expect.objectContaining({ roomId: 'r1', bedNo: 2, studentId: 'b', boardingType: 'full' })));
  fireEvent.click(screen.getByRole('button', { name: /Exeats \(1\)/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  await waitFor(() => expect(api.moveExeat).toHaveBeenCalledWith('e1', 'approve'));
});

test('a parent sees their child’s bed and asks for an exeat', async () => {
  api.getHostel.mockResolvedValue({ success: true, view: 'parent', children: [{ id: 's', name: 'Ada Obi' }], beds: [{ id: 'a1', studentId: 's', studentName: 'Ada Obi', hostelName: 'Queens House', roomName: 'Room 1', bedNo: 1, boardingType: 'full', startDate: '2026-12-01' }], exeats: [], visits: [] });
  api.askExeat.mockResolvedValue({ success: true });
  render(<HostelPage />);
  expect(await screen.findByText(/Queens House, Room 1, bed 1/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Family wedding' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(api.askExeat).toHaveBeenCalledWith(expect.objectContaining({ studentId: 's', reason: 'Family wedding' })));
  expect(await screen.findByText('Exeat recorded.')).toBeInTheDocument();
});
