import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SchoolFeaturesPanel from './SchoolFeaturesPanel';
import * as modulesApi from '../../../shared/hooks/useSchoolModules';
import { isPathOff } from '../../../shared/hooks/useSchoolModules';

jest.mock('../../../shared/hooks/useSchoolModules', () => ({ __esModule: true, ...jest.requireActual('../../../shared/hooks/useSchoolModules'), fetchSchoolModules: jest.fn(), saveSchoolModules: jest.fn() }));

const modules = [
  { key: 'fees', group: 'Money', label: 'School fees and finance', description: 'Fees.', paths: ['fees'], on: true },
  { key: 'results', group: 'Teaching', label: 'Results and report cards', description: 'Results.', paths: ['results'], on: true },
  { key: 'hostel', group: 'School life', label: 'Hostel and boarding', description: 'Boarders.', paths: ['hostel'], on: false },
];

test('turned-off pages are matched by their path after the role', () => {
  expect(isPathOff('/roles/parent/results', ['results'])).toBe(true);
  expect(isPathOff('/roles/hos/results/approve', ['results'])).toBe(true);
  expect(isPathOff('/roles/hos/results-extra', ['results'])).toBe(false);
  expect(isPathOff('/roles/hos/fees?tab=x', ['results'])).toBe(false);
  expect(isPathOff('/settings', ['settings'])).toBe(false);
});

test('a fees-only school: everything off, fees back on, saved', async () => {
  modulesApi.fetchSchoolModules.mockResolvedValue({ success: true, editable: true, modules, offPaths: ['hostel'] });
  modulesApi.saveSchoolModules.mockResolvedValue({ success: true, editable: true, modules: modules.map(m => ({ ...m, on: m.key === 'fees' })), offPaths: ['results', 'hostel'] });
  render(<SchoolFeaturesPanel />);
  fireEvent.click(await screen.findByRole('button', { name: 'Turn everything off' }));
  fireEvent.click(screen.getByRole('checkbox', { name: /School fees and finance/ }));
  expect(screen.getByText('1 of 3 on')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save features' }));
  await waitFor(() => expect(modulesApi.saveSchoolModules).toHaveBeenCalledWith({ fees: true, results: false, hostel: false }));
  expect(await screen.findByText(/Nothing was deleted/)).toBeInTheDocument();
});

test('staff who cannot change features see them read-only', async () => {
  modulesApi.fetchSchoolModules.mockResolvedValue({ success: true, editable: false, modules, offPaths: ['hostel'] });
  render(<SchoolFeaturesPanel />);
  expect(await screen.findByText(/Only the Owner or Head of School/)).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: /Results/ })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Save features' })).toBeNull();
});
