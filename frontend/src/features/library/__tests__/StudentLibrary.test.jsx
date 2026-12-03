import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import StudentLibrary from '../StudentLibrary';
import LibraryTab from '../LibraryTab';
import * as service from '../libraryService';

jest.mock('../libraryService', () => ({
  ...jest.requireActual('../libraryService'),
  listBooks: jest.fn(),
  myLoans: jest.fn(),
  libraryReport: jest.fn(),
  listLoans: jest.fn(),
}));
jest.mock('../../../shared/components/AppDialog', () => ({ askConfirm: jest.fn(), askText: jest.fn() }));

beforeEach(() => {
  service.listBooks.mockResolvedValue({ books: [{ id: 'b1', title: 'Things Fall Apart', author: 'Chinua Achebe', copies: 2, available: 0 }], nextOffset: null });
  service.myLoans.mockResolvedValue({ loans: [
    { id: 'l1', bookTitle: 'Things Fall Apart', borrowerName: 'Ada Obi', dueOn: '2026-12-01', status: 'out', overdueDays: 3, chargeCents: 0 },
    { id: 'l2', bookTitle: 'New General Mathematics', borrowerName: 'Ada Obi', dueOn: '2026-11-01', status: 'damaged', overdueDays: 0, chargeCents: 200000, chargePaid: false },
  ] });
});

test('a parent sees the child\'s books on loan, what is overdue, unpaid charges, and the shelf', async () => {
  render(<StudentLibrary user={{ role: 'parent' }} />);
  expect(await screen.findByText(/Your children's library books/)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText(/3 days overdue/)).toBeInTheDocument());
  expect(screen.getByText(/· Ada Obi/)).toBeInTheDocument();
  expect(screen.getByText(/Library charges to pay: ₦2,000/)).toBeInTheDocument();
  expect(await screen.findByText('All out')).toBeInTheDocument();
});

test('the desk is for those who run the library; everyone else gets the shelf', async () => {
  service.libraryReport.mockResolvedValue({ report: { titles: 1, copies: 2, popular: [] } });
  const { unmount } = render(<LibraryTab user={{ role: 'librarian' }} />);
  expect(await screen.findByRole('tab', { name: 'Out & overdue' })).toBeInTheDocument();
  unmount();
  render(<LibraryTab user={{ role: 'teacher' }} />);
  expect(await screen.findByText(/Your library books/)).toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Out & overdue' })).toBeNull();
});
