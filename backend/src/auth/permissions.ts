export const PERMISSIONS = {
  DASHBOARD_READ: 'dashboard:read',
  SUBSCRIBERS_READ: 'subscribers:read',
  SUBSCRIBERS_WRITE: 'subscribers:write',
  INVOICES_READ: 'invoices:read',
  PAYMENTS_READ: 'payments:read',
  PAYMENTS_CREATE: 'payments:create',
  SMS_READ: 'sms:read',
  RECON_READ: 'reconciliation:read',
  RECON_RUN: 'reconciliation:run',
  RECON_RESOLVE: 'reconciliation:resolve',
  LEAKS_READ: 'leaks:read',
  LEAKS_WRITE: 'leaks:write',
  USSD_USE: 'ussd:use',
  SIMULATOR_USE: 'simulator:use',
  SIMULATOR_CONTROL: 'simulator:control',
  AUDIT_READ: 'audit:read',
  USERS_MANAGE: 'users:manage',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const P = PERMISSIONS;

export const ROLE_DEFINITIONS: { name: 'ADMIN' | 'SUPERVISOR' | 'AGENT'; label: string; permissions: string[] }[] = [
  { name: 'ADMIN', label: 'Administrateur', permissions: ['*'] },
  {
    name: 'SUPERVISOR',
    label: 'Superviseur',
    permissions: [
      P.DASHBOARD_READ, P.SUBSCRIBERS_READ, P.SUBSCRIBERS_WRITE, P.INVOICES_READ, P.PAYMENTS_READ, P.PAYMENTS_CREATE,
      P.SMS_READ, P.RECON_READ, P.RECON_RUN, P.RECON_RESOLVE, P.LEAKS_READ, P.LEAKS_WRITE, P.USSD_USE,
      P.SIMULATOR_USE, P.SIMULATOR_CONTROL, P.AUDIT_READ,
    ],
  },
  {
    name: 'AGENT',
    label: 'Agent',
    permissions: [
      P.DASHBOARD_READ, P.SUBSCRIBERS_READ, P.INVOICES_READ, P.PAYMENTS_READ, P.SMS_READ, P.RECON_READ, P.RECON_RESOLVE,
      P.LEAKS_READ, P.LEAKS_WRITE, P.USSD_USE, P.SIMULATOR_USE,
    ],
  },
];

export function hasPermission(granted: string[], needed: string): boolean {
  return granted.includes('*') || granted.includes(needed);
}
