# AWfisHub Employee Batch 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete employee daily report, assigned task, meetings, and notification workflows using existing scoped APIs.

**Architecture:** Replace the four employee route placeholders with client pages that use verified identity capabilities and existing API endpoints. Keep mutations limited to currently supported self-service actions, use the existing dashboard refresh event after successful mutations, and have the Employee sidebar load its own unread count from `/api/notifications`.

**Tech Stack:** Next.js App Router, React, TypeScript, existing `/api` routes, node:test, ESLint.

**Spec:** AWfisHub — Employee Batch 2: Daily Work Management (user request, 2026-12-13).

## Global Constraints

- No migrations, permissions, duplicate backend implementations, or unrelated Founder/Admin/HR changes.
- Preserve all existing committed and uncommitted changes; do not commit or push.
- Use verified identity and existing RBAC/RLS scopes; do not use browser storage or mock records.
- Keep employee functionality under `/employee/workspace` and preserve unavailable states when an existing capability is absent.

## Review Focus

- Missing capability: page must not call the endpoint and must show the section unavailable.
- Own-scope enforcement: report/notification requests must identify no other employee; task list must request assigned-only rows; meetings must rely on the actor-scoped API.
- Task authority: employee updates may contain only supported status/progress fields and comments, never assignment or manager fields.
- Duplicate daily report: surface API conflict and leave the existing report intact.
- Notification links: map only known internal workflows and never follow arbitrary URLs.

---

### Task 1: Add workflow scope regression tests

**Files:**
- Create: `src/lib/employee-workspace-batch2.test.ts`
- Test: same file

**Interfaces:**
- Reads route source and asserts permission gates, scoped endpoints, refresh behavior, and no placeholder rendering.

- [x] Write tests covering the four routes, notification ownership and safe workflow links, employee task field limitations, and refresh hooks.
- [x] Run the focused test and confirm it fails against the placeholders.
- [x] Keep assertions aligned to existing APIs and authorization names.

### Task 2: Implement reports and assigned tasks

**Files:**
- Modify: `src/app/employee/workspace/reports/page.tsx`
- Modify: `src/app/employee/workspace/tasks/page.tsx`

**Interfaces:**
- Reports use `/api/daily-reports` and `/api/daily-reports/[id]` with `dailyreports.view` and `dailyreports.submit`.
- Tasks use `/api/tasks?mine=assigned` and `/api/tasks/[id]` with `tasks.view` and `tasks.update_assigned`.

- [x] Implement loading, error, empty, unavailable, list/search/filter, and details states.
- [x] Implement existing report create/edit rules and only existing assignee task status/progress/comment actions.
- [x] Dispatch `EMPLOYEE_DASHBOARD_REFRESH_EVENT` after successful mutations.
- [x] Run the regression tests, TypeScript, and focused ESLint for these pages.

### Task 3: Implement meetings and notifications

**Files:**
- Modify: `src/app/employee/workspace/meetings/page.tsx`
- Modify: `src/app/employee/workspace/notifications/page.tsx`
- Modify: `src/components/layout/Sidebar.tsx`
- Modify: `src/components/dashboard/EmployeeDashboardOverview.tsx`

**Interfaces:**
- Meetings use actor-scoped `/api/meetings` and `/api/meetings/[id]`, requiring `meetings.view`.
- Notifications use own-scoped `/api/notifications`, requiring `notifications.view_own`; PATCH only uses its supported `ids` or `all` payload.
- Sidebar badge reads real unread count for verified Employee workspace and refreshes on the shared dashboard event.

- [x] Implement meeting date/status filtering, detail view, and safe authorized meeting links with no creation controls.
- [x] Implement notification read/unread/type filtering, supported read mutations, safe workflow destinations, and refresh.
- [x] Run workflow regression tests, TypeScript, and focused ESLint.

### Task 4: Final focused validation

**Files:**
- No additional production files expected.

- [x] Run TypeScript.
- [x] Run focused ESLint on changed pages/components/tests.
- [x] Run focused daily report, task, meeting, notification, authorization, and routing tests.
- [x] Report browser verification status separately; do not claim it without an authenticated browser session.
