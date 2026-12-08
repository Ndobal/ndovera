import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ResultsDistributeBanner from './ResultsDistributeBanner';
import * as api from '../../school/services/schoolApi';
import { describeProblems, findContrastProblems } from '../../../shared/testing/contrast';

function expectReadable(container, label) {
  for (const mode of ['light', 'dark']) {
    const problems = findContrastProblems(container, mode);
    if (problems.length) throw new Error(`${label} (${mode}):
${describeProblems(problems)}`);
  }
}

jest.mock('../../school/services/schoolApi', () => ({ __esModule: true, bulkPublishResults: jest.fn(), getResultsBulkJobs: jest.fn(), retryResultsBulkJob: jest.fn(), cancelResultsBulkJob: jest.fn() }));
jest.mock('../../../shared/components/AppDialog', () => ({ __esModule: true, askConfirm: jest.fn() }));
jest.mock('../../subscription/termFeePrompt', () => ({ __esModule: true, promptTermFeePayment: jest.fn() }));

import { askConfirm } from '../../../shared/components/AppDialog';

beforeEach(() => askConfirm.mockResolvedValue(true));

const classes = [{ classId: 'c1', className: 'JSS 1' }, { classId: 'c2', className: 'JSS 2' }];

test('publish chosen classes at a set time, and cancel a scheduled publish', async () => {
  const at = new Date(Date.now() + 2 * 86400_000).toISOString();
  api.getResultsBulkJobs.mockResolvedValue({ jobs: [{ id: 'j1', status: 'scheduled', publishAt: at, classIds: ['c2'], total: 1, createdAt: new Date().toISOString() }] });
  api.bulkPublishResults.mockResolvedValue({ success: true, message: '1 class will be published at the time you chose.' });
  api.cancelResultsBulkJob.mockResolvedValue({ success: true });
  const page = render(<ResultsDistributeBanner session="2026/2027" term="First Term" approvedCount={2} approvedClasses={classes} />);
  expect(await screen.findByText(/Scheduled: 1 class publish/)).toBeInTheDocument();
  expect(screen.getByText('JSS 2')).toBeInTheDocument();
  expectReadable(page.container, 'Publish results (scheduled)');

  fireEvent.click(screen.getByLabelText('Choose classes'));
  fireEvent.click(screen.getByLabelText('JSS 1'));
  fireEvent.click(screen.getByLabelText('At a date and time'));
  expectReadable(page.container, 'Publish results (choose and schedule)');
  fireEvent.click(screen.getByRole('button', { name: 'Schedule 1 approved' }));
  await waitFor(() => expect(api.bulkPublishResults).toHaveBeenCalledWith(expect.objectContaining({ session: '2026/2027', term: 'First Term', classIds: ['c1'], publishAt: expect.any(String) })));
  expect(await screen.findByText(/will be published at the time you chose/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(api.cancelResultsBulkJob).toHaveBeenCalledWith('j1'));
});

test('the whole school, now', async () => {
  api.getResultsBulkJobs.mockResolvedValue({ jobs: [] });
  api.bulkPublishResults.mockResolvedValue({ success: true });
  render(<ResultsDistributeBanner term="First Term" approvedCount={2} approvedClasses={classes} />);
  fireEvent.click(screen.getByRole('button', { name: 'Publish 2 approved' }));
  await waitFor(() => expect(api.bulkPublishResults).toHaveBeenCalledWith({ session: '', term: 'First Term' }));
});
