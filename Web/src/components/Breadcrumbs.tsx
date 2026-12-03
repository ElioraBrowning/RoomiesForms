import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  hasReviewerRole,
  isAnalyticsOnly,
  isExitSurveyOnly,
} from '../utils/roles';

interface Crumb {
  label: string;
  path?: string;
}

const FORM_TITLES: Record<string, string> = {
  '1': 'CS 401: Internship Application',
  'CS401': 'CS 401: Internship Application',
  '2': 'CS 402: Internship Employer Agreement',
  'CS402': 'CS 402: Internship Employer Agreement',
  '3': "CS 403: Student's Measurable Learning Objectives",
  'CS403': "CS 403: Student's Measurable Learning Objectives",
  '4': "CS 404: Student's Time & Wage Report",
  'CS404': "CS 404: Student's Time & Wage Report",
  '5': 'CS 405: Computer Science Internship Weekly Activity Log',
  'CS405': 'CS 405: Computer Science Internship Weekly Activity Log',
  '6': "CS 410: Student's Evaluation of Internship Employer",
  'CS410': "CS 410: Student's Evaluation of Internship Employer",
  '7': "CS 420: Employer's Evaluation of the Computer Science Internship Student",
  'CS420': "CS 420: Employer's Evaluation of the Computer Science Internship Student",
  '8': 'Department of Computer Science Exit Survey',
  'ExitSurvey': 'Department of Computer Science Exit Survey',
};

function resolveFormTitle(formId: string): string {
  const direct = FORM_TITLES[formId];
  if (direct) return direct;
  const upper = formId.trim().toUpperCase();
  const entry = Object.entries(FORM_TITLES).find(([k]) => k.toUpperCase() === upper);
  return entry ? entry[1] : `Form #${formId}`;
}

export default function Breadcrumbs() {
  const location = useLocation();
  const { user } = useAuth();
  const pathname = location.pathname;

  const isReviewer = hasReviewerRole(user?.roles);
  const exitOnly = isExitSurveyOnly(user?.roles);
  const analyticsOnly = isAnalyticsOnly(user?.roles);

  const homePath = exitOnly
    ? '/exit-survey-results'
    : analyticsOnly
      ? '/analytics'
      : '/dashboard';

  const dashboardLabel = isReviewer ? 'Review Queue' : 'Dashboard';
  const baseCrumbs: Crumb[] =
    exitOnly || analyticsOnly
      ? [{ label: 'Home', path: homePath }]
      : [
          { label: 'Home', path: '/dashboard' },
          { label: dashboardLabel, path: '/dashboard' },
        ];

  const getCrumbs = (): Crumb[] => {
    // 1. Dashboard
    if (pathname === '/dashboard' || pathname === '/') {
      return [
        { label: 'Home', path: homePath },
        { label: dashboardLabel },
      ];
    }

    // 2. Profile
    if (pathname === '/profile') {
      return [...baseCrumbs, { label: 'My Profile' }];
    }

    // 3. Assignments
    if (pathname === '/assignments') {
      return [...baseCrumbs, { label: 'Assign Forms' }];
    }

    // 4. Analytics
    if (pathname === '/analytics') {
      return [
        ...(exitOnly || analyticsOnly ? [{ label: 'Home', path: homePath }] : baseCrumbs),
        { label: 'Placement Analytics' },
      ];
    }

    // 5. Exit Survey Results (canonical route)
    if (pathname === '/exit-survey-results') {
      if (exitOnly) {
        return [
          { label: 'Home', path: '/exit-survey-results' },
          { label: 'Exit Survey Results' },
        ];
      }
      return [...baseCrumbs, { label: 'Exit Survey Results' }];
    }

    // 6. Form Builder
    if (pathname === '/forms/builder') {
      return [...baseCrumbs, { label: 'Form Builder' }];
    }

    // 7. Form Results (/forms/:formId/results)
    const resultsMatch = pathname.match(/^\/forms\/([^/]+)\/results$/);
    if (resultsMatch) {
      const formId = resultsMatch[1];
      const formTitle = resolveFormTitle(formId);
      if (exitOnly) {
        return [
          { label: 'Home', path: '/exit-survey-results' },
          { label: `${formTitle} — Results` },
        ];
      }
      return [...baseCrumbs, { label: `${formTitle} — Results` }];
    }

    // 8. Form View
    const formMatch = pathname.match(/^\/forms\/([^/]+)$/);
    if (formMatch) {
      const formId = formMatch[1];
      const formTitle = resolveFormTitle(formId);
      return [...baseCrumbs, { label: formTitle }];
    }

    // 9. Submissions Review
    const subMatch = pathname.match(/^\/submissions\/([^/]+)$/);
    if (subMatch) {
      const subId = subMatch[1];
      return [...baseCrumbs, { label: `Submission #${subId}` }];
    }

    // Fallback: Generic dynamic path generator
    const segments = pathname.split('/').filter(Boolean);
    const crumbs: Crumb[] = [...baseCrumbs];

    let currentPath = '';
    segments.forEach((seg, idx) => {
      currentPath += `/${seg}`;
      const isLast = idx === segments.length - 1;
      const formatted = seg.charAt(0).toUpperCase() + seg.slice(1).replace(/[-_]/g, ' ');
      crumbs.push({
        label: formatted,
        path: isLast ? undefined : currentPath,
      });
    });

    return crumbs;
  };

  const crumbs = getCrumbs();

  return (
    <nav className="breadcrumbs-bar" aria-label="Breadcrumb Navigation">
      <div className="breadcrumbs-container">
        <ol className="breadcrumbs-list">
          {crumbs.map((crumb, idx) => {
            const isLast = idx === crumbs.length - 1;
            return (
              <li key={`${crumb.label}-${idx}`} className="breadcrumbs-item">
                {idx > 0 && (
                  <span className="breadcrumbs-arrow" aria-hidden="true">
                    <svg
                      width="7"
                      height="11"
                      viewBox="0 0 7 11"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path
                        d="M1 1.5L5.5 5.5L1 9.5"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                )}
                {crumb.path && !isLast ? (
                  <Link to={crumb.path} className="breadcrumbs-link">
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="breadcrumbs-current" aria-current="page">
                    {crumb.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}
