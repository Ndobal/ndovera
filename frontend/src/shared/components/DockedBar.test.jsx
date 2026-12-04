import React from 'react';
import { render, screen } from '@testing-library/react';
import DockedBar from './DockedBar';

test('the bar is drawn at the foot of the screen (on <body>, outside any card), with room kept for it at the end of the page', () => {
  const { container } = render(<div className="card"><DockedBar label="Move between students"><button type="button">Next →</button></DockedBar></div>);
  const bar = screen.getByRole('toolbar', { name: 'Move between students' });
  expect(bar.parentElement).toBe(document.body);
  expect(container.querySelector('.card').contains(bar)).toBe(false);
  expect(bar.className).toContain('fixed');
  expect(bar.style.bottom).toBe('0px');
  expect(container.querySelector('[aria-hidden="true"]')).toBeTruthy();
});
