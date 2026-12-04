# AWfisHub Local Database Inspection

**Inspection date:** 2026-12-04

**Scope:** Local repository and local SQLite catalog only

**Mode:** Read-only inspection; no application, schema, package, migration, seed, or database changes were made. No database rows, employee personal data, environment values, credentials, or external services were accessed.

## 1. Executive Summary

- The project declares Prisma ORM with SQLite, not PostgreSQL. Installed Prisma CLI and client versions are both **6.19.3**.
- The Prisma schema contains **28 models and no Prisma enums**. The local `prisma/dev.db` catalog contains 28 tables with the same names as those models.
- Read-only SQLite checks returned `integrity_check = ok` and zero foreign-key violations. No application records were read.
- The database is a prototype/hybrid: some API routes use Prisma, but much of the UI uses hardcoded mock data, in-memory React state, or browser `localStorage`.
- There is no Supabase client/dependency, Supabase Auth integration, Storage integration, RLS policy, global server authentication middleware, or server action found in the repository.
- A custom login/session/permission implementation exists for the TDS workspace only. Most other database API routes have no server-side authentication or authorization.
- The repository has one SQLite migration file, which describes TDS tables and says it has not been applied. The local DB already contains those tables, but has no `_prisma_migrations` table; the database's migration provenance is therefore **NOT VERIFIED**.
- The report is an inspection, not a migration plan backed by company Supabase data. The pending invitation prevents inspection of the company project, policies, storage, and production schema.

## 2. Existing Project Database Architecture

| Item | Finding |
|---|---|
| Web framework | Next.js App Router, declared as `next` 14.2.35 in [package.json](../../package.json). |
| Prisma | `prisma` and `@prisma/client` are declared as `^6.19.3`; installed versions inspected locally are 6.19.3. |
| Provider | SQLite in [schema.prisma](../../prisma/schema.prisma#L8-L10) and [migration_lock.toml](../../prisma/migrations/migration_lock.toml#L1). |
| Local database file | `prisma/dev.db` (380,928 bytes at inspection); SQLite catalog only was inspected. |
| Connection code | Singleton Prisma client in [src/lib/prisma.ts](../../src/lib/prisma.ts#L1-L14). |
| API data access | Next route handlers under `src/app/api/**/route.ts` import that singleton. Thirty-two route files were found. |
| Prisma config | No separate `prisma.config.*` file found. Schema is configured directly in `prisma/schema.prisma`. |
| Server actions / raw SQL | No `"use server"` action or Prisma raw SQL use found. `$transaction` is used in the TDS workflow only. |
| External database | No Supabase client or package found. No external database was contacted. |
| Environment inspection | `.env` exists but its contents were not read. Names only found in `.env.example` and source: `DATABASE_URL`, `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_COMPANY_NAME`, `TDS_BOOTSTRAP_SECRET`, and `NODE_ENV`. No values are included here. |
| Render/deployment config | No root `render.yaml`, `Dockerfile`, Docker Compose file, or `vercel.json` was found in the inspected root. Deployment configuration beyond those checks is **NOT VERIFIED**. |

### Local SQLite catalog check

The local database was opened with SQLite's read-only URI mode. Only `sqlite_master` and SQLite PRAGMA metadata were queried; no application rows were read.

- Model count: 28; table count: 28.
- Model names without tables: none; tables without models: none.
- `PRAGMA integrity_check`: `ok`.
- `PRAGMA foreign_key_check`: 0 violations.
- `PRAGMA user_version`: 0.
- `_prisma_migrations` table: absent.

The table-name match does not prove that the local file was produced by the checked-in migration history. The migration file's comment, existing TDS tables, and absent migration history table leave the setup/provenance **NOT VERIFIED**.

## 3. Prisma Configuration

### Schema and generator

In [prisma/schema.prisma](../../prisma/schema.prisma#L4-L10):

- Generator: `prisma-client-js`.
- Datasource: `db`, provider `sqlite`.
- URL: `env("DATABASE_URL")`; the value was not read or reproduced.
- IDs: model IDs are `String @id @default(uuid())`; application-facing identifiers such as `employeeId`, `taskId`, and `leaveNumber` are separate unique strings.
- No `enum` declarations are present. Role, state, priority, type, and status values are stored as strings.

### Package and tooling

[package.json](../../package.json#L5-L20) includes Next.js, `prisma`, and `@prisma/client`. Existing scripts are `dev`, `build`, `start`, and `lint`; there is no Prisma migration, generation, or seed script configured there. No Supabase dependency is declared.

### Local file, migration history, and seed

- Local database file: `prisma/dev.db`.
- Migration lock: SQLite provider.
- Migration directory contains one SQL file: [20261128000000_tds_filing_security/migration.sql](../../prisma/migrations/20261128000000_tds_filing_security/migration.sql). Its opening comment says the additive TDS migration has not been applied. The local database already contains the TDS tables, but has no `_prisma_migrations` table; how those tables were created is **NOT VERIFIED**.
- [prisma/seed.ts](../../prisma/seed.ts#L9-L30) starts by deleting data from many non-TDS models, then seeds demo departments, employees, sales, tasks, reports, meetings, attendance, leave, and notifications. It was not executed. Treat it as destructive/reset-style demo seeding, not a safe production seed. It does not show a corresponding cleanup of the TDS models; deleting employees while TDS rows reference them may also encounter restrictive foreign keys.
- No `prisma.config.*` or package-managed seed configuration was found.

## 4. Complete Existing Model Inventory

All 28 Prisma models are accounted for below. No separate `Role`, `Permission`, `Designation`, `Project`, `Student`, `Faculty`, `Course`, `Batch`, general ledger, media, podcast, event, asset, or document model exists in the schema.

1. Organization: `Department`, `Employee`, `ReportingHistory`.
2. TDS filing/authentication: `TdsCredential`, `TdsSession`, `TdsAccess`, `TdsFiling`, `TdsStatusHistory`, `TdsAssignmentHistory`.
3. Work management: `Task`, `TaskAttachment`, `TaskComment`, `DailyReport`, `Meeting`, `MeetingParticipant`, `MeetingActionItem`.
4. Sales: `College`, `CollegeContact`, `CollegeVisit`, `FDPSession`, `CollegeAgreement`, `SalesLead`, `SalesFollowup`, `SalesTarget`.
5. Operations: `Attendance`, `LeaveRequest`, `Notification`, `AuditLog`.

## 5. Model Fields and Relationships

**Notation:** `?` means nullable/optional. Fields without `?` are required unless noted as relation collections. `PK`, `UNIQUE`, `INDEX`, `FK`, `now()`, `uuid()`, and `@updatedAt` identify schema directives. Relation fields are included, even though inverse relation collections do not create scalar columns. The `Employee.password` default literal is intentionally withheld.

| Model / source | Complete fields, types, defaults and constraints |
|---|---|
| `Department` ([schema L13](../../prisma/schema.prisma#L13)) | `id String PK uuid()`; `name String UNIQUE`; `code String UNIQUE`; `description String?`; `headOfDepartmentId String?` (no relation/FK); `isActive Boolean default true`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`; relations `employees Employee[]`, `tasks Task[]`, `salesTargets SalesTarget[]`. |
| `Employee` ([schema L28](../../prisma/schema.prisma#L28)) | `id String PK uuid()`; `employeeId String UNIQUE`; `name String`; `email String UNIQUE`; `password String` (required; a default is configured but its literal is withheld); `phone String?`; `avatarUrl String?`; `designation String`; `role String default "EMPLOYEE"`; `departmentId String?`; `department Department? FK -> Department.id, onDelete SetNull`; `reportingManagerId String?`; `reportingManager Employee? self-FK, onDelete SetNull`; `subordinates Employee[]`; `reportingDirectorId String?`; `reportingDirector Employee? self-FK, onDelete SetNull`; `directorSubordinates Employee[]`; `joiningDate DateTime now()`; `status String default "ACTIVE"`; `responsibilities String?`; `leaveBalanceCasual Int default 12`; `leaveBalanceSick Int default 10`; `leaveBalancePrivilege Int default 15`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`; relation collections `tasksAssigned Task[]`, `tasksReceived Task[]`, `taskComments TaskComment[]`, `dailyReports DailyReport[]`, `dailyReportsReviewed DailyReport[]`, `meetingsHosted Meeting[]`, `meetingParticipations MeetingParticipant[]`, `meetingActionItems MeetingActionItem[]`, `collegeVisits CollegeVisit[]`, `fdpSessionsConducted FDPSession[]`, `leadsAssigned SalesLead[]`, `salesFollowups SalesFollowup[]`, `salesTargets SalesTarget[]`, `attendances Attendance[]`, `leaveRequests LeaveRequest[]`, `leaveApprovals LeaveRequest[]`, `notifications Notification[]`, `auditLogs AuditLog[]`, `tdsCredential TdsCredential?`, `tdsSession TdsSession[]`, `tdsAccess TdsAccess?`, `tdsAccessGrants TdsAccess[]`, `tdsFilingsAssigned TdsFiling[]`, `tdsFilingsDeductee TdsFiling[]`, `tdsFilingsCreated TdsFiling[]`, `tdsFilingsUpdated TdsFiling[]`, `tdsStatusChanges TdsStatusHistory[]`, `tdsAssignmentChanges TdsAssignmentHistory[]`, `tdsAssignmentsMade TdsAssignmentHistory[]`, `tdsAssignmentsFrom TdsAssignmentHistory[]`. |
| `TdsCredential` ([schema L95](../../prisma/schema.prisma#L95)) | `id String PK uuid()`; `employeeId String UNIQUE FK -> Employee.id`; `employee Employee onDelete Cascade` (one-to-one); `passwordHash String?`; `setupTokenHash String? UNIQUE`; `setupTokenExpiresAt DateTime?`; `failedLoginAttempts Int default 0`; `lockedUntil DateTime?`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. |
| `TdsSession` ([schema L108](../../prisma/schema.prisma#L108)) | `id String PK uuid()`; `employeeId String FK -> Employee.id`; `employee Employee onDelete Cascade`; `tokenHash String UNIQUE`; `expiresAt DateTime`; `createdAt DateTime now()`; `INDEX(employeeId, expiresAt)`. |
| `TdsAccess` ([schema L119](../../prisma/schema.prisma#L119)) | `id String PK uuid()`; `employeeId String UNIQUE FK -> Employee.id`; `employee Employee onDelete Cascade`; `permission String`; `grantedById String FK -> Employee.id`; `grantedBy Employee onDelete Restrict`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. |
| `TdsFiling` ([schema L130](../../prisma/schema.prisma#L130)) | `id String PK uuid()`; `deducteeName String`; `deducteeNameKey String`; `deducteeCategory String`; `deducteeReference String?`; `deducteeEmployeeId String?`; `deducteeEmployee Employee? FK -> Employee.id, onDelete SetNull`; `deducteeCollegeId String?`; `deducteeCollege College? FK -> College.id, onDelete SetNull`; `panNumber String?`; `tanNumber String?`; `financialYear String`; `quarter String`; `returnType String default "OTHER"`; `revision Int default 0`; `correctionReason String?`; `correctionOfId String?`; `correctionOf TdsFiling? self-FK, onDelete SetNull`; `corrections TdsFiling[]`; `tdsAmount Float`; `status String default "PENDING"`; `dueDate DateTime?`; `filingDate DateTime?`; `acknowledgementRef String?`; `assignedToId String?`; `assignedTo Employee? FK -> Employee.id, onDelete SetNull`; `assignedAt DateTime?`; `responsibilityStatus String default "UNASSIGNED"`; `responsibilityRemarks String?`; `completedAt DateTime?`; `remarks String?`; `createdById String FK -> Employee.id`; `createdBy Employee onDelete Restrict`; `updatedById String FK -> Employee.id`; `updatedBy Employee onDelete Restrict`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`; `history TdsStatusHistory[]`; `assignmentHistory TdsAssignmentHistory[]`; `INDEX(status, dueDate)`, `INDEX(assignedToId)`, `UNIQUE(deducteeCategory, deducteeNameKey, financialYear, quarter, returnType, revision)`, `INDEX(correctionOfId)`, `INDEX(deducteeEmployeeId)`, `INDEX(deducteeCollegeId)`, `INDEX(responsibilityStatus, assignedToId)`. |
| `TdsStatusHistory` ([schema L180](../../prisma/schema.prisma#L180)) | `id String PK uuid()`; `filingId String FK -> TdsFiling.id`; `filing TdsFiling onDelete Cascade`; `actorId String FK -> Employee.id`; `actor Employee onDelete Restrict`; `action String`; `fromStatus String?`; `toStatus String?`; `details String?`; `createdAt DateTime now()`; `INDEX(filingId, createdAt)`. |
| `TdsAssignmentHistory` ([schema L195](../../prisma/schema.prisma#L195)) | `id String PK uuid()`; `filingId String FK -> TdsFiling.id`; `filing TdsFiling onDelete Cascade`; `assignedToId String?`; `assignedTo Employee? FK -> Employee.id, onDelete SetNull`; `fromAssignedToId String?`; `fromAssignedTo Employee? FK -> Employee.id, onDelete SetNull`; `actorId String FK -> Employee.id`; `actor Employee onDelete Restrict`; `fromStatus String?`; `toStatus String`; `remarks String?`; `createdAt DateTime now()`; `INDEX(filingId, createdAt)`, `INDEX(assignedToId, createdAt)`. |
| `ReportingHistory` ([schema L214](../../prisma/schema.prisma#L214)) | `id String PK uuid()`; `employeeId String`; `previousManagerId String?`; `newManagerId String?`; `previousDirectorId String?`; `newDirectorId String?`; `changeDate DateTime now()`; `reason String?`; `changedById String?`. The employee/manager/director/actor IDs have no Prisma relations or FKs. |
| `Task` ([schema L226](../../prisma/schema.prisma#L226)) | `id String PK uuid()`; `taskId String UNIQUE`; `title String`; `description String`; `departmentId String?`; `department Department? FK -> Department.id, onDelete SetNull`; `assignedById String`; `assignedBy Employee FK -> Employee.id, onDelete Cascade`; `assignedToId String`; `assignedTo Employee FK -> Employee.id, onDelete Cascade`; `priority String default "MEDIUM"`; `startDate DateTime now()`; `deadline DateTime`; `status String default "NOT_STARTED"`; `progressPercentage Int default 0`; `approvalStatus String default "PENDING"`; `approvalComments String?`; `completedAt DateTime?`; `attachments TaskAttachment[]`; `comments TaskComment[]`; `convertedFromActionItem MeetingActionItem?`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. |
| `TaskAttachment` ([schema L258](../../prisma/schema.prisma#L258)) | `id String PK uuid()`; `taskId String FK -> Task.id`; `task Task onDelete Cascade`; `fileName String`; `fileUrl String`; `fileSize String?`; `uploadedById String` (no Employee relation/FK); `createdAt DateTime now()`. |
| `TaskComment` ([schema L269](../../prisma/schema.prisma#L269)) | `id String PK uuid()`; `taskId String FK -> Task.id`; `task Task onDelete Cascade`; `authorId String FK -> Employee.id`; `author Employee onDelete Cascade`; `content String`; `createdAt DateTime now()`. |
| `DailyReport` ([schema L279](../../prisma/schema.prisma#L279)) | `id String PK uuid()`; `employeeId String FK -> Employee.id`; `employee Employee onDelete Cascade`; `reportDate String`; `tasksWorkedOn String`; `tasksCompleted String`; `tasksPending String`; `timeSpentHours Float default 8.0`; `workDescription String`; `challengesFaced String?`; `planForTomorrow String?`; `supportingAttachments String?`; `status String default "SUBMITTED"`; `reviewComments String?`; `reviewedById String?`; `reviewedBy Employee? FK -> Employee.id, onDelete SetNull`; `reviewedAt DateTime?`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`; `UNIQUE(employeeId, reportDate)`. |
| `Meeting` ([schema L305](../../prisma/schema.prisma#L305)) | `id String PK uuid()`; `title String`; `meetingType String`; `agenda String`; `scheduledAt DateTime`; `durationMinutes Int default 45`; `locationOrLink String default "MindLyft Conference Room / Google Meet"`; `hostId String FK -> Employee.id`; `host Employee onDelete Cascade`; `status String default "SCHEDULED"`; `notes String?`; `decisions String?`; `participants MeetingParticipant[]`; `actionItems MeetingActionItem[]`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. |
| `MeetingParticipant` ([schema L328](../../prisma/schema.prisma#L328)) | `id String PK uuid()`; `meetingId String FK -> Meeting.id`; `meeting Meeting onDelete Cascade`; `employeeId String FK -> Employee.id`; `employee Employee onDelete Cascade`; `attendanceStatus String default "INVITED"`; `notes String?`; `UNIQUE(meetingId, employeeId)`. |
| `MeetingActionItem` ([schema L340](../../prisma/schema.prisma#L340)) | `id String PK uuid()`; `meetingId String FK -> Meeting.id`; `meeting Meeting onDelete Cascade`; `title String`; `assignedToId String FK -> Employee.id`; `assignedTo Employee onDelete Cascade`; `deadline DateTime`; `status String default "PENDING"`; `convertedTaskId String? UNIQUE`; `convertedTask Task? FK -> Task.id, onDelete SetNull`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. The unique optional task reference makes the link one-to-one when populated. |
| `College` ([schema L361](../../prisma/schema.prisma#L361)) | `id String PK uuid()`; `name String UNIQUE`; `code String? UNIQUE`; `state String`; `city String`; `address String?`; `website String?`; `tier String default "TIER_2"`; `type String default "ENGINEERING"`; `status String default "ACTIVE"`; `notes String?`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`; relation collections `contacts CollegeContact[]`, `visits CollegeVisit[]`, `fdpSessions FDPSession[]`, `agreements CollegeAgreement[]`, `leads SalesLead[]`, `tdsFilings TdsFiling[]`. |
| `CollegeContact` ([schema L385](../../prisma/schema.prisma#L385)) | `id String PK uuid()`; `collegeId String FK -> College.id`; `college College onDelete Cascade`; `name String`; `designation String`; `department String?`; `phone String`; `email String`; `isPrimary Boolean default false`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. No constraint limits a college to one primary contact. |
| `CollegeVisit` ([schema L400](../../prisma/schema.prisma#L400)) | `id String PK uuid()`; `collegeId String FK -> College.id`; `college College onDelete Cascade`; `visitedById String FK -> Employee.id`; `visitedBy Employee onDelete Cascade`; `visitDate DateTime`; `contactPersonName String`; `contactDesignation String`; `contactPhone String?`; `contactEmail String?`; `purpose String`; `discussionDetails String`; `outcome String default "FOLLOWUP_REQUIRED"`; `interestLevel String default "MEDIUM"`; `nextFollowupDate DateTime?`; `photosAndDocs String?`; `status String default "COMPLETED"`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. |
| `FDPSession` ([schema L426](../../prisma/schema.prisma#L426)) | `id String PK uuid()`; `collegeId String FK -> College.id`; `college College onDelete Cascade`; `topic String`; `sessionDate DateTime`; `trainerName String`; `trainerEmployeeId String?`; `trainer Employee? FK -> Employee.id, onDelete SetNull`; `participantsCount Int default 0`; `durationHours Float default 3.0`; `attendanceDetails String?`; `feedbackSummary String?`; `certificatesIssuedCount Int default 0`; `photosAndDocs String?`; `status String default "COMPLETED"`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. |
| `CollegeAgreement` ([schema L449](../../prisma/schema.prisma#L449)) | `id String PK uuid()`; `collegeId String FK -> College.id`; `college College onDelete Cascade`; `agreementType String`; `signingDate DateTime`; `validityMonths Int default 12`; `expiryDate DateTime`; `authorizedSignatoryMindLyft String` (default configured); `authorizedSignatoryCollege String`; `agreementStatus String default "ACTIVE"`; `documentUrl String?`; `renewalDate DateTime?`; `notes String?`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. |
| `SalesLead` ([schema L469](../../prisma/schema.prisma#L469)) | `id String PK uuid()`; `collegeId String?`; `college College? FK -> College.id, onDelete SetNull`; `clientName String`; `contactPerson String`; `phone String`; `email String`; `interestedService String`; `leadSource String default "COLLEGE_VISIT"`; `assignedToId String?`; `assignedTo Employee? FK -> Employee.id, onDelete SetNull`; `interestLevel String default "HIGH"`; `estimatedDealValue Float default 0.0`; `currentStage String default "NEW_LEAD"`; `lostReason String?`; `lastInteractionDate DateTime now()`; `nextFollowupDate DateTime?`; `notes String?`; `followups SalesFollowup[]`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. |
| `SalesFollowup` ([schema L499](../../prisma/schema.prisma#L499)) | `id String PK uuid()`; `leadId String FK -> SalesLead.id`; `lead SalesLead onDelete Cascade`; `conductedById String FK -> Employee.id`; `conductedBy Employee onDelete Cascade`; `followupDate DateTime now()`; `interactionType String default "CALL"`; `summary String`; `outcome String`; `nextFollowupDate DateTime?`; `createdAt DateTime now()`. |
| `SalesTarget` ([schema L516](../../prisma/schema.prisma#L516)) | `id String PK uuid()`; `employeeId String?`; `employee Employee? FK -> Employee.id, onDelete SetNull`; `departmentId String?`; `department Department? FK -> Department.id, onDelete SetNull`; `month Int`; `year Int`; `targetVisits Int default 15`; `achievedVisits Int default 0`; `targetFDPs Int default 4`; `achievedFDPs Int default 0`; `targetAgreements Int default 2`; `achievedAgreements Int default 0`; `targetRevenue Float default 500000`; `achievedRevenue Float default 0`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. No unique employee/department-month-year constraint. |
| `Attendance` ([schema L546](../../prisma/schema.prisma#L546)) | `id String PK uuid()`; `employeeId String FK -> Employee.id`; `employee Employee onDelete Cascade`; `date String`; `checkInTime DateTime?`; `checkOutTime DateTime?`; `status String default "PRESENT"`; `workHours Float? default 8.5`; `notes String?`; `location String default "Headquarters / MindLyft Campus"`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`; `UNIQUE(employeeId, date)`. |
| `LeaveRequest` ([schema L565](../../prisma/schema.prisma#L565)) | `id String PK uuid()`; `leaveNumber String UNIQUE`; `employeeId String FK -> Employee.id`; `employee Employee onDelete Cascade`; `leaveType String`; `startDate DateTime`; `endDate DateTime`; `totalDays Float`; `reason String`; `status String default "PENDING"`; `approvedById String?`; `approvedBy Employee? FK -> Employee.id, onDelete SetNull`; `approvedAt DateTime?`; `rejectionReason String?`; `createdAt DateTime now()`; `updatedAt DateTime @updatedAt`. |
| `Notification` ([schema L587](../../prisma/schema.prisma#L587)) | `id String PK uuid()`; `recipientId String FK -> Employee.id`; `recipient Employee onDelete Cascade`; `title String`; `message String`; `type String default "SYSTEM"`; `linkUrl String?`; `isRead Boolean default false`; `createdAt DateTime now()`. |
| `AuditLog` ([schema L601](../../prisma/schema.prisma#L601)) | `id String PK uuid()`; `userId String?`; `user Employee? FK -> Employee.id, onDelete SetNull`; `action String`; `entity String`; `entityId String?`; `details String?`; `ipAddress String? default "127.0.0.1"`; `createdAt DateTime now()`. No additional indexes are declared. |

## 6. Entity Relationship Summary

### One-to-one

- `Employee` - `TdsCredential`: `TdsCredential.employeeId` is unique.
- `Employee` - `TdsAccess`: `TdsAccess.employeeId` is unique.
- `MeetingActionItem` - `Task`: optional `convertedTaskId` is unique, so a task can be linked from at most one action item.

### One-to-many

- `Department` -> `Employee`, `Task`, `SalesTarget`.
- `Employee` -> manager/director reports (two separate self-relations); assigned/created tasks; comments; submitted/reviewed daily reports; hosted meetings, meeting participation and assigned action items; sales visits/FDP/lead/follow-up/target records; attendance; leave requests/approvals; notifications; audit records; TDS credentials/sessions/access grants/filings/history.
- `Task` -> attachments/comments.
- `Meeting` -> participants/action items.
- `College` -> contacts, visits, FDP sessions, agreements, leads, and client-linked TDS filings.
- `SalesLead` -> follow-ups.
- `TdsFiling` -> correction revisions, status history, assignment history.

### Many-to-many

- `Employee` <-> `Meeting` is implemented through `MeetingParticipant`, with a unique `(meetingId, employeeId)` pair. The join row also carries attendance status and notes.

### Missing, duplicated, or weakly constrained relationships

- `Department.headOfDepartmentId` is a string without an Employee relation or FK.
- `ReportingHistory.employeeId`, manager/director IDs, and `changedById` are plain strings without FKs.
- `TaskAttachment.uploadedById` is not linked to Employee.
- `SalesTarget` does not enforce one row per employee/department/month/year.
- `CollegeContact.isPrimary` is not unique per college.
- `Employee.designation` is a string rather than a normalized Designation relation. `Employee.role` is a string rather than a role relation or enum.
- Employee has both direct manager and director references; these may be intentional, but the schema does not enforce consistent hierarchy or reconcile them with `ReportingHistory`.
- Daily report task IDs/titles and several attachment/document lists are string-encoded JSON rather than relational references or typed JSON fields.
- No duplicated Prisma models were identified. There are overlapping *frontend* identity/role concepts (see sections 10 and 13), but they are not duplicate database models.

## 7. API-to-Database Mapping

There are 32 route files under `src/app/api`. The API review found no global middleware. Except for the TDS-specific auth system and explicit employee-write denials below, the route handlers do not authenticate the caller or enforce authorization. Basic request checks vary by endpoint; most rely on Prisma/database errors. Generic handlers commonly log an error and return a generic 500 response. TDS handlers enforce more checks, described below.

| Route / source | Methods, purpose, models and operations | Auth, validation and error behavior |
|---|---|---|
| [`/api/employees`](../../src/app/api/employees/route.ts#L17) | `GET` reads Employee, including directory relations. `POST`/`PUT` are defined but disabled. | `GET` has no auth. Writes return 401 pending server-verified administrator auth. |
| [`/api/employees/[id]`](../../src/app/api/employees/%5Bid%5D/route.ts#L4) | `GET` reads Employee and related tasks/reports/subordinates, plus ReportingHistory. `DELETE`/`PATCH` are disabled. | No auth on `GET`; writes return 401. Returns 404 if missing; catches query failures as 500. |
| [`/api/departments`](../../src/app/api/departments/route.ts#L4) | `GET` Department with employees; `POST` creates Department; `PUT` updates Department. | No auth. `POST` checks name/code and duplicates; `PUT` has no comparable validation. Exceptions return generic 500. |
| [`/api/hierarchy`](../../src/app/api/hierarchy/route.ts#L4) | `GET` reads all Employees and builds a hierarchy in memory. | No auth or record scope. Errors return 500. |
| [`/api/attendance`](../../src/app/api/attendance/route.ts#L4) | `GET` reads Attendance and Employee; `POST` upserts check-in or updates check-out. | No auth. Request date is hardcoded in handler; input is not strongly validated. Catches errors as generic 500. |
| [`/api/leave`](../../src/app/api/leave/route.ts#L4) | `GET` reads LeaveRequest/Employee; `POST` creates leave and Notification; `PATCH` updates leave and creates Notification. | No auth; employee/status/date/approver IDs come from request body/query. `leaveNumber` is generated by row count. Dates/status are not comprehensively validated. Generic 500 handling. |
| [`/api/tasks`](../../src/app/api/tasks/route.ts#L6) | `GET` reads Task, Department, assigned/assigning Employees, TaskComment authors, and TaskAttachment. `POST` creates Task and Notification. | No auth. No robust request schema validation. Human task ID generated from count; generic 500 handling. |
| [`/api/tasks/[id]`](../../src/app/api/tasks/%5Bid%5D/route.ts#L4) | `GET` reads Task and related rows; `PUT` updates Task, optionally creates TaskComment and Notification. | No auth; caller supplies status, progress, comment author, and update fields. Checks task existence but not allowed state transitions/ownership. Separate writes are not one transaction. |
| [`/api/daily-reports`](../../src/app/api/daily-reports/route.ts#L6) | `GET` reads DailyReport/Employee and optionally computes missing submitters; `POST` upserts a report and notifies manager; `PATCH` reviews report and notifies employee. | No auth. `POST` checks only required employee/date/description fields; `PATCH` does not validate reviewer authority or allowed status transitions. Generic 500 handling. |
| [`/api/meetings`](../../src/app/api/meetings/route.ts#L4) | `GET` reads Meeting, host, participants, action items, assignees and converted tasks. `POST` creates Meeting with nested MeetingParticipant/MeetingActionItem rows and sends Notifications. | No auth. Request fields and referenced employee IDs are not comprehensively validated. Notification loop occurs after meeting creation. Generic 500 handling. |
| [`/api/meetings/action-to-task`](../../src/app/api/meetings/action-to-task/route.ts#L4) | `POST` reads MeetingActionItem, creates Task, links it back, and creates Notification. | No auth. Checks item existence and prior conversion; task ID uses count. Task creation, link update, and notification are not wrapped together in a transaction. |
| [`/api/reports`](../../src/app/api/reports/route.ts#L6) | `GET` reads Employee, Department, Task, DailyReport, CollegeVisit, CollegeAgreement, Attendance, LeaveRequest and returns datasets for reporting. | No auth; query parameters are caller-controlled filters. Generic 500 handling. |
| [`/api/notifications`](../../src/app/api/notifications/route.ts#L4) | `GET` reads Notification; `PATCH` marks all unread notifications read; `POST` creates Notification. | No auth. `PATCH` is not recipient-scoped; `POST` has no robust validation. Generic 500 handling. |
| [`/api/sales/colleges`](../../src/app/api/sales/colleges/route.ts#L4) | `GET` reads College and contacts/visits/FDP/agreement/lead relations; `POST` creates College. | No auth. Checks duplicate name only; other required fields are left to Prisma. |
| [`/api/sales/visits`](../../src/app/api/sales/visits/route.ts#L4) | `GET` reads CollegeVisit/College/Employee; `POST` creates visit and may create CollegeContact. | No auth. No comprehensive field/date validation; related contact write is separate from visit write. |
| [`/api/sales/fdp`](../../src/app/api/sales/fdp/route.ts#L4) | `GET` reads FDPSession/College/Employee; `POST` creates FDPSession. | No auth. Values/dates are cast/defaulted, not validated comprehensively. |
| [`/api/sales/agreements`](../../src/app/api/sales/agreements/route.ts#L4) | `GET` reads CollegeAgreement/College and computes dynamic expiry status in response; `POST` creates; `PUT` updates. | No auth. Limited request validation; computed expiry status is not persisted by `GET`. |
| [`/api/sales/leads`](../../src/app/api/sales/leads/route.ts#L4) | `GET` reads SalesLead/College/Employee/SalesFollowup; `POST` creates SalesLead and optional Notification; `PUT` updates lead and may create SalesFollowup. | No auth. Caller supplies assignee/actor IDs and stages; no robust validation or transaction around related writes. |
| [`/api/sales/performance`](../../src/app/api/sales/performance/route.ts#L4) | `GET` reads visits, FDP sessions, agreements, leads, targets and employees; aggregates metrics in memory. | No auth; broad reads and employee details are returned. Generic 500 handling. |
| [`/api/accounts/tds/auth/bootstrap`](../../src/app/api/accounts/tds/auth/bootstrap/route.ts#L5) | `POST` reads Employee/TdsCredential, sets the initial password hash, and creates TdsSession. | Same-origin and configured bootstrap-secret checks; validates email type/password length and founder status. No secret value was inspected. |
| [`/api/accounts/tds/auth/enrollment`](../../src/app/api/accounts/tds/auth/enrollment/route.ts#L5) | `POST` creates/updates TdsCredential enrollment hash and deletes sessions; `PUT` consumes setup token, sets password hash, deletes sessions. | `POST` requires TDS ADMIN and same origin; `PUT` requires valid one-time token and same origin. Both use transactions and basic validation. |
| [`/api/accounts/tds/auth/login`](../../src/app/api/accounts/tds/auth/login/route.ts#L5) | `POST` reads Employee/TdsCredential, updates failed-login state, and creates TdsSession. | Same-origin; validates types, active status, hash and lockout. Lock after repeated failures; generic credential error. |
| [`/api/accounts/tds/auth/logout`](../../src/app/api/accounts/tds/auth/logout/route.ts#L4) | `POST` deletes the current TdsSession and clears cookie. | Same-origin; session-token cookie is HttpOnly, SameSite Strict, Secure in production, scoped to TDS API path. |
| [`/api/accounts/tds/auth/session`](../../src/app/api/accounts/tds/auth/session/route.ts#L5) | `GET` reads TdsSession/Employee/TdsAccess and returns TDS authorization state. | Validates TDS session/active employee; no-store response. |
| [`/api/accounts/tds/access`](../../src/app/api/accounts/tds/access/route.ts#L5) | `GET` reads active Employees/TdsAccess; `POST` upserts TdsAccess; `DELETE` removes access rows. | ADMIN permission; write methods also check same origin. Permission restricted to VIEW/MANAGE; employee must be active and non-founder. |
| [`/api/accounts/tds/deductees`](../../src/app/api/accounts/tds/deductees/route.ts#L5) | `GET` reads limited Employee and College options. | Requires TDS VIEW/MANAGE/ADMIN; selected fields only. |
| [`/api/accounts/tds/staff`](../../src/app/api/accounts/tds/staff/route.ts#L5) | `GET` reads active Employee list. | Requires TDS permission; no-store. |
| [`/api/accounts/tds/records`](../../src/app/api/accounts/tds/records/route.ts#L26) | `GET` reads/filter TdsFiling and computes counts/amount; `POST` validates and creates TdsFiling with TdsStatusHistory and TdsAssignmentHistory. | VIEW for GET; MANAGE plus same-origin for POST. Validates categories/statuses, periods, amounts, dates, employee/college references, correction chain and unique revision. Creation plus history writes use a transaction. |
| [`/api/accounts/tds/records/[id]`](../../src/app/api/accounts/tds/records/%5Bid%5D/route.ts#L14) | `GET` reads TdsFiling; `PATCH` updates it and appends TdsStatusHistory. | VIEW for GET; MANAGE and same-origin for PATCH. Validates key status/period/amount/date fields; prevents responsibility updates through this route. Update/history writes use a transaction. |
| [`/api/accounts/tds/records/[id]/history`](../../src/app/api/accounts/tds/records/%5Bid%5D/history/route.ts#L5) | `GET` checks TdsFiling then reads TdsStatusHistory/TdsAssignmentHistory and actor/assignee Employees. | Requires TDS VIEW; returns 404 for absent filing. |
| [`/api/accounts/tds/responsibilities`](../../src/app/api/accounts/tds/responsibilities/route.ts#L12) | `GET` reads/filter TdsFiling with employee/college and computes assignment counts. | Requires TDS VIEW; validates date filters; no-store. |
| [`/api/accounts/tds/responsibilities/[id]`](../../src/app/api/accounts/tds/responsibilities/%5Bid%5D/route.ts#L5) | `PATCH` updates TdsFiling responsibility and appends TdsAssignmentHistory. | Requires MANAGE and same origin; validates status/assignee consistency and active assignee. Update/history writes use a transaction. |

No Prisma service layer beyond the singleton and TDS auth helper was found. Models used only through relation includes/nested writes or with partial coverage include `TaskAttachment`, `MeetingParticipant`, `MeetingActionItem`, `CollegeContact`, `SalesFollowup`, and `ReportingHistory`. `SalesTarget` is read by performance reporting but has no create/update API. `AuditLog` has no API integration or Prisma write found. Employee writes intentionally return 401 until server authentication exists.

## 8. Mock Data Inventory

The following describes the current implementation, not a claim that the screens are connected to the database.

| Area | Current source and evidence | Database/API status |
|---|---|---|
| Employee/org demo state | [src/context/AppContext.tsx](../../src/context/AppContext.tsx#L224-L250) initializes employees and many collections from mock constants. [src/data/mock/employees.ts](../../src/data/mock/employees.ts#L3) has mock employees. Separately, [src/context/AuthContext.tsx](../../src/context/AuthContext.tsx#L59-L96) fetches `/api/employees` and keeps selected identity in localStorage. | Mixed. Employee API exists, but UI role selection is client-side and some screens append demo rows. |
| Tasks, follow-ups, daily reports | [src/data/mock/tasks.ts](../../src/data/mock/tasks.ts#L3) and AppContext initial state. | Prisma Task and DailyReport APIs exist. The general task/report UI is largely mock-backed; the Technical employees screen uses employee/task APIs for non-demo employees. |
| Attendance | [src/lib/attendance.ts](../../src/lib/attendance.ts#L1-L8), `readOfficeAttendanceRecords`/`writeOfficeAttendanceRecords` at lines 67-85, used by [src/app/attendance/page.tsx](../../src/app/attendance/page.tsx#L10-L24). Data is browser localStorage. | A Prisma Attendance API also exists but this page uses localStorage, not that API. |
| Leave | [src/lib/leave.ts](../../src/lib/leave.ts#L1-L22), localStorage read/write at lines 67-83; [src/app/leave/page.tsx](../../src/app/leave/page.tsx#L1-L24). | A Prisma LeaveRequest API exists but this page's requests are browser-local. Department and employee views also import mock leave history. |
| Meetings | [src/data/mock/employeeWorkspace.ts](../../src/data/mock/employeeWorkspace.ts#L25-L48) and [src/app/meetings/page.tsx](../../src/app/meetings/page.tsx#L8-L21). | Meeting API exists; UI evidence found uses mock meeting data. |
| LMS, courses, students and batches | [src/data/mock/education.ts](../../src/data/mock/education.ts#L3-L117), [src/lib/course-catalogue.ts](../../src/lib/course-catalogue.ts#L20-L229), [src/lib/lms-demo-data.ts](../../src/lib/lms-demo-data.ts#L91-L114), and `MOCK_EMPLOYEE_COURSE_PROGRESS` in [src/data/mock/employeeWorkspace.ts](../../src/data/mock/employeeWorkspace.ts#L1). | No Prisma models or LMS APIs found. Screens/catalogues are static/demo data. |
| Finance / accounts | [src/data/mock/financeAssets.ts](../../src/data/mock/financeAssets.ts#L215-L280) includes expenses, recurring bills and GST examples; AppContext initializes them from line 64 onward. | TDS filing has real Prisma-backed routes. General finance ledgers/expenses/bills/GST are not represented in Prisma and were not found connected to DB APIs. |
| Sales CRM | [src/data/mock/salesCRM.ts](../../src/data/mock/salesCRM.ts#L242-L280) and subsequent mock collections; imports in `src/modules/crm/*` and `src/modules/crm/SalesView.tsx`. | Prisma sales routes exist, but sales UI components import mock data; no sales API `fetch` caller was found. |
| Media, campaigns, social metrics, podcasts and reels | [src/data/mock/operations.ts](../../src/data/mock/operations.ts#L13-L134); loaded into AppContext. | No Prisma models or domain APIs found. |
| Events, documents and notifications | `MOCK_EVENTS`, `MOCK_DOCUMENTS`, `MOCK_NOTIFICATIONS` in [src/data/mock/operations.ts](../../src/data/mock/operations.ts#L168-L185). | Notification Prisma model/API exists but UI mock state is separate. No Document model/API/storage service found. |
| Assets | `MOCK_ASSETS` in [src/data/mock/financeAssets.ts](../../src/data/mock/financeAssets.ts#L3), also used by employee profiles. | No Prisma Asset model/API found. |
| Placement and recruitment | [src/data/mock/placementDrives.ts](../../src/data/mock/placementDrives.ts#L1-L72). | No Prisma placement-drive/student application models or API routes found. |
| Permission settings | [src/lib/permissions.ts](../../src/lib/permissions.ts#L346-L347) stores permissions in localStorage; load/save at lines 705-747. Role matrix is initialized from [src/data/constants/roles.ts](../../src/data/constants/roles.ts#L71). | Frontend-only permission state; no corresponding Role/Permission Prisma models or authenticated enforcement in general APIs. |
| Technical employee/task screen | [src/components/technical/TechnicalEmployeesContent.tsx](../../src/components/technical/TechnicalEmployeesContent.tsx#L47-L108) calls `/api/employees` and `/api/tasks`; has built-in demo employee/task arrays and local in-memory assignment state for demo employees. | Hybrid. Database writes occur only for selected non-demo employees through the unprotected task API; demo assignments stay in component state. |
| Employee directory/profile | [src/app/employees/page.tsx](../../src/app/employees/page.tsx#L75-L107) fetches Employee/Department API and employee detail API; leave, assets and fallback report data also use mock modules at lines 126-148. | Mixed real directory/profile data and mock supplements/fallbacks. |

No `sessionStorage` usage was found. Main mock collections are initialized in React state and do not persist across reloads; the explicit localStorage-backed areas are identity selection, permission store, attendance and leave.

## 9. PostgreSQL Migration Compatibility

### Risks to resolve before migration

1. **Provider and migration dialect:** schema and migration lock are SQLite. The checked-in migration uses SQLite-oriented `TEXT`, `DATETIME`, `REAL`, and `INTEGER` column declarations. Do not apply it directly to Supabase PostgreSQL; generate/review a PostgreSQL migration from an agreed baseline.
2. **Migration provenance:** local tables match models but `_prisma_migrations` is absent and `user_version` is zero. The only migration file says it is unapplied while its tables are already present locally. Establish the authoritative baseline and company database schema before creating or applying migrations.
3. **IDs:** UUIDs are represented as Prisma `String` using `uuid()`. Decide whether to retain text IDs or migrate to PostgreSQL native `uuid`; verify all external IDs and foreign keys before conversion.
4. **Dates and time zones:** `Attendance.date` and `DailyReport.reportDate` are strings with `YYYY-MM-DD` comments, while other values use `DateTime`. Convert calendar dates to PostgreSQL `date` where appropriate; standardize timestamp timezone semantics. Attendance API also hardcodes a date.
5. **JSON encoded as strings:** Daily report task lists/attachments, sales visit photos/docs, FDP attendance/photos, and other structured strings should be normalized or migrated to Prisma `Json`/PostgreSQL JSONB with validation. Current model types provide no JSON constraints.
6. **Money and measurements:** TDS amount, sales target/revenue and estimated deal values use `Float`; binary floating point is unsafe for money. Prefer a deliberate fixed-precision Decimal strategy and explicit currency/scale rules.
7. **String-encoded enums:** roles, permissions, statuses, types, quarters, categories and other constrained values are plain strings. PostgreSQL will not enforce the values by itself. Decide between Prisma/PostgreSQL enums, lookup tables, or checked text and plan data cleanup.
8. **Uniqueness and case behavior:** SQLite and PostgreSQL have different default collation/case behavior. Recheck email/name/code uniqueness, case-insensitive login/search, nullable unique `College.code`, and all composite unique constraints against actual company data.
9. **Relation semantics:** PostgreSQL supports the declared cascade/set-null/restrict actions, but all relation nullability and deletion policies must be confirmed. Existing scalar IDs without FKs (department head, reporting history actors, attachment uploader) will remain unconstrained until explicitly modeled.
10. **Defaults and updates:** Prisma `uuid()` is an ORM-level default strategy; `@updatedAt` is maintained by Prisma Client, not a database trigger. Decide if database-side defaults/triggers are required for non-Prisma clients.
11. **SQL/functions:** no raw SQL or SQLite-only SQL function use was found in `src`/`prisma`; this reduces conversion work but does not remove provider differences in string contains/collation or date handling.
12. **Seed safety:** `prisma/seed.ts` begins with broad deletes. It must not be used against a company/production database without replacing that behavior and defining deterministic, non-sensitive seed policy.

### Portable pieces

UUID-shaped strings, Prisma relations, `@@unique`, `@@index`, nested writes and transactions are generally portable concepts. The schema itself still requires a provider migration and data/type review; portability does not imply the current SQLite migration SQL is PostgreSQL-safe.

## 10. Authentication and RBAC Findings

- No Supabase Auth dependency/client, auth SDK, `auth_user_id`, or identity mapping field exists. Company Supabase Auth is **NOT VERIFIED** because access is pending.
- `Employee.password` is an ordinary required string field with a configured schema default (literal withheld); no general employee login flow uses it in the inspected code. Do not carry this design into a production auth system.
- The TDS feature has its own `TdsCredential`, `TdsSession`, and `TdsAccess` implementation. Passwords are hashed with Node `scrypt`; session/setup tokens are stored as hashes; login lockout and short-lived session expiry exist in `src/lib/tds-auth.ts`. This is a feature-specific custom auth flow, not company-wide identity.
- TDS roles are still based on `Employee.role === "FOUNDER"` plus one `TdsAccess.permission` string per employee (`VIEW`/`MANAGE`). It does not support multiple role assignments or department-scoped TDS access.
- The frontend root wraps `AppProvider` ([src/app/layout.tsx](../../src/app/layout.tsx#L20-L34)); AppContext initializes role/employee data from mocks ([src/context/AppContext.tsx](../../src/context/AppContext.tsx#L224-L310)). Another client `AuthContext` selects a database-backed Employee from localStorage (`awfis_hub_active_user`) but does not establish a verified login ([src/context/AuthContext.tsx](../../src/context/AuthContext.tsx#L59-L96)).
- Frontend role taxonomies differ: Prisma roles are free-form legacy values such as Founder/Director/Manager/Employee, while [src/types/index.ts](../../src/types/index.ts#L5-L23) defines Chairperson/Director/Operation Head/Team Lead/Faculty/Staff/Intern. They require a documented mapping.
- Permission matrix and custom employee permissions are frontend/localStorage state ([src/lib/permissions.ts](../../src/lib/permissions.ts#L346-L369), [L705-L747](../../src/lib/permissions.ts#L705)); they are not a trusted API authorization layer.
- Employee mutation routes are explicitly denied with 401 until a server-verified administrator session exists. Other generic APIs are not equivalently protected.

## 11. Department-Level Access Findings

- Employee has one nullable `departmentId`; there is no employee-department membership table or effective-dated membership history.
- Task and SalesTarget can optionally reference Department. Task assignment does not enforce that the assignee belongs to the task department or that the caller may assign across departments.
- Some APIs accept caller-provided `departmentId`, `employeeId`, `assignedToId`, `recipientId`, reviewer/approver IDs, and related filters. They are not bound to a verified user identity or authorized department scope.
- Department access in the UI is expressed through role scopes and mock `DepartmentType` values, not database-backed server authorization or PostgreSQL RLS.
- `Department.headOfDepartmentId` has no FK; the schema has no normalized designation or department-specific permission relation.
- `TdsAccess` grants feature-level access globally by employee. It does not encode department boundaries or cross-department assignment.
- There is no tenant/company table or tenant key. A single-company assumption is implicit in this data model, not represented as a data isolation boundary.
- Supabase RLS policies do not exist in this repository and cannot be inspected without project access.

## 12. Database Security Risks

1. **Unauthenticated database APIs:** most Employee, Department, Task, Attendance, Leave, Report, Meeting, Notification and Sales endpoints expose reads or writes without server-verified identity/authorization. Only TDS routes have a dedicated permission gate; employee write routes are explicitly disabled.
2. **Cross-record/department access:** query and mutation scope is derived from request values. For example, notification mark-read updates all unread rows, and broad reads can return company-wide records.
3. **Employee data exposure:** directory, hierarchy, sales, reports and related includes return employee information to unauthenticated callers. This report does not include any such data.
4. **Default password field:** `Employee.password` and its configured default are not an acceptable production credential design. The literal is intentionally not reproduced.
5. **Untrusted caller identity:** client role simulation/localStorage and request-body actor IDs cannot safely authorize mutations. A future backend must derive identity server-side.
6. **Weak generic input validation:** several endpoints pass arbitrary strings/dates/IDs into Prisma and rely on database exceptions; allowed states, numeric ranges and ownership are not consistently checked.
7. **Non-atomic workflows:** outside the TDS transactions, some operations write an entity and then separately write comments, links or notifications. Partial completion is possible.
8. **Sensitive TDS fields:** TdsFiling includes PAN/TAN, deductee identity and amounts. TDS-specific authorization exists, but the design is not Supabase RLS and does not provide department-level boundaries.
9. **Storage:** attachment/document fields hold URLs or JSON text. No private bucket, storage upload service, signed URL policy, retention rule, or file access authorization was found.
10. **Audit:** `AuditLog` exists but no API/service writes or reads it. Its IP field defaults to loopback; many mutations do not create audit records. TDS status/assignment history is narrower feature-specific history, not a global audit log.
11. **Seeding and migration:** seed script deletes data; migration history is unverified. Neither should be run against the company project without approval and a reviewed recovery plan.
12. **RLS/database grants:** no policies, role grants, or direct-client access controls are present in this SQLite application. Supabase RLS behavior is **NOT VERIFIED**.

## 13. Comparison With Proposed AWfisHub Architecture

| Proposed capability | Classification | Evidence and gap |
|---|---|---|
| 1. Organization and employees | **MODIFY** | Department/Employee/ReportingHistory exist and are reusable. Add verified auth identity mapping and address missing department-head/reporting FKs, identity fields and hierarchy consistency. |
| 2. Authentication and RBAC | **MODIFY** | TDS-only custom credentials/session/access and frontend role/permission state exist. Supabase Auth mapping, multiple roles, durable permission model, and server-side enforcement are missing. Reconcile TDS auth with Supabase Auth rather than duplicating general credentials/sessions. |
| 3. Departments and designations | **MODIFY** | Department exists. Designation is only a string; head-of-department ID has no FK. No role/permission tables. |
| 4. Attendance and leave | **MODIFY** | Prisma models and APIs exist, but employee UI uses browser localStorage; statuses/dates and validation need normalization. |
| 5. Tasks and projects | **MODIFY** | Task, attachment and comment models/APIs exist. Project entity/relationship is missing; much of the UI uses mock tasks. |
| 6. Meetings and daily work reports | **MODIFY** | Meeting, participant, action-item and DailyReport models/APIs exist. UI data is largely mock; report task lists/attachments are strings rather than linked entities. |
| 7. Learning Management System | **MISSING** | Courses, batches, students, faculty, assessments, placement applications and progress are demo/static data; no Prisma LMS model/API found. |
| 8. Finance and accounts | **MODIFY** | TDS filing/access/history is implemented. Expense claims, recurring bills and GST are mock data; general ledger, payments, invoices and accounting relationships are not modeled. |
| 9. Media and podcasts | **MISSING** | Campaign/social/podcast/reel data is mock only. |
| 10. Events and assets | **MISSING** | Event and asset data is mock only; no Prisma event/asset lifecycle models or APIs. |
| 11. Documents and notifications | **MODIFY** | Notification model/API exists, but UI uses mock notifications. Documents have frontend types/mocks only; no database metadata model or storage integration. |
| 12. Audit logs | **MODIFY** | AuditLog table exists but no write/read integration or comprehensive event coverage. |

No existing database model was found to be a direct duplicate of another. The planned Supabase Auth identity/session system may supersede the TDS-specific credential/session mechanism if TDS is migrated to shared company authentication; decide that explicitly and keep TdsAccess only if its feature permission remains needed.

## 14. Existing Models to Preserve

Preserve as candidates for reuse, subject to the design and data review:

- Organization: `Department`, `Employee`, `ReportingHistory`.
- Work operations: `Task`, `TaskAttachment`, `TaskComment`, `DailyReport`, `Meeting`, `MeetingParticipant`, `MeetingActionItem`, `Attendance`, `LeaveRequest`, `Notification`.
- Sales: `College`, `CollegeContact`, `CollegeVisit`, `FDPSession`, `CollegeAgreement`, `SalesLead`, `SalesFollowup`, `SalesTarget`.
- TDS: `TdsFiling`, `TdsStatusHistory`, `TdsAssignmentHistory`, and possibly `TdsAccess` for feature authorization. Reconcile `TdsCredential`/`TdsSession` with the planned Supabase Auth system before preserving them as independent authentication.
- `AuditLog` is a useful starting concept but is not yet a functioning audit capability.

## 15. Models Requiring Modification

- `Employee`: remove production reliance on the default password field; add/decide Supabase Auth identity mapping; standardize roles, employment status, department membership and designation.
- `Department`: add a real head relationship and define stable department IDs/codes and constraints.
- `ReportingHistory`: add appropriate Employee relations/FKs and define actor/history retention.
- `Task`: add project relation if projects are in scope; validate progress, assignment, approval and lifecycle states.
- `TaskAttachment`: link uploader to Employee and define private storage object metadata/access.
- `DailyReport`: type/normalize date, task references and attachments; define reviewer authorization.
- `MeetingParticipant`/`MeetingActionItem`: maintain join/history semantics; add permitted updates and ensure cross-department scopes.
- `CollegeContact`/`SalesTarget`: decide primary-contact uniqueness and target period uniqueness.
- `Attendance`/`LeaveRequest`: normalize dates/statuses and enforce business rules.
- `Notification`: add recipient-scoped reads/updates and authorization.
- `TdsCredential`/`TdsSession`/`TdsAccess`: reconcile with Supabase Auth; keep feature permissions distinct from global identity where appropriate.
- `AuditLog`: define immutable audit event contract, actor/request metadata, indexes and write coverage.

## 16. Missing Models and Capabilities

- Designation/job catalog; normalized role and permission assignments; employee auth-user mapping.
- Project and project membership/access model.
- Course/program, batch, student, faculty/instructor, enrollment, assessment, attendance/progress and placement entities.
- General accounting ledger, account/chart-of-accounts, transactions, invoices/payments, expense claim and recurring bill entities; GST workflows beyond mock data.
- Media/campaign/social metrics, podcast episodes, events and asset inventory/lifecycle entities.
- Document metadata/ownership/classification/versioning and storage object references.
- Cross-department assignment policy/data model, department membership history, and server-enforced row scopes.
- Supabase RLS policies, server authorization helpers, private storage bucket policies and comprehensive audit event pipeline.

## 17. Migration Risks and Recommendations

1. Obtain company Supabase project access and inspect the actual PostgreSQL schema, extensions, roles, RLS and existing data before designing migrations.
2. Establish whether the local SQLite file or an existing Supabase schema is authoritative; resolve the missing migration history and pre-existing TDS tables before migration work.
3. Create an approved PostgreSQL baseline and plan an explicit SQLite-to-PostgreSQL mapping; do not apply the current SQLite SQL migration to Supabase.
4. Inventory, classify and back up data before any production migration. Do not run `prisma/seed.ts` against company data.
5. Agree on identity mapping and role semantics before importing employees. Do not use client-side role state or password defaults as authentication.
6. Model departments and cross-department access explicitly; enforce authorization in route handlers and RLS where direct Supabase access is intended.
7. Convert money to fixed precision, dates to appropriate PostgreSQL date/timestamptz types, and JSON-in-strings to typed JSON or normalized relations.
8. Define constraints for states, target periods, primary contacts, task progress, and relationship ownership. Validate existing data against those constraints before applying.
9. Decide file ownership, private storage buckets, upload policy, signed URL lifetime and migration of any existing URL references.
10. Build/test migrations against a disposable PostgreSQL environment before company deployment; verify rollback, backup and recovery steps with the company owner.

## 18. Questions Requiring Company Supabase Access

- What is the authoritative Supabase project/environment and PostgreSQL version? Are there existing schemas, tables, extensions, migration records or production data?
- Which project roles and least-privilege database credentials are available for inspection and deployment? What are the approved migration/backup windows?
- Is Supabase Auth already configured? Are users already invited/created, and what stable user ID should map to each employee? Are MFA, SSO, email confirmation and account recovery required?
- Which RLS policies, grants, exposed schemas, anon/authenticated/service roles and Edge Functions already exist? Are direct client-to-database queries allowed, or must all writes go through server-side Prisma?
- Are private Storage buckets already present? What are their access policies, retention rules, size/type limits, and existing file-object migration requirements?
- Which fields and datasets are authoritative for employee IDs, department assignments, roles, reporting lines, attendance, leave and TDS?
- Are there company-approved definitions for financial periods, currencies/precision, statuses, time zones, retention, audit/legal holds and sensitive PAN/TAN handling?
- What Render deployment environments/secrets/network rules are planned, and how should Prisma connection pooling/direct connections and migration execution be managed?
- Can the company confirm whether the local TDS migration is already represented in a canonical database migration history, and whether the local DB contains any approved data to preserve? Local row contents were not inspected.

## 19. Recommended Next Steps

1. Wait for company access; obtain read-only Supabase inspection permissions first.
2. Compare the company schema and migration history against this local SQLite inventory without changing either database.
3. Agree on employee identity, department authorization, data ownership and Supabase Auth/RLS boundaries.
4. Draft a PostgreSQL-native schema/migration plan and data mapping; review it with the company database owner.
5. Replace or quarantine destructive demo seeding before any shared-environment work.
6. Implement and test only after the inspection, access review, and migration approval are complete.

**Inspection boundary:** This document records repository/schema/API evidence only. Company Supabase configuration, production data, RLS, Storage, Auth users, deployed environment variables and Render settings remain **NOT VERIFIED**.
