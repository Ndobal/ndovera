import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import accountantConfig from './config/accountantConfig';
import StaffSettingsPage from './shared/StaffSettingsPage';
import SchoolNewsroomPage from '../../features/school/components/SchoolNewsroomPage';
import PayrollManagementBoard from '../../features/school/components/PayrollManagementBoard';
import StaffAiAssistantPage from '../../features/ai/components/StaffAiAssistantPage';
import OwnerFinance from './owner/OwnerFinance';
import SimpleFees from '../../features/finance/simple/SimpleFees';
import FeeReceiptsBoard from '../../features/school/components/FeeReceiptsBoard';
import FinanceReconciliationBoard from '../../features/school/components/FinanceReconciliationBoard';
import TuckShopFinanceBoard from '../../features/school/components/TuckShopFinanceBoard';
import SchoolAuditTrailPage from '../../features/school/components/SchoolAuditTrailPage';

export default function AccountantDashboard() {
  const location = useLocation();
  const pathParts = location.pathname.split('/').filter(Boolean);
  const sectionKey = pathParts[2] || 'overview';

  if (sectionKey === 'newsroom') {
    return <SchoolNewsroomPage viewerRole="accountant" dashboardLabel={accountantConfig.roleTitle} />;
  }

  // The fee pages moved to the bursar; old links open the fee records.
  if (['billing', 'term-fees', 'fees'].includes(sectionKey)) {
    return <Navigate to="/roles/accountant/fee-records" replace />;
  }

  const section = accountantConfig.sections[sectionKey];

  if (!section) {
    return <Navigate to="/roles/accountant" replace />;
  }

  if (sectionKey === 'settings') {
    return (
      <StaffSettingsPage
        title="Profile & Settings"
        subtitle="Update your accountant profile details used across finance and payroll workflows."
        dashboardLabel={accountantConfig.roleTitle}
        watermarkText="Accountant Settings"
      />
    );
  }

  if (sectionKey === 'payroll') {
    return <PayrollManagementBoard canApprove={false} />;
  }

  if (sectionKey === 'overview') {
    return <OwnerFinance initialTab="Income & Expenditure" />;
  }

  // Fee records to read: the server gives the accountant no fee or payment buttons (the bursar has them).
  if (sectionKey === 'fee-records') {
    return <div className="mx-auto max-w-7xl p-4 md:p-8"><SimpleFees /></div>;
  }

  if (sectionKey === 'receipts') {
    return <FeeReceiptsBoard />;
  }

  if (sectionKey === 'expenses') {
    return <OwnerFinance initialTab="Expenditure" />;
  }

  if (sectionKey === 'reconciliation') {
    return <FinanceReconciliationBoard />;
  }

  if (sectionKey === 'tuck-shop') {
    return <TuckShopFinanceBoard />;
  }

  if (sectionKey === 'reports') {
    return <OwnerFinance initialTab="Income & Expenditure" />;
  }

  if (sectionKey === 'ai-assistant') {
    return <StaffAiAssistantPage roleKey="accountant" roleTitle={accountantConfig.roleTitle} />;
  }

  return <SchoolAuditTrailPage roleLabel={accountantConfig.roleTitle} title={section.title} subtitle={section.subtitle} />;
}
