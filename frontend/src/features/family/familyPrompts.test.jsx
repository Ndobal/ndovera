import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ParentEmailPrompt from './ParentEmailPrompt';
import BirthdayPrompt from './BirthdayPrompt';
import * as api from './familyPrompts';

jest.mock('./familyPrompts', () => ({ __esModule: true, ...jest.requireActual('./familyPrompts'), saveMyEmail: jest.fn(), saveBirthday: jest.fn() }));

beforeEach(() => window.sessionStorage.clear());

test('a parent with a placeholder address is asked for an email; closing it is fine', async () => {
  const { unmount } = render(<ParentEmailPrompt user={{ role: 'parent', email: 'parent_x@ndovera.local' }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
  expect(screen.queryByText('Add your email address')).toBeNull();
  unmount();
  window.sessionStorage.clear(); // a new sign-in asks again
  api.saveMyEmail.mockResolvedValue({ success: true, email: 'mum@example.com' });
  render(<ParentEmailPrompt user={{ role: 'parent', email: 'parent_x@ndovera.local' }} />);
  fireEvent.change(screen.getByLabelText('Your email'), { target: { value: 'mum@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save email' }));
  await waitFor(() => expect(api.saveMyEmail).toHaveBeenCalledWith('mum@example.com'));
  expect(await screen.findByText(/Your email is saved/)).toBeInTheDocument();
});

test('no prompt for a parent with a real email, or for staff', () => {
  render(<><ParentEmailPrompt user={{ role: 'parent', email: 'mum@example.com' }} /><ParentEmailPrompt user={{ role: 'teacher', email: 't@ndovera.local' }} /></>);
  expect(screen.queryByText('Add your email address')).toBeNull();
});

test('a child’s missing date of birth is asked for beside the result', async () => {
  api.saveBirthday.mockResolvedValue({ success: true });
  const students = [{ id: 's1', name: 'Ada Obi', needsBirthday: true }, { id: 's2', name: 'Bola Obi', needsBirthday: false }];
  const { rerender } = render(<BirthdayPrompt students={students} activeStudentId="s2" />);
  expect(screen.queryByLabelText('Date of birth')).toBeNull();
  rerender(<BirthdayPrompt students={students} activeStudentId="s1" />);
  expect(screen.getByText('What is Ada’s date of birth?')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Date of birth', { selector: 'input' }), { target: { value: '2015-06-09' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.saveBirthday).toHaveBeenCalledWith('s1', '2015-06-09'));
  expect(await screen.findByText('Thank you. Saved.')).toBeInTheDocument();
});

test('a student is asked for their own', () => {
  render(<BirthdayPrompt self students={[{ id: 's1', name: 'Ada Obi', needsBirthday: true }]} activeStudentId="s1" />);
  expect(screen.getByText('What is your date of birth?')).toBeInTheDocument();
});
