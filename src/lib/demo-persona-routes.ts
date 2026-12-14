// M14: routes whose page tree presents the DEMO PERSONA's identity or workflows (it reads currentEmployee,
// currentRole or getVisible* from AppContext: attendance check-in, leave requests, document uploads, "my" tasks,
// meetings, notifications, persona-attributed record creation, ...). Outside an active, eligible demo preview, these
// routes are blocked for ordinary employees. A verified RBAC Founder may enter using the real employee projection
// in AppContext; API requests still authorize the real session server-side.
//
// Deliberate exceptions (reviewed; they read the persona but present no persona workflow in neutral mode):
//   /accounts   - already shows its own "no access" screen when the persona is not the Chairperson (hosts real TDS).
//   /admin      - AdminWorkspaceRoute selects the verified Admin workspace or the explicitly selected mock preview.
//   /innovation - reads the persona id only to choose the back link.
//   /settings   - mock permission matrix; its default role no longer comes from the persona outside preview.
//   /, /dashboard, /overview - the dashboard dispatcher (real identity, verified mapping) in src/app/page.tsx.
export const DEMO_PERSONA_ROUTES: readonly string[] = [
  '/assets',
  '/attendance',
  '/campaigns',
  '/daily-reports',
  '/departments',
  '/documents',
  '/education',
  '/fdp-sessions',
  '/leave',
  '/media',
  '/meetings',
  '/my-learning',
  '/my-profile',
  '/my-projects',
  '/my-reports',
  '/my-tasks',
  '/notifications',
  '/reports',
  '/tasks',
  '/telecaller',
  '/workspaces',
];

export function requiresDemoPersona(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return DEMO_PERSONA_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}
