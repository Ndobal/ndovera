import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { TeacherCommentAssistant } from './CommentAssistants';

test('the comment pop-up: pick, see the suggestions, use one — it closes and the comment goes in', async () => {
  const onUse = jest.fn();
  render(<TeacherCommentAssistant className="Primary 4" studentName="Ada" onUse={onUse} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Find a suitable comment' }));
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Show suggested comments/ }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Generally well-behaved' }));
  fireEvent.click(screen.getByRole('button', { name: 'Actively participates' }));
  fireEvent.click(screen.getByRole('button', { name: /Show suggested comments \(2 chosen\)/ }));
  await screen.findByText(/Best match/);
  const useButtons = screen.getAllByRole('button', { name: 'Use this comment' });
  fireEvent.click(useButtons[0]);
  expect(onUse).toHaveBeenCalledTimes(1);
  expect(onUse.mock.calls[0][0]).toMatch(/\w/);
  expect(screen.queryByRole('dialog')).toBeNull();
  // Opening again starts fresh.
  fireEvent.click(screen.getByRole('button', { name: 'Find a suitable comment' }));
  expect(screen.getByRole('button', { name: /Show suggested comments/ }).disabled).toBe(true);
});
