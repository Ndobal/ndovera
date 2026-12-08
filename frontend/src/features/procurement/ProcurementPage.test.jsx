import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProcurementPage from './ProcurementPage';
import * as api from './procurementApi';

jest.mock('./procurementApi', () => ({ __esModule: true, ...jest.requireActual('./procurementApi'), getPurchasing: jest.fn(), raiseRequest: jest.fn(), listRequests: jest.fn(), decideRequest: jest.fn(), listOrders: jest.fn(), getOrder: jest.fn(), receiveGoods: jest.fn() }));

const teacher = { success: true, me: { id: 't-1', name: 'Mr Teacher' }, canManage: false, canApprove: false, mine: [], suppliers: [], summary: null, storeItems: [] };
const request = { id: 'r1', ref: 'PR-ABC123', requesterId: 't-1', requesterName: 'Mr Teacher', department: 'Science', reason: 'Lessons', neededBy: '', lines: [{ description: 'Chalk', quantity: 10, unit: 'box', unitPrice: 500, asset: false }], estimatedTotal: 5000, status: 'submitted', decidedBy: '', decisionNote: '', createdAt: '2026-12-08' };

test('a teacher asks to buy chalk; only their own requests show', async () => {
  api.getPurchasing.mockResolvedValue(teacher);
  api.raiseRequest.mockResolvedValue({ success: true, request });
  render(<ProcurementPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ask to buy something' }));
  expect(screen.queryByRole('tab')).toBeNull();
  fireEvent.change(screen.getByLabelText('Item'), { target: { value: 'Chalk' } });
  fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText(/Rough price/), { target: { value: '500' } });
  fireEvent.change(screen.getByLabelText(/Why is it needed/), { target: { value: 'Lessons' } });
  expect(screen.getByText(/About ₦5,000/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
  await waitFor(() => expect(api.raiseRequest).toHaveBeenCalledWith(expect.objectContaining({ reason: 'Lessons', lines: [expect.objectContaining({ description: 'Chalk', quantity: '10', estimatedUnitCost: '500' })] })));
  expect(await screen.findByText(/Sent as PR-ABC123/)).toBeInTheDocument();
});

test('the head approves; the storekeeper receives goods on an order', async () => {
  api.getPurchasing.mockResolvedValue({ ...teacher, me: { id: 'h-1', name: 'Dr Head' }, canManage: true, canApprove: true, summary: { requestsWaiting: 1, ordersOpen: 1, stockValue: 5400, assets: 1, assetValue: 175000, lowStock: [{ id: 'p', name: 'A4 paper', quantity: 1, unit: 'ream' }] } });
  api.listRequests.mockResolvedValue({ success: true, requests: [request] });
  api.decideRequest.mockResolvedValue({ success: true });
  api.listOrders.mockResolvedValue({ success: true, orders: [{ id: 'o1', ref: 'PO-XYZ', supplierName: 'Paper Co', lines: request.lines, total: 4500, status: 'issued', paymentStatus: 'not_invoiced' }] });
  api.getOrder.mockResolvedValue({ success: true, order: { id: 'o1', ref: 'PO-XYZ', supplierName: 'Paper Co', lines: [{ ...request.lines[0], received: 0 }], total: 4500, status: 'issued', paymentStatus: 'not_invoiced', invoiceAmount: null, paidAmount: 0, receipts: [], payments: [] } });
  api.receiveGoods.mockResolvedValue({ success: true, order: { id: 'o1', ref: 'PO-XYZ', supplierName: 'Paper Co', lines: [{ ...request.lines[0], received: 6 }], total: 4500, status: 'partly_received', paymentStatus: 'not_invoiced', invoiceAmount: null, paidAmount: 0 } });
  render(<ProcurementPage />);
  expect(await screen.findByText(/Running low: A4 paper/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Purchase requests' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
  await waitFor(() => expect(api.decideRequest).toHaveBeenCalledWith('r1', true, ''));
  fireEvent.click(screen.getByRole('tab', { name: 'Purchase orders' }));
  fireEvent.click(await screen.findByRole('button', { name: /Open order PO-XYZ/ }));
  fireEvent.change(await screen.findByLabelText(/Chalk \(10 box still due\)/), { target: { value: '6' } });
  fireEvent.click(screen.getByRole('button', { name: 'Record goods received' }));
  await waitFor(() => expect(api.receiveGoods).toHaveBeenCalledWith('o1', { lines: [{ index: 0, quantity: '6' }] }));
  expect(await screen.findByText('Partly received')).toBeInTheDocument();
});
