import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CarryForwardButton, ClassMovesCard, NoFeesCard } from './SimpleFees';
import * as api from './simpleFeesApi';

jest.mock('./simpleFeesApi', () => ({ ...jest.requireActual('./simpleFeesApi'), carryForwardFees: jest.fn(), settleAllClassMoves: jest.fn() }));
jest.mock('../FinanceCenter', () => ({ ArchivesTab: () => null, AuditTab: () => null, ClaimsTab: () => null }));

test('students without a fee account are explained by reason, each with the button that fixes it', () => {
  const onSetup = jest.fn();
  const go = jest.fn();
  render(<NoFeesCard overview={{ term: { name: 'First Term' }, canEditFees: true, counts: { noFees: 42 }, noFeesWhy: { noClass: 30, classes: [{ classId: 'c1', className: 'Creche', students: 7 }, { classId: 'c2', className: 'Nursery 2', students: 5 }] } }} go={go} onSetup={onSetup} />);
  expect(screen.getByText(/42 students have no fees set for First Term\. Every student has a fee account/)).toBeTruthy();
  expect(screen.getByText('Creche (7), Nursery 2 (5)')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Set fees for these classes' }));
  expect(onSetup).toHaveBeenCalledWith(null);
  expect(screen.getByRole('link', { name: 'Put them in classes' }).getAttribute('href')).toMatch(/settings\?tab=Class%20Register$/);
  fireEvent.click(screen.getByRole('button', { name: 'See who' }));
  expect(go).toHaveBeenCalledWith('students', { status: 'not_billed' });
});

test('one press settles every class change, round by round', async () => {
  api.settleAllClassMoves.mockResolvedValueOnce({ settled: 2, remaining: 1 }).mockResolvedValueOnce({ settled: 1, remaining: 0 });
  const onChanged = jest.fn();
  render(<ClassMovesCard count={3} go={jest.fn()} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole('button', { name: 'Charge their new class fees' }));
  await waitFor(() => expect(onChanged).toHaveBeenCalledWith("3 student(s) moved to their new class's fees; the difference was charged or credited."));
  expect(api.settleAllClassMoves).toHaveBeenCalledWith('difference');
});

test('one press carries last term’s fees forward and opens every account', async () => {
  api.carryForwardFees.mockResolvedValue({ from: '2025/2026 Third Term', students: 120, noFees: [] });
  const onChanged = jest.fn();
  render(<CarryForwardButton from={{ sessionName: '2025/2026', termName: 'Third Term' }} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole('button', { name: /Same as 2025\/2026 Third Term: open every account now/ }));
  await waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.stringMatching(/^2025\/2026 Third Term fees are now this term's\. 120 account\(s\) opened\./)));
});
