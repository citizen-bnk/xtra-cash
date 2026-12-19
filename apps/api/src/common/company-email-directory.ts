import type { Role } from '@xtra/shared';

export type CompanyDepartment = {
  key: string;
  label: string;
  description: string;
  email: string;
  roles: Role[];
  public: boolean;
};

const customerRoles: Role[] = ['CONSUMER', 'LENDER', 'AFFILIATE', 'SALES_REP', 'ADMIN', 'SUPER_ADMIN'];
const lenderAndOfficeRoles: Role[] = ['LENDER', 'ADMIN', 'SUPER_ADMIN'];
const officeRoles: Role[] = ['ADMIN', 'SUPER_ADMIN'];
const directorRoles: Role[] = ['SUPER_ADMIN'];

/** Server-side directory: private operational addresses are never returned to the browser. */
export const COMPANY_EMAIL_DIRECTORY: readonly CompanyDepartment[] = [
  { key: 'support', label: 'Customer support', description: 'Login help, how-to questions and existing requests.', email: 'support@xtra-cash.com', roles: customerRoles, public: true },
  { key: 'partners', label: 'Partnerships', description: 'Lender, payment-provider and integration enquiries.', email: 'partners@xtra-cash.com', roles: ['LENDER', 'ADMIN', 'SUPER_ADMIN'], public: true },
  { key: 'finance', label: 'Finance & reconciliation', description: 'Invoices, billing questions and settlement discrepancies.', email: 'finance@xtra-cash.com', roles: lenderAndOfficeRoles, public: false },
  { key: 'complaints', label: 'Formal complaint', description: 'A complaint or dispute that needs investigation and a written response.', email: 'complaints@xtra-cash.com', roles: customerRoles, public: true },
  { key: 'security', label: 'Security report', description: 'Phishing, suspected account compromise or a security vulnerability. Never include passwords or codes.', email: 'security@xtra-cash.com', roles: customerRoles, public: true },
  { key: 'privacy', label: 'Privacy request', description: 'Request access to or correction of your personal information.', email: 'privacy@xtra-cash.com', roles: customerRoles, public: false },
  { key: 'compliance', label: 'Compliance & due diligence', description: 'Regulatory and provider due-diligence correspondence.', email: 'compliance@xtra-cash.com', roles: lenderAndOfficeRoles, public: false },
  { key: 'developers', label: 'Developer operations', description: 'App releases, store reviews and integration support.', email: 'developers@xtra-cash.com', roles: officeRoles, public: false },
  { key: 'social', label: 'Social media administration', description: 'Brand account administration, verification and recovery.', email: 'social@xtra-cash.com', roles: officeRoles, public: false },
  { key: 'director', label: 'Director / account owner', description: 'Board matters and approvals requiring the director’s sign-off.', email: 'pule@xtra-cash.com', roles: directorRoles, public: false },
];

export function visibleCompanyDepartments(roles: Role[]) {
  return COMPANY_EMAIL_DIRECTORY.filter(item => item.roles.some(role => roles.includes(role)))
    .map(({ key, label, description }) => ({ key, label, description }));
}

export function companyDepartmentFor(key: string, roles: Role[]) {
  const item = COMPANY_EMAIL_DIRECTORY.find(row => row.key === key);
  return item && item.roles.some(role => roles.includes(role)) ? item : null;
}

export function companySender(key: CompanyDepartment['key'] = 'support') {
  const department = COMPANY_EMAIL_DIRECTORY.find(row => row.key === key)!;
  const names: Record<CompanyDepartment['key'], string> = {
    support: 'Customer Support', partners: 'Partnerships', finance: 'Finance', complaints: 'Complaints',
    security: 'Security', privacy: 'Privacy', compliance: 'Compliance', developers: 'Developer Operations',
    social: 'Social Media Administration', director: 'Director',
  };
  return `XTRA-CASH ${names[key]} <${department.email}>`;
}

export function companyAddress(key: CompanyDepartment['key'] = 'support') {
  return COMPANY_EMAIL_DIRECTORY.find(row => row.key === key)!.email;
}

