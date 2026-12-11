import React from 'react';
import { render, screen } from '@testing-library/react';
import TeacherCAScoreSheet from './TeacherCAScoreSheet';
import { getTeacherScoreSheetWithCache } from '../service/resultEngineService';
import { getResultPublishLog } from '../../school/services/schoolApi';

jest.mock('../service/resultEngineService', () => ({ ...jest.requireActual('../service/resultEngineService'), getTeacherScoreSheetWithCache: jest.fn() }));
jest.mock('../../school/services/schoolApi', () => ({ ...jest.requireActual('../../school/services/schoolApi'), getResultPublishLog: jest.fn(), getSubjectGroups: jest.fn(() => Promise.resolve({ groups: [] })) }));
jest.mock('../../classroom/classroomService', () => ({ getAssignedClasses: jest.fn(() => Promise.resolve({ classes: [] })), removeStudentFromSubject: jest.fn(), restoreStudentToSubject: jest.fn() }));

const sheet = (permissions, batch) => ({
  sheet: {
    classId: 'jss1', classroom: { id: 'jss1', className: 'JSS 1' }, mode: 'live', permissions, students: [{ id: 's-1', name: 'Ada', rows: [] }], subjects: [],
    batch: { classId: 'jss1', sessionName: '2026/2027', termName: 'First Term', ...batch }, published: batch.status === 'published', caSubmissions: [], missingScores: [], broadsheet: [],
  },
});

beforeEach(() => { getResultPublishLog.mockResolvedValue({ log: [] }); });

test('the HoS opening a published class sees Unpublish and Republish at the top of its score sheet', async () => {
  getTeacherScoreSheetWithCache.mockResolvedValue(sheet({ canApproveClass: true }, { status: 'published', publicationCount: 2, firstPublishedAt: '2026-12-01T10:00:00Z', publishedAt: '2026-12-01T10:00:00Z' }));
  render(<TeacherCAScoreSheet fixedClassId="jss1" fixedClassName="JSS 1" />);
  expect(await screen.findByText('Unpublish JSS 1')).toBeInTheDocument();
  expect(screen.getByText('Republish JSS 1')).toBeInTheDocument();
  expect(screen.getByText('Unpublish whole school')).toBeInTheDocument();
});

test('a teacher, or a class never published, does not see them', async () => {
  getTeacherScoreSheetWithCache.mockResolvedValue(sheet({ canApproveClass: false }, { status: 'published', publicationCount: 2, firstPublishedAt: '2026-12-01T10:00:00Z' }));
  const { unmount } = render(<TeacherCAScoreSheet fixedClassId="jss1" fixedClassName="JSS 1" />);
  await screen.findAllByText(/JSS 1/);
  expect(screen.queryByText('Republish JSS 1')).toBeNull();
  unmount();
  getTeacherScoreSheetWithCache.mockResolvedValue(sheet({ canApproveClass: true }, { status: 'submitted' }));
  render(<TeacherCAScoreSheet fixedClassId="jss1" fixedClassName="JSS 1" />);
  await screen.findAllByText(/JSS 1/);
  expect(screen.queryByText('Republish JSS 1')).toBeNull();
});
