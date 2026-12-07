import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DocumentsPage from './DocumentsPage';
import * as api from './documentsApi';
import * as dialog from '../../shared/components/AppDialog';

jest.mock('./documentsApi', () => ({ ...jest.requireActual('./documentsApi'), listDocuments: jest.fn(), findPeople: jest.fn(), issueDocument: jest.fn(), revokeDocument: jest.fn() }));
jest.mock('../../shared/components/AppDialog', () => ({ ...jest.requireActual('../../shared/components/AppDialog'), askText: jest.fn() }));

const kinds = [{ value: 'certificate', label: 'Certificate' }, { value: 'testimonial', label: 'Testimonial' }];
const valid = { id: 'd1', code: 'NDV-2345-6789-AB', kind: 'certificate', kindLabel: 'Certificate', title: 'Certificate', holderType: 'student', holderId: 's1', holderName: 'Ada Obi', holderClass: 'JSS 3A', summary: '', issuedOn: '2026-12-07', status: 'valid', statusReason: '', replacedByCode: '', replacesCode: '', issuedBy: 'Mrs Head', verifyCount: 0, link: 'https://ndovera.com/api/public/verify/NDV-2345-6789-AB' };

test('the head finds a student and issues a testimonial', async () => {
  api.listDocuments.mockResolvedValue({ success: true, view: 'issuer', schoolName: 'Genesis', kinds, documents: [] });
  api.findPeople.mockResolvedValue({ success: true, people: [{ id: 's1', name: 'Ada Obi', className: 'JSS 3A' }] });
  api.issueDocument.mockResolvedValue({ success: true, document: valid });
  render(<DocumentsPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Issue a document' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Kind of document' }), { target: { value: 'testimonial' } });
  fireEvent.change(screen.getByLabelText(/Find the student/), { target: { value: 'Ada' } });
  fireEvent.click(await screen.findByRole('button', { name: /Ada Obi · JSS 3A/ }));
  expect(screen.getByText('Chosen: Ada Obi')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Summary/), { target: { value: 'Of good conduct' } });
  fireEvent.click(screen.getByRole('button', { name: 'Issue' }));
  await waitFor(() => expect(api.issueDocument).toHaveBeenCalledWith(expect.objectContaining({ kind: 'testimonial', holderType: 'student', holderId: 's1', summary: 'Of good conduct' })));
  expect(await screen.findByText(/Issued. Print it/)).toBeInTheDocument();
});

test('revoking asks why; a holder sees no issuing buttons', async () => {
  api.listDocuments.mockResolvedValue({ success: true, view: 'issuer', schoolName: 'Genesis', kinds, documents: [valid] });
  api.revokeDocument.mockResolvedValue({ success: true });
  dialog.askText.mockResolvedValue('Issued to the wrong student');
  const issuer = render(<DocumentsPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
  await waitFor(() => expect(api.revokeDocument).toHaveBeenCalledWith('d1', 'Issued to the wrong student'));
  issuer.unmount();

  api.listDocuments.mockResolvedValue({ success: true, view: 'holder', schoolName: 'Genesis', kinds, documents: [valid] });
  render(<DocumentsPage />);
  await screen.findByText('NDV-2345-6789-AB');
  expect(screen.queryByRole('button', { name: 'Issue a document' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
});
