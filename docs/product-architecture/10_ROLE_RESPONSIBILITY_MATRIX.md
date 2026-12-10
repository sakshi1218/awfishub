# Proposed role responsibility matrix

This is a future business proposal. The current authorization map and implemented role entry points are documented separately. Names here express job responsibilities. They do not imply an existing first-class RBAC role, bundle, eligible dashboard, or grant. [Current Founder permissions](./05_FOUNDER_PERMISSIONS_ANALYSIS.md) · [Current dashboard coverage](./07_EXISTING_ROLE_DASHBOARDS.md)

| Code | Proposed access |
|---|---|
| F | Full management within the named business domain and approved policy. |
| S | Scoped management for assigned department, team, portfolio or case. |
| A | Approval only for an explicitly assigned step; include access to evidence needed for that decision. |
| R | Read only within policy; use aggregate views and restricted fields in sensitive domains. |
| P | Personal access only, including own submissions where appropriate. |
| — | No access by this job category alone. |

## Leadership and sales

| Domain | Founder | Director | HR | Operations Head | Manager | Sales Director | Sales Executive |
|---|---|---|---|---|---|---|---|
| Executive KPIs and company reports | R | S | S | S | S | S | P |
| Employee directory and onboarding | R | R | F | R | S | R | P |
| Identity verification and sensitive exceptions | A | — | S | — | — | — | — |
| Account invitation and linking | R | — | S | — | — | — | P |
| RBAC policy, assignments and governance | A | R | S | R | — | — | — |
| Departments, staffing and reporting lines | A | S | S | S | R | R | — |
| Attendance, leave and corrections | R | S | S | S | A | S | P |
| Tasks, projects and meetings | R | S | S | F | S | S | P |
| Sales CRM, partnerships and agreements | R | S | — | R | S | F | S |
| Telecaller queues and referrals | R | S | — | R | S | S | S |
| Counseling and admissions | R | S | — | R | S | R | — |
| Training, LMS and student outcomes | R | S | — | R | S | R | — |
| Finance, expenses and budgets | R | S | S | S | A | S | P |
| Payroll and tax | A | — | S | — | — | — | — |
| Media, marketing and Podcast | R | S | — | R | S | R | — |
| Documents and assets | R | S | S | F | S | S | P |
| Audit and business controls | R | S | S | S | — | — | — |
| Personal workspace and notifications | P | P | P | P | P | P | P |

## Specialists and employees

| Domain | Telecaller | Counselor | Trainer | Finance | Media | General Employee | Intern |
|---|---|---|---|---|---|---|---|
| Executive KPIs and company reports | P | P | P | S | S | — | — |
| Employee directory and onboarding | P | P | P | P | P | P | P |
| Identity verification and sensitive exceptions | — | — | — | — | — | — | — |
| Account invitation and linking | P | P | P | P | P | P | P |
| RBAC policy, assignments and governance | — | — | — | — | — | — | — |
| Departments, staffing and reporting lines | — | — | — | — | — | — | — |
| Attendance, leave and corrections | P | P | P | P | P | P | P |
| Tasks, projects and meetings | P | P | P | P | S | P | P |
| Sales CRM, partnerships and agreements | S | S | — | R | — | — | — |
| Telecaller queues and referrals | S | S | — | — | — | — | — |
| Counseling and admissions | S | S | R | — | — | — | — |
| Training, LMS and student outcomes | — | S | S | R | — | P | P |
| Finance, expenses and budgets | P | P | P | F | P | P | P |
| Payroll and tax | P | P | P | F | P | P | — |
| Media, marketing and Podcast | — | — | — | R | S | — | — |
| Documents and assets | P | P | P | P | S | P | P |
| Audit and business controls | — | — | — | S | — | — | — |
| Personal workspace and notifications | P | P | P | P | P | P | P |

Founder approvals are thresholds and policy exceptions, including protected governance. Assign routine RBAC execution to a specifically authorized administrator and retain segregation of duties for sensitive grants. HR scoped access on verification is evidence collection and request preparation. HR scoped RBAC is role request and onboarding coordination, gated if assignment is authorized. Run payroll approval and processing as separate duties. Founder read access to Finance is aggregate by default, with a separately assigned approval for material expenses. Counselors and Trainers share only assigned learner and referral context. Interns see their own work and training only unless another grant exists. Give accountable Finance and HR staff duty-specific scopes with access logs.

[Business ownership and disposition](./11_KEEP_IMPROVE_DELEGATE_MERGE_REMOVE.md) · [Recommendations](./12_FOUNDER_WORKSPACE_RECOMMENDATIONS.md)
