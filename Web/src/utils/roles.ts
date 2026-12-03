import type { User } from '../types';

export const REVIEWER_ROLES = ['Admin', 'Department Head', 'Faculty'] as const;
export const ADMIN_ROLES = ['Admin', 'Department Head'] as const;
export const EXIT_SURVEY_ROLE = 'Exit Survey Reviewer';
export const ANALYTICS_VIEWER_ROLE = 'Analytics Viewer';

export const EXIT_SURVEY_EMAILS = [
  'kazim.sekeroglu@selu.edu',
  'kazim.sekeroglu@southeastern.edu',
  'ksekeroglu@selu.edu',
  'ksekeroglu@southeastern.edu',
];

export const EXIT_SURVEY_ALLOWED_EMAILS = [
  'galkadi@selu.edu',
  'galkadi@southeastern.edu',
  'alkadi@selu.edu',
  'alkadi@southeastern.edu',
  'ghassan.alkadi@selu.edu',
  'ghassan.alkadi@southeastern.edu',
  ...EXIT_SURVEY_EMAILS,
];

export const ADMIN_EMAILS = [
  'cs@southeastern.edu',
  'cs@selu.edu',
  'charlene.martin-nixon@southeastern.edu',
  'charlene.martin-nixon@selu.edu',
];

export const ANALYTICS_VIEWER_DIRECTORY: Record<string, string> = {
  ray: 'Ray DeJean',
  'cris.koutsougeras': 'Dr. Cris Koutsougeras',
  'matthew.mcnulty-2': 'Matthew McNulty',
  'paulo.regis': 'Dr. Paulo Regis',
  'steele.russell': 'Steele Russell',
  'allanagh.sewell': 'Allanagh Sewell',
  'omer.soysal': 'Dr. Omer Soysal',
  'christine.terranova': 'Christine Terranova',
  'quoc-nam.tran': 'Dr. Quoc-Nam Tran',
  'kuo-pao.yang': 'Dr. Kuo-Pao Yang',
};

export function findAnalyticsViewerName(email?: string): string | null {
  const clean = normalizeUserEmail(email);
  const [local, domain] = clean.split('@');
  if (!local || (domain !== 'southeastern.edu' && domain !== 'selu.edu')) {
    return null;
  }
  return ANALYTICS_VIEWER_DIRECTORY[local] || null;
}

export function isDirectoryStaffEmail(email?: string): boolean {
  const clean = normalizeUserEmail(email);
  if (!clean) return false;
  if (ADMIN_EMAILS.includes(clean) || EXIT_SURVEY_ALLOWED_EMAILS.includes(clean)) {
    return true;
  }
  const [local, domain] = clean.split('@');
  if (
    (domain === 'southeastern.edu' || domain === 'selu.edu') &&
    (local === 'bonnie.achee' || local === 'bachee')
  ) {
    return true;
  }
  return Boolean(findAnalyticsViewerName(clean));
}

export function sanitizeRoles(rawRoles: unknown): string[] {
  const rolesArray = Array.isArray(rawRoles)
    ? rawRoles
    : typeof rawRoles === 'string'
      ? [rawRoles]
      : [];
  return rolesArray.filter((r): r is string => typeof r === 'string' && r !== 'Dean');
}

export function normalizeUserEmail(email?: string): string {
  return (email || '').trim().toLowerCase();
}

export function isAdminUser(user: User | null | undefined): boolean {
  if (!user) return false;
  const email = normalizeUserEmail(user.email);
  return Boolean(user.roles?.includes('Admin')) || ADMIN_EMAILS.includes(email);
}

export function isDepartmentHeadUser(user: User | null | undefined): boolean {
  if (!user) return false;
  return isAdminUser(user) || Boolean(user.roles?.includes('Department Head'));
}

export function hasReviewerRole(roles?: string[]): boolean {
  return Boolean(roles?.some((r) => (REVIEWER_ROLES as readonly string[]).includes(r)));
}

export function isExitSurveyOnly(roles?: string[]): boolean {
  return Boolean(roles?.includes(EXIT_SURVEY_ROLE) && !hasReviewerRole(roles));
}

export function isAnalyticsOnly(roles?: string[]): boolean {
  return Boolean(
    (roles?.includes(ANALYTICS_VIEWER_ROLE) || roles?.includes(EXIT_SURVEY_ROLE)) &&
    !hasReviewerRole(roles)
  );
}

export function canAccessExitSurvey(user: User | null | undefined): boolean {
  if (!user) return false;
  const email = normalizeUserEmail(user.email);
  if (EXIT_SURVEY_ALLOWED_EMAILS.includes(email)) return true;
  return Boolean(user.roles?.includes(EXIT_SURVEY_ROLE));
}

/**
 * Validates whether the signed-in user is authorized to access the Computer Science
 * placement and outcomes analytics console:
 * - Admin (cs@southeastern.edu / 'Admin' role)
 * - CS Department Head ('Department Head' role)
 * - CS Faculty ('Faculty' role)
 * - Analytics Viewer / Exit Survey Reviewer
 */
export function canAccessAnalytics(user: User | null | undefined): boolean {
  if (!user) return false;
  if (isDepartmentHeadUser(user)) return true;
  if (
    user.roles?.includes('Faculty') ||
    user.roles?.includes(ANALYTICS_VIEWER_ROLE) ||
    user.roles?.includes(EXIT_SURVEY_ROLE)
  ) {
    return true;
  }
  return false;
}
