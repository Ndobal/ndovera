import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BulkImportModal } from './OwnerPeople';
import { checkPeopleEmails, getClasses, importPeopleClasses, uploadBulkPeople } from '../../../features/school/services/schoolApi';
import { askConfirm } from '../../../shared/components/AppDialog';
import { findContrastProblems, describeProblems } from '../../../shared/testing/contrast';

jest.mock('../../../features/school/services/schoolApi', () => ({
  ...jest.requireActual('../../../features/school/services/schoolApi'),
  getClasses: jest.fn(), checkPeopleEmails: jest.fn(), importPeopleClasses: jest.fn(), uploadBulkPeople: jest.fn(),
}));
jest.mock('react-router-dom', () => ({ Link: ({ to, children }) => <a href={to}>{children}</a> }), { virtual: true });
jest.mock('../../../shared/components/AppDialog', () => ({ ...jest.requireActual('../../../shared/components/AppDialog'), askConfirm: jest.fn() }));

const upload = (text, name = 'people.csv') => {
  fireEvent.change(screen.getByLabelText('Upload CSV'), { target: { files: [new File([text], name, { type: 'text/csv' })] } });
};

beforeEach(() => {
  jest.clearAllMocks();
  checkPeopleEmails.mockResolvedValue({ found: [{ email: 'own@a.test', here: true }, { email: 'taken@b.test', here: false }] });
  importPeopleClasses.mockResolvedValue({ created: [], existing: [] });
  uploadBulkPeople.mockResolvedValue({ total: 2, message: 'Upload received.' });
});

test('two templates are offered, and the modal is readable in light and dark mode', () => {
  const { container } = render(<BulkImportModal onClose={() => {}} onDone={() => {}} />);
  expect(screen.getByText('📥 Students template')).toBeInTheDocument();
  expect(screen.getByText('📥 Staff template')).toBeInTheDocument();
  for (const mode of ['light', 'dark']) expect(describeProblems(findContrastProblems(container, mode))).toBe('');
});

test('emails with an account are named before upload; one in another school is left out', async () => {
  getClasses.mockResolvedValue({ classes: [{ id: 'c1', name: 'JSS 1', arm: 'A' }] });
  render(<BulkImportModal onClose={() => {}} onDone={() => {}} />);
  upload('name,email,className\nOwner Person,own@a.test,JSS 1A\nOther,taken@b.test,JSS 1A\nNew Child,,jss 1a');
  await waitFor(() => expect(screen.getByText(/Row 2: user already exists/)).toBeInTheDocument());
  expect(screen.getByText(/Row 3: email already in use/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Import 2 rows'));
  await waitFor(() => expect(uploadBulkPeople).toHaveBeenCalled());
  // "jss 1a" is the school's JSS 1 A: nothing to create, nothing asked.
  expect(askConfirm).not.toHaveBeenCalled();
  expect(importPeopleClasses).not.toHaveBeenCalled();
  expect(uploadBulkPeople.mock.calls[0][0].map(row => row.name)).toEqual(['Owner Person', 'New Child']);
});

test('a school with no classes gets the sheet\'s classes without being asked; staff roles go up as a list', async () => {
  getClasses.mockResolvedValue({ classes: [] });
  checkPeopleEmails.mockResolvedValue({ found: [] });
  render(<BulkImportModal onClose={() => {}} onDone={() => {}} />);
  upload('name,email,roles,subjects,classTeacherOf\nMr Musa,musa@a.test,"teacher; hod","Mathematics: JSS 1A, JSS 1B",JSS 1A');
  await waitFor(() => expect(screen.getByText('Import 1 row')).toBeInTheDocument());
  fireEvent.click(screen.getByText('Import 1 row'));
  await waitFor(() => expect(uploadBulkPeople).toHaveBeenCalled());
  expect(askConfirm).not.toHaveBeenCalled();
  expect(importPeopleClasses).toHaveBeenCalledWith(['JSS 1A', 'JSS 1B']);
  expect(uploadBulkPeople.mock.calls[0][0][0].roles).toEqual(['teacher', 'hod']);
});

test('a school with classes is asked before new ones are made, and can say no', async () => {
  getClasses.mockResolvedValue({ classes: [{ id: 'c1', name: 'Primary 1', arm: '' }] });
  checkPeopleEmails.mockResolvedValue({ found: [] });
  askConfirm.mockResolvedValue(false);
  render(<BulkImportModal onClose={() => {}} onDone={() => {}} />);
  upload('name,className\nAda,primary 1\nBola,Primary 2');
  await waitFor(() => expect(screen.getByText('Import 2 rows')).toBeInTheDocument());
  fireEvent.click(screen.getByText('Import 2 rows'));
  await waitFor(() => expect(uploadBulkPeople).toHaveBeenCalled());
  expect(askConfirm.mock.calls[0][0]).toMatch(/Primary 2/);
  expect(askConfirm.mock.calls[0][0]).not.toMatch(/primary 1/i);
  expect(importPeopleClasses).not.toHaveBeenCalled();
});
