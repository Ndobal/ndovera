import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import bursarConfig from './config/bursarConfig';
import StaffSettingsPage from './shared/StaffSettingsPage';
import SchoolNewsroomPage from '../../features/school/components/SchoolNewsroomPage';
import StaffAiAssistantPage from '../../features/ai/components/StaffAiAssistantPage';
import SimpleFees from '../../features/finance/simple/SimpleFees';
import FeesManagementBoard from '../../features/school/components/FeesManagementBoard';
import FeeReceiptsBoard from '../../features/school/components/FeeReceiptsBoard';

// The bursar's dashboard: fees and nothing else. Online payments, wallets, practice passes and
// parent notifications are shared pages reached from the sidebar.
export default function BursarDashboard() {
  const location = useLocation();
  const sectionKey = location.pathname.split('/').filter(Boolean)[2] || 'overview';

  if (sectionKey === 'newsroom') return <SchoolNewsroomPage viewerRole="bursar" dashboardLabel={bursarConfig.roleTitle} />;
  // Old links to the accountant's fee pages land here.
  if (sectionKey === 'billing' || sectionKey === 'term-fees') return <Navigate to="/roles/bursar" replace />;
  if (!bursarConfig.sections[sectionKey]) return <Navigate to="/roles/bursar" replace />;

  if (sectionKey === 'settings') {
    return <StaffSettingsPage title="Profile & Settings" subtitle="Update your profile details." dashboardLabel={bursarConfig.roleTitle} watermarkText="Bursar Settings" />;
  }
  if (sectionKey === 'fees') return <FeesManagementBoard initialFinanceTab="fees" />;
  if (sectionKey === 'receipts') return <FeeReceiptsBoard />;
  if (sectionKey === 'ai-assistant') return <StaffAiAssistantPage roleKey="bursar" roleTitle={bursarConfig.roleTitle} />;
  return <div className="mx-auto max-w-7xl p-4 md:p-8"><SimpleFees /></div>;
}
