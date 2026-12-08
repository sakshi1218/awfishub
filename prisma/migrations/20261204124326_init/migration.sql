-- CreateTable
CREATE TABLE "Department" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "headOfDepartmentId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Employee" (
    "id" UUID NOT NULL,
    "employeeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "avatarUrl" TEXT,
    "designation" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'EMPLOYEE',
    "departmentId" UUID,
    "reportingManagerId" UUID,
    "reportingDirectorId" UUID,
    "joiningDate" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "responsibilities" TEXT,
    "leaveBalanceCasual" INTEGER NOT NULL DEFAULT 12,
    "leaveBalanceSick" INTEGER NOT NULL DEFAULT 10,
    "leaveBalancePrivilege" INTEGER NOT NULL DEFAULT 15,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TdsCredential" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "passwordHash" TEXT,
    "setupTokenHash" TEXT,
    "setupTokenExpiresAt" TIMESTAMPTZ(3),
    "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TdsCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TdsSession" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TdsSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TdsAccess" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "permission" TEXT NOT NULL,
    "grantedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TdsAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TdsFiling" (
    "id" UUID NOT NULL,
    "deducteeName" TEXT NOT NULL,
    "deducteeNameKey" TEXT NOT NULL,
    "deducteeCategory" TEXT NOT NULL,
    "deducteeReference" TEXT,
    "deducteeEmployeeId" UUID,
    "deducteeCollegeId" UUID,
    "panNumber" TEXT,
    "tanNumber" TEXT,
    "financialYear" TEXT NOT NULL,
    "quarter" TEXT NOT NULL,
    "returnType" TEXT NOT NULL DEFAULT 'OTHER',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "correctionReason" TEXT,
    "correctionOfId" UUID,
    "tdsAmount" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "dueDate" TIMESTAMPTZ(3),
    "filingDate" TIMESTAMPTZ(3),
    "acknowledgementRef" TEXT,
    "assignedToId" UUID,
    "assignedAt" TIMESTAMPTZ(3),
    "responsibilityStatus" TEXT NOT NULL DEFAULT 'UNASSIGNED',
    "responsibilityRemarks" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "remarks" TEXT,
    "createdById" UUID NOT NULL,
    "updatedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TdsFiling_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TdsStatusHistory" (
    "id" UUID NOT NULL,
    "filingId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "details" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TdsStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TdsAssignmentHistory" (
    "id" UUID NOT NULL,
    "filingId" UUID NOT NULL,
    "assignedToId" UUID,
    "fromAssignedToId" UUID,
    "actorId" UUID NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "remarks" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TdsAssignmentHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportingHistory" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "previousManagerId" UUID,
    "newManagerId" UUID,
    "previousDirectorId" UUID,
    "newDirectorId" UUID,
    "changeDate" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    "changedById" UUID,

    CONSTRAINT "ReportingHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Task" (
    "id" UUID NOT NULL,
    "taskId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "departmentId" UUID,
    "assignedById" UUID NOT NULL,
    "assignedToId" UUID NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "startDate" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "progressPercentage" INTEGER NOT NULL DEFAULT 0,
    "approvalStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "approvalComments" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskAttachment" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileSize" TEXT,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskComment" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyReport" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "reportDate" TEXT NOT NULL,
    "tasksWorkedOn" TEXT NOT NULL,
    "tasksCompleted" TEXT NOT NULL,
    "tasksPending" TEXT NOT NULL,
    "timeSpentHours" DOUBLE PRECISION NOT NULL DEFAULT 8.0,
    "workDescription" TEXT NOT NULL,
    "challengesFaced" TEXT,
    "planForTomorrow" TEXT,
    "supportingAttachments" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "reviewComments" TEXT,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DailyReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Meeting" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "meetingType" TEXT NOT NULL,
    "agenda" TEXT NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 45,
    "locationOrLink" TEXT NOT NULL DEFAULT 'MindLyft Conference Room / Google Meet',
    "hostId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "notes" TEXT,
    "decisions" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingParticipant" (
    "id" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "attendanceStatus" TEXT NOT NULL DEFAULT 'INVITED',
    "notes" TEXT,

    CONSTRAINT "MeetingParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeetingActionItem" (
    "id" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "assignedToId" UUID NOT NULL,
    "deadline" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "convertedTaskId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MeetingActionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "College" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "state" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address" TEXT,
    "website" TEXT,
    "tier" TEXT NOT NULL DEFAULT 'TIER_2',
    "type" TEXT NOT NULL DEFAULT 'ENGINEERING',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "College_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeContact" (
    "id" UUID NOT NULL,
    "collegeId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "department" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CollegeContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeVisit" (
    "id" UUID NOT NULL,
    "collegeId" UUID NOT NULL,
    "visitedById" UUID NOT NULL,
    "visitDate" TIMESTAMPTZ(3) NOT NULL,
    "contactPersonName" TEXT NOT NULL,
    "contactDesignation" TEXT NOT NULL,
    "contactPhone" TEXT,
    "contactEmail" TEXT,
    "purpose" TEXT NOT NULL,
    "discussionDetails" TEXT NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'FOLLOWUP_REQUIRED',
    "interestLevel" TEXT NOT NULL DEFAULT 'MEDIUM',
    "nextFollowupDate" TIMESTAMPTZ(3),
    "photosAndDocs" TEXT,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CollegeVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FDPSession" (
    "id" UUID NOT NULL,
    "collegeId" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "sessionDate" TIMESTAMPTZ(3) NOT NULL,
    "trainerName" TEXT NOT NULL,
    "trainerEmployeeId" UUID,
    "participantsCount" INTEGER NOT NULL DEFAULT 0,
    "durationHours" DOUBLE PRECISION NOT NULL DEFAULT 3.0,
    "attendanceDetails" TEXT,
    "feedbackSummary" TEXT,
    "certificatesIssuedCount" INTEGER NOT NULL DEFAULT 0,
    "photosAndDocs" TEXT,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FDPSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeAgreement" (
    "id" UUID NOT NULL,
    "collegeId" UUID NOT NULL,
    "agreementType" TEXT NOT NULL,
    "signingDate" TIMESTAMPTZ(3) NOT NULL,
    "validityMonths" INTEGER NOT NULL DEFAULT 12,
    "expiryDate" TIMESTAMPTZ(3) NOT NULL,
    "authorizedSignatoryMindLyft" TEXT NOT NULL DEFAULT 'Founder / Director',
    "authorizedSignatoryCollege" TEXT NOT NULL,
    "agreementStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
    "documentUrl" TEXT,
    "renewalDate" TIMESTAMPTZ(3),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CollegeAgreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesLead" (
    "id" UUID NOT NULL,
    "collegeId" UUID,
    "clientName" TEXT NOT NULL,
    "contactPerson" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "interestedService" TEXT NOT NULL,
    "leadSource" TEXT NOT NULL DEFAULT 'COLLEGE_VISIT',
    "assignedToId" UUID,
    "interestLevel" TEXT NOT NULL DEFAULT 'HIGH',
    "estimatedDealValue" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "currentStage" TEXT NOT NULL DEFAULT 'NEW_LEAD',
    "lostReason" TEXT,
    "lastInteractionDate" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextFollowupDate" TIMESTAMPTZ(3),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SalesLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesFollowup" (
    "id" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "conductedById" UUID NOT NULL,
    "followupDate" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "interactionType" TEXT NOT NULL DEFAULT 'CALL',
    "summary" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "nextFollowupDate" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesFollowup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesTarget" (
    "id" UUID NOT NULL,
    "employeeId" UUID,
    "departmentId" UUID,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "targetVisits" INTEGER NOT NULL DEFAULT 15,
    "achievedVisits" INTEGER NOT NULL DEFAULT 0,
    "targetFDPs" INTEGER NOT NULL DEFAULT 4,
    "achievedFDPs" INTEGER NOT NULL DEFAULT 0,
    "targetAgreements" INTEGER NOT NULL DEFAULT 2,
    "achievedAgreements" INTEGER NOT NULL DEFAULT 0,
    "targetRevenue" DOUBLE PRECISION NOT NULL DEFAULT 500000,
    "achievedRevenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SalesTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attendance" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "date" TEXT NOT NULL,
    "checkInTime" TIMESTAMPTZ(3),
    "checkOutTime" TIMESTAMPTZ(3),
    "status" TEXT NOT NULL DEFAULT 'PRESENT',
    "workHours" DOUBLE PRECISION DEFAULT 8.5,
    "notes" TEXT,
    "location" TEXT NOT NULL DEFAULT 'Headquarters / MindLyft Campus',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" UUID NOT NULL,
    "leaveNumber" TEXT NOT NULL,
    "employeeId" UUID NOT NULL,
    "leaveType" TEXT NOT NULL,
    "startDate" TIMESTAMPTZ(3) NOT NULL,
    "endDate" TIMESTAMPTZ(3) NOT NULL,
    "totalDays" DOUBLE PRECISION NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "approvedById" UUID,
    "approvedAt" TIMESTAMPTZ(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'SYSTEM',
    "linkUrl" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "details" TEXT,
    "ipAddress" TEXT DEFAULT '127.0.0.1',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Department_name_key" ON "Department"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Department_code_key" ON "Department"("code");

-- CreateIndex
CREATE INDEX "Department_headOfDepartmentId_idx" ON "Department"("headOfDepartmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_employeeId_key" ON "Employee"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_email_key" ON "Employee"("email");

-- CreateIndex
CREATE INDEX "Employee_departmentId_idx" ON "Employee"("departmentId");

-- CreateIndex
CREATE INDEX "Employee_reportingManagerId_idx" ON "Employee"("reportingManagerId");

-- CreateIndex
CREATE INDEX "Employee_reportingDirectorId_idx" ON "Employee"("reportingDirectorId");

-- CreateIndex
CREATE UNIQUE INDEX "TdsCredential_employeeId_key" ON "TdsCredential"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "TdsCredential_setupTokenHash_key" ON "TdsCredential"("setupTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "TdsSession_tokenHash_key" ON "TdsSession"("tokenHash");

-- CreateIndex
CREATE INDEX "TdsSession_employeeId_expiresAt_idx" ON "TdsSession"("employeeId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "TdsAccess_employeeId_key" ON "TdsAccess"("employeeId");

-- CreateIndex
CREATE INDEX "TdsAccess_grantedById_idx" ON "TdsAccess"("grantedById");

-- CreateIndex
CREATE INDEX "TdsFiling_status_dueDate_idx" ON "TdsFiling"("status", "dueDate");

-- CreateIndex
CREATE INDEX "TdsFiling_assignedToId_idx" ON "TdsFiling"("assignedToId");

-- CreateIndex
CREATE INDEX "TdsFiling_correctionOfId_idx" ON "TdsFiling"("correctionOfId");

-- CreateIndex
CREATE INDEX "TdsFiling_deducteeEmployeeId_idx" ON "TdsFiling"("deducteeEmployeeId");

-- CreateIndex
CREATE INDEX "TdsFiling_deducteeCollegeId_idx" ON "TdsFiling"("deducteeCollegeId");

-- CreateIndex
CREATE INDEX "TdsFiling_responsibilityStatus_assignedToId_idx" ON "TdsFiling"("responsibilityStatus", "assignedToId");

-- CreateIndex
CREATE INDEX "TdsFiling_createdById_idx" ON "TdsFiling"("createdById");

-- CreateIndex
CREATE INDEX "TdsFiling_updatedById_idx" ON "TdsFiling"("updatedById");

-- CreateIndex
CREATE UNIQUE INDEX "TdsFiling_deducteeCategory_deducteeNameKey_financialYear_qu_key" ON "TdsFiling"("deducteeCategory", "deducteeNameKey", "financialYear", "quarter", "returnType", "revision");

-- CreateIndex
CREATE INDEX "TdsStatusHistory_filingId_createdAt_idx" ON "TdsStatusHistory"("filingId", "createdAt");

-- CreateIndex
CREATE INDEX "TdsStatusHistory_actorId_idx" ON "TdsStatusHistory"("actorId");

-- CreateIndex
CREATE INDEX "TdsAssignmentHistory_filingId_createdAt_idx" ON "TdsAssignmentHistory"("filingId", "createdAt");

-- CreateIndex
CREATE INDEX "TdsAssignmentHistory_assignedToId_createdAt_idx" ON "TdsAssignmentHistory"("assignedToId", "createdAt");

-- CreateIndex
CREATE INDEX "TdsAssignmentHistory_fromAssignedToId_idx" ON "TdsAssignmentHistory"("fromAssignedToId");

-- CreateIndex
CREATE INDEX "TdsAssignmentHistory_actorId_idx" ON "TdsAssignmentHistory"("actorId");

-- CreateIndex
CREATE INDEX "ReportingHistory_employeeId_changeDate_idx" ON "ReportingHistory"("employeeId", "changeDate");

-- CreateIndex
CREATE UNIQUE INDEX "Task_taskId_key" ON "Task"("taskId");

-- CreateIndex
CREATE INDEX "Task_assignedToId_idx" ON "Task"("assignedToId");

-- CreateIndex
CREATE INDEX "Task_assignedById_idx" ON "Task"("assignedById");

-- CreateIndex
CREATE INDEX "Task_departmentId_idx" ON "Task"("departmentId");

-- CreateIndex
CREATE INDEX "Task_status_deadline_idx" ON "Task"("status", "deadline");

-- CreateIndex
CREATE INDEX "TaskAttachment_taskId_idx" ON "TaskAttachment"("taskId");

-- CreateIndex
CREATE INDEX "TaskAttachment_uploadedById_idx" ON "TaskAttachment"("uploadedById");

-- CreateIndex
CREATE INDEX "TaskComment_taskId_createdAt_idx" ON "TaskComment"("taskId", "createdAt");

-- CreateIndex
CREATE INDEX "TaskComment_authorId_idx" ON "TaskComment"("authorId");

-- CreateIndex
CREATE INDEX "DailyReport_reviewedById_idx" ON "DailyReport"("reviewedById");

-- CreateIndex
CREATE UNIQUE INDEX "DailyReport_employeeId_reportDate_key" ON "DailyReport"("employeeId", "reportDate");

-- CreateIndex
CREATE INDEX "Meeting_hostId_idx" ON "Meeting"("hostId");

-- CreateIndex
CREATE INDEX "MeetingParticipant_employeeId_idx" ON "MeetingParticipant"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingParticipant_meetingId_employeeId_key" ON "MeetingParticipant"("meetingId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "MeetingActionItem_convertedTaskId_key" ON "MeetingActionItem"("convertedTaskId");

-- CreateIndex
CREATE INDEX "MeetingActionItem_meetingId_idx" ON "MeetingActionItem"("meetingId");

-- CreateIndex
CREATE INDEX "MeetingActionItem_assignedToId_idx" ON "MeetingActionItem"("assignedToId");

-- CreateIndex
CREATE UNIQUE INDEX "College_name_key" ON "College"("name");

-- CreateIndex
CREATE UNIQUE INDEX "College_code_key" ON "College"("code");

-- CreateIndex
CREATE INDEX "CollegeContact_collegeId_idx" ON "CollegeContact"("collegeId");

-- CreateIndex
CREATE INDEX "CollegeVisit_collegeId_idx" ON "CollegeVisit"("collegeId");

-- CreateIndex
CREATE INDEX "CollegeVisit_visitedById_idx" ON "CollegeVisit"("visitedById");

-- CreateIndex
CREATE INDEX "FDPSession_collegeId_idx" ON "FDPSession"("collegeId");

-- CreateIndex
CREATE INDEX "FDPSession_trainerEmployeeId_idx" ON "FDPSession"("trainerEmployeeId");

-- CreateIndex
CREATE INDEX "CollegeAgreement_collegeId_idx" ON "CollegeAgreement"("collegeId");

-- CreateIndex
CREATE INDEX "SalesLead_collegeId_idx" ON "SalesLead"("collegeId");

-- CreateIndex
CREATE INDEX "SalesLead_assignedToId_idx" ON "SalesLead"("assignedToId");

-- CreateIndex
CREATE INDEX "SalesFollowup_leadId_idx" ON "SalesFollowup"("leadId");

-- CreateIndex
CREATE INDEX "SalesFollowup_conductedById_idx" ON "SalesFollowup"("conductedById");

-- CreateIndex
CREATE INDEX "SalesTarget_employeeId_idx" ON "SalesTarget"("employeeId");

-- CreateIndex
CREATE INDEX "SalesTarget_departmentId_idx" ON "SalesTarget"("departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Attendance_employeeId_date_key" ON "Attendance"("employeeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRequest_leaveNumber_key" ON "LeaveRequest"("leaveNumber");

-- CreateIndex
CREATE INDEX "LeaveRequest_employeeId_idx" ON "LeaveRequest"("employeeId");

-- CreateIndex
CREATE INDEX "LeaveRequest_approvedById_idx" ON "LeaveRequest"("approvedById");

-- CreateIndex
CREATE INDEX "Notification_recipientId_isRead_createdAt_idx" ON "Notification"("recipientId", "isRead", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");

-- AddForeignKey
ALTER TABLE "Department" ADD CONSTRAINT "Department_headOfDepartmentId_fkey" FOREIGN KEY ("headOfDepartmentId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_reportingManagerId_fkey" FOREIGN KEY ("reportingManagerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_reportingDirectorId_fkey" FOREIGN KEY ("reportingDirectorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsCredential" ADD CONSTRAINT "TdsCredential_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsSession" ADD CONSTRAINT "TdsSession_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsAccess" ADD CONSTRAINT "TdsAccess_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsAccess" ADD CONSTRAINT "TdsAccess_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsFiling" ADD CONSTRAINT "TdsFiling_deducteeEmployeeId_fkey" FOREIGN KEY ("deducteeEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsFiling" ADD CONSTRAINT "TdsFiling_deducteeCollegeId_fkey" FOREIGN KEY ("deducteeCollegeId") REFERENCES "College"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsFiling" ADD CONSTRAINT "TdsFiling_correctionOfId_fkey" FOREIGN KEY ("correctionOfId") REFERENCES "TdsFiling"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsFiling" ADD CONSTRAINT "TdsFiling_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsFiling" ADD CONSTRAINT "TdsFiling_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsFiling" ADD CONSTRAINT "TdsFiling_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsStatusHistory" ADD CONSTRAINT "TdsStatusHistory_filingId_fkey" FOREIGN KEY ("filingId") REFERENCES "TdsFiling"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsStatusHistory" ADD CONSTRAINT "TdsStatusHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsAssignmentHistory" ADD CONSTRAINT "TdsAssignmentHistory_filingId_fkey" FOREIGN KEY ("filingId") REFERENCES "TdsFiling"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsAssignmentHistory" ADD CONSTRAINT "TdsAssignmentHistory_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsAssignmentHistory" ADD CONSTRAINT "TdsAssignmentHistory_fromAssignedToId_fkey" FOREIGN KEY ("fromAssignedToId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdsAssignmentHistory" ADD CONSTRAINT "TdsAssignmentHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportingHistory" ADD CONSTRAINT "ReportingHistory_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportingHistory" ADD CONSTRAINT "ReportingHistory_previousManagerId_fkey" FOREIGN KEY ("previousManagerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportingHistory" ADD CONSTRAINT "ReportingHistory_newManagerId_fkey" FOREIGN KEY ("newManagerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportingHistory" ADD CONSTRAINT "ReportingHistory_previousDirectorId_fkey" FOREIGN KEY ("previousDirectorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportingHistory" ADD CONSTRAINT "ReportingHistory_newDirectorId_fkey" FOREIGN KEY ("newDirectorId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportingHistory" ADD CONSTRAINT "ReportingHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskAttachment" ADD CONSTRAINT "TaskAttachment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskAttachment" ADD CONSTRAINT "TaskAttachment_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReport" ADD CONSTRAINT "DailyReport_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReport" ADD CONSTRAINT "DailyReport_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingParticipant" ADD CONSTRAINT "MeetingParticipant_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingParticipant" ADD CONSTRAINT "MeetingParticipant_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingActionItem" ADD CONSTRAINT "MeetingActionItem_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingActionItem" ADD CONSTRAINT "MeetingActionItem_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeetingActionItem" ADD CONSTRAINT "MeetingActionItem_convertedTaskId_fkey" FOREIGN KEY ("convertedTaskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeContact" ADD CONSTRAINT "CollegeContact_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "College"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeVisit" ADD CONSTRAINT "CollegeVisit_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "College"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeVisit" ADD CONSTRAINT "CollegeVisit_visitedById_fkey" FOREIGN KEY ("visitedById") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FDPSession" ADD CONSTRAINT "FDPSession_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "College"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FDPSession" ADD CONSTRAINT "FDPSession_trainerEmployeeId_fkey" FOREIGN KEY ("trainerEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeAgreement" ADD CONSTRAINT "CollegeAgreement_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "College"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesLead" ADD CONSTRAINT "SalesLead_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "College"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesLead" ADD CONSTRAINT "SalesLead_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesFollowup" ADD CONSTRAINT "SalesFollowup_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "SalesLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesFollowup" ADD CONSTRAINT "SalesFollowup_conductedById_fkey" FOREIGN KEY ("conductedById") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesTarget" ADD CONSTRAINT "SalesTarget_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesTarget" ADD CONSTRAINT "SalesTarget_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
