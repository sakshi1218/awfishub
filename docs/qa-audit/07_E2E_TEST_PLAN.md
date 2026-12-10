# E2E test plan

## Current execution constraint

This is an executable test design, not a claim of execution. Browser framework is absent; no dependencies were installed. No approved browser environment/test identities were supplied. PostgreSQL mutation tests must use the existing opt-in guarded harness and a confirmed disposable target. No ordinary `.env*` database target was used.

## Test suite design

| ID range | Coverage | Priority | Status |
|---|---|---|---|
| AUTH-001–012 | Login, invalid credentials, return path, confirmation, password, logout, expired session, unlinked/inactive user, linking lifecycle, TDS isolation | P0 | Anonymous smoke only; authenticated cases BLOCKED pending owner-approved synthetic accounts (see `20_TEST_ACCOUNT_PROVISIONING.md`) |
| RBAC-001–016 | Roles/grants, self/last-founder, expiry, direct page/API, department scope, hidden controls vs server denial, runtime DB role | P0 | Unit suites exist; browser and DB suites NOT RUN here |
| ORG-001–010 | Employee/department CRUD, status, hierarchy, head/reporting, duplicate/cycle/invalid IDs | P0 | API/unit tests exist; full E2E NOT RUN |
| WORK-001–014 | Task create/assign/transition/comment/rework, daily report, meeting/action item, conversion lock | P0/P1 | Conversion expected locked; remainder NOT RUN |
| TIME-001–012 | Attendance, repeat check-in/out, timezone edges, correction gate, leave gate | P0 | Leave/correction phase requirements; NOT RUN |
| CRM-001–014 | College/contact dedupe, lead/follow-up, visit, agreement, FDP, performance access | P1 | Some APIs deliberately locked; NOT RUN |
| LMS-001–010 | Catalogue/detail, batch, enrollment, attendance, assessment, progress and learner view | P1 | Many views demo-backed; persistence tests BLOCKED pending business scope/backend |
| ACC-001–010 | Accounts prototype labels, TDS auth/access/records/history/lockout | P0/P1 | TDS API tests possible only in safe env; browser NOT RUN |
| ASSET-001–008 | Category, asset, assignment, transfer, return, maintenance/history | P1 | Domain tests exist; DB/browser NOT RUN |
| PROJ-001–008 | Proposal, review, membership, status, owner/reviewer restrictions, history | P1 | NOT RUN |
| CONTENT-001–008 | Media/podcast lifecycle, publisher separation, URL and archive | P1 | NOT RUN |
| REPORT-001–008 | Scope/filter/empty/export/XLSX/PDF/formula safety | P1 | NOT RUN |
| NAV-001–020 | Every declared/sidebar/internal link by role; unsupported catch-all path; redirects | P1 | NOT RUN |
| UX-001–012 | Responsive widths, theme, keyboard, dialogs, empty/loading/error, contrast | P2 | NOT RUN; Playwright is available but browser inspection requires persona setup and explicit scenarios |

## Representative executable cases

| ID | Preconditions / role | Steps | Expected result | Evidence |
|---|---|---|---|---|
| AUTH-001 | Anonymous browser | Visit `/employees`, then login and return | Redirect to login; protected content appears only after valid identity | URL, screenshot, `/api/me` sanitized response |
| AUTH-006 | Linked active test employee | Logout, navigate back, request protected API | Session cleared and access denied | Browser trace without storage state; response status |
| AUTH-009 | Authorized link manager and unlinked employee | Issue token, redeem once, replay | One link and one consumed token; replay rejected; audit excludes raw token | API, DB row hashes only, UI refresh |
| RBAC-005 | User without relevant permission | Direct URL and direct API mutation | UI may hide action; server denies request and writes nothing | Status/body redacted, DB before/after |
| ORG-004 | Authorized HR/admin fixture | Reassign department/reporting manager | Employee and history change atomically; invalid cycle denied | API, DB and audit history |
| WORK-003 | Employee + manager fixtures | Assign task, progress, submit, request changes, resubmit, approve | Valid state transitions and scoped visibility; refresh preserves state | API, task and comment DB rows |
| WORK-012 | Meeting participant | Attempt action-item conversion | Current endpoint returns locked denial until approved | API response and no Task row |
| TIME-001 | Active employee, fixed date/timezone | Check in, check out, repeat both | First valid events persist; duplicates rejected | API and Attendance row |
| TIME-010 | Any leave requester | Submit leave through active API | Locked/denied while documented prerequisite gate remains | API result; no LeaveRequest row |
| CRM-002 | Sales employee | Create duplicate college/contact variants | Approved dedupe policy enforced; until specified, record behavior documented as unresolved | API and DB query |
| ASSET-004 | Asset admin and active employee | Assign, transfer, return | Current holder and append-only custody history agree | API and history rows |
| PROJ-003 | Project owner and separate reviewer | Owner attempts own review; reviewer approves | Owner review denied; reviewer decision and activity recorded | API and DB records |
| CONTENT-003 | Author and publisher | Author attempts self-publish; separate publisher publishes | State machine and separation rules enforced | API and media history fields |
| REPORT-005 | Department-scoped manager | Export report with another department data present | Export contains only authorized scope and safe cell values | Download hash/parsed workbook |
| NAV-003 | Each supported role | Activate every visible nav item | Each item resolves to expected route or explicit unavailable state | Role-route matrix and screenshots |

## Browser matrix after authorization

Chromium full release suite; Firefox/WebKit smoke; viewport widths 1920, 1440, 1280, 1024, 768, 390; light/dark mode if available. Do not claim coverage until execution evidence is captured. No browser setup has been performed in this audit.
