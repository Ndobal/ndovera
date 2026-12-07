import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppDialogHost, askChoice, askConfirm, showAlert } from './AppDialog';
import { describeProblems, findContrastProblems } from '../testing/contrast';

test('confirm opens a centred dialog and resolves with the choice', async () => {
  render(<AppDialogHost />);
  let answer;
  act(() => { askConfirm('Delete this question?').then(value => { answer = value; }); });
  expect(await screen.findByRole('dialog')).toBeTruthy();
  expect(screen.getByText('Delete this question?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(answer).toBe(false));
  expect(screen.queryByRole('dialog')).toBeNull();

  act(() => { askConfirm('Continue to payment?').then(value => { answer = value; }); });
  fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(answer).toBe(true));
});

test('Escape cancels, and an alert has only OK', async () => {
  render(<AppDialogHost />);
  let answer;
  act(() => { askConfirm('Remove this student?').then(value => { answer = value; }); });
  const ok = await screen.findByRole('button', { name: 'Yes, continue' });
  fireEvent.keyDown(ok, { key: 'Escape' });
  await waitFor(() => expect(answer).toBe(false));

  let closed = false;
  act(() => { showAlert('Saved.').then(() => { closed = true; }); });
  expect(await screen.findByRole('alertdialog')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  await waitFor(() => expect(closed).toBe(true));
});

test('without the host it falls back to the browser box', async () => {
  const spy = jest.spyOn(window, 'confirm').mockReturnValue(true);
  await expect(askConfirm('Fallback?')).resolves.toBe(true);
  expect(spy).toHaveBeenCalledWith('Fallback?');
  spy.mockRestore();
});

test('a choice: radio buttons, the first picked to start, resolves with the one chosen (null on Cancel), readable in both modes', async () => {
  const { baseElement } = render(<AppDialogHost />);
  let answer = 'unset';
  act(() => { askChoice('Ada still owes ₦100,000. What should happen to it?', [{ value: 'keep', label: 'Leave it owing', hint: 'Can still be paid.' }, { value: 'write_off', label: 'Write it off' }], { okLabel: 'Turn off' }).then(value => { answer = value; }); });
  expect(await screen.findByRole('radiogroup')).toBeTruthy();
  expect(screen.getByRole('radio', { name: /Leave it owing/ }).checked).toBe(true);
  for (const mode of ['light', 'dark']) {
    const problems = findContrastProblems(baseElement, mode);
    if (problems.length) throw new Error(`Choice dialog (${mode}):
${describeProblems(problems)}`);
  }
  fireEvent.click(screen.getByRole('radio', { name: /Write it off/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  await waitFor(() => expect(answer).toBe('write_off'));

  act(() => { askChoice('Again?', [{ value: 'a', label: 'A' }]).then(value => { answer = value; }); });
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(answer).toBe(null));
});
