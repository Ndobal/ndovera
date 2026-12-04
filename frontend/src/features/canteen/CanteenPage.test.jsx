import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CanteenPage from './CanteenPage';
import * as api from './canteenApi';

jest.mock('./canteenApi', () => ({ ...jest.requireActual('./canteenApi'), getCanteen: jest.fn(), recordSale: jest.fn(), setAllowance: jest.fn(), listBatches: jest.fn(), getReport: jest.fn(), getAccounts: jest.fn(), findBuyers: jest.fn() }));

const pie = { id: 'p1', name: 'Meat pie', category: 'Snacks', priceKobo: 50000, costKobo: 30000, stock: 3, reorderLevel: 5, active: true };
const drink = { id: 'p2', name: 'Zobo', category: 'Drinks', priceKobo: 20000, costKobo: 10000, stock: 20, reorderLevel: 5, active: true };

test('the canteen sells at the counter: the cart total and the sale sent to the server', async () => {
  api.getCanteen.mockResolvedValue({ success: true, side: 'manager', products: [pie, drink], sales: [], expiring: [], lowStock: [pie] });
  api.recordSale.mockResolvedValue({ success: true });
  render(<CanteenPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'One more Meat pie' }));
  fireEvent.click(screen.getByRole('button', { name: 'One more Meat pie' }));
  fireEvent.click(screen.getByRole('button', { name: 'One more Zobo' }));
  fireEvent.click(screen.getByRole('button', { name: /Record sale · ₦1,200/ }));
  await waitFor(() => expect(api.recordSale).toHaveBeenCalledWith({ method: 'cash', buyerId: undefined, lines: [{ productId: 'p1', qty: 2 }, { productId: 'p2', qty: 1 }] }));
  expect(await screen.findByText('Sold: ₦1,200.')).toBeInTheDocument();
});

test('a sale cannot take more than the stock, and an allowance sale needs a buyer', async () => {
  api.getCanteen.mockResolvedValue({ success: true, side: 'manager', products: [{ ...pie, stock: 1 }], sales: [], expiring: [], lowStock: [] });
  render(<CanteenPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'One more Meat pie' }));
  expect(screen.getByRole('button', { name: 'One more Meat pie' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Paid by/), { target: { value: 'allowance' } });
  expect(screen.getByRole('button', { name: /Record sale/ })).toBeDisabled();
});

test('a parent sets a child’s weekly allowance and sees what is owed', async () => {
  api.getCanteen.mockResolvedValue({ success: true, side: 'parent', menu: [{ id: 'p1', name: 'Meat pie', priceKobo: 50000 }], children: [{ id: 's1', name: 'Ada Obi', className: 'JSS 1A', allowance: { weeklyLimitKobo: 200000, spentThisWeekKobo: 50000, leftThisWeekKobo: 150000, owedKobo: 50000 }, purchases: [{ id: 'x1', soldOn: '2030-03-02', method: 'allowance', totalKobo: 50000, lines: [{ name: 'Meat pie', qty: 1, priceKobo: 50000 }] }] }] });
  api.setAllowance.mockResolvedValue({ success: true });
  render(<CanteenPage />);
  expect(await screen.findByText(/owed to the school ₦500/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Weekly canteen allowance/), { target: { value: '3000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.setAllowance).toHaveBeenCalledWith('s1', '3000'));
});
