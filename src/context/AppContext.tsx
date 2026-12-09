'use client';

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext';
import { readDarkPalettePreference, saveDarkPalettePreference } from '@/lib/dark-palette-preference';
import {
  RoleType,
  DepartmentType,
  Employee,
  RoleSeat,
  PermissionMatrixRow,
  TaskItem,
  TaskLifecycleStatus,
  TaskPriority,
  DirectorPriority,
  FollowUpItem,
  DailyWorkReport,
  CampaignWorkspace,
  SocialMediaMetric,
  PodcastEpisode,
  ReelItem,
  CRMLead,
  CRMPipelineStage,
  CollegePartner,
  ExpertProfile,
  OpenMarketLead,
  TeleCallerRecord,
  CallOutcome,
  CounselingSession,
  TechnicalBug,
  CourseCatalogItem,
  BatchItem,
  StudentRecord,
  CompanyEvent,
  CompanyAsset,
  AssetLifecycleStatus,
  ExpenseClaim,
  RecurringBill,
  GSTRecord,
  DocumentRecord,
  NotificationItem,
} from '@/types';
import { INITIAL_PERMISSION_MATRIX } from '@/data/constants/roles';
import { MOCK_EMPLOYEES, MOCK_ROLE_SEATS } from '@/data/mock/employees';
import { MOCK_TASKS, MOCK_FOLLOWUPS, MOCK_DAILY_REPORTS } from '@/data/mock/tasks';
import {
  MOCK_CAMPAIGNS,
  MOCK_SOCIAL_METRICS,
  MOCK_PODCASTS,
  MOCK_REELS,
  MOCK_COUNSELING_SESSIONS,
  MOCK_TECHNICAL_BUGS,
  MOCK_EVENTS,
  MOCK_DOCUMENTS,
  MOCK_NOTIFICATIONS,
} from '@/data/mock/operations';
import {
  MOCK_CRM_LEADS,
  MOCK_COLLEGES,
  MOCK_EXPERTS,
  MOCK_OPEN_MARKET_LEADS,
  MOCK_TELECALLER_RECORDS,
} from '@/data/mock/crm';
import { MOCK_COURSES, MOCK_BATCHES, MOCK_STUDENTS } from '@/data/mock/education';
import {
  MOCK_ASSETS,
  MOCK_EXPENSE_CLAIMS,
  MOCK_RECURRING_BILLS,
  MOCK_GST_RECORDS,
} from '@/data/mock/financeAssets';

export type DarkPalette = 'default' | 'gold';

interface AppContextType {
  // Active Role & Theme
  currentRole: RoleType;
  currentEmployee: Employee;
  switchRole: (role: RoleType, employeeId?: string) => void;
  switchEmployee: (employeeId: string) => void;
  /** M14: true only after an explicit demo persona choice AND while signed in with an eligible identity. Mock-data presentation only; never identity. */
  demoPreview: boolean;
  exitDemoPreview: () => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
  darkPalette: DarkPalette;
  setDarkPalette: (palette: DarkPalette) => void;

  // Role helpers
  isChairperson: boolean;
  isDirector: boolean;
  isOperationHead: boolean;
  isTeamLead: boolean;
  isFaculty: boolean;
  isStaff: boolean;
  isIntern: boolean;

  // Division scoping helper for Directors (prevents seeing other Directors' divisions)
  getDirectorAllowedDepartments: (directorId: string) => DepartmentType[];
  getVisibleTasksForCurrentUser: () => TaskItem[];
  getVisibleEmployees: (includeOtherTeams?: boolean) => Employee[];
  getEmployeeWorkload: (employeeId: string) => {
    activeCount: number;
    inProgressCount: number;
    submittedCount: number;
    overdueCount: number;
    criticalCount: number;
    nextDueDate: string | null;
    availability: 'Free' | 'Light' | 'Busy' | 'Overloaded';
    tasks: TaskItem[];
    activeTasks: TaskItem[];
  };
  getPriorityConflicts: () => Array<{
    employeeId: string;
    employeeName: string;
    tasks: TaskItem[];
    escalated: boolean;
  }>;
  directorPriorityOrder: string;
  setDirectorPriorityOrder: (order: string) => void;
  activeToast: NotificationItem | null;
  dismissToast: () => void;

  // Collections
  employees: Employee[];
  roleSeats: RoleSeat[];
  permissionMatrix: PermissionMatrixRow[];
  tasks: TaskItem[];
  followUps: FollowUpItem[];
  dailyReports: DailyWorkReport[];
  campaigns: CampaignWorkspace[];
  socialMetrics: SocialMediaMetric[];
  podcasts: PodcastEpisode[];
  reels: ReelItem[];
  crmLeads: CRMLead[];
  colleges: CollegePartner[];
  experts: ExpertProfile[];
  openMarketLeads: OpenMarketLead[];
  telecallerRecords: TeleCallerRecord[];
  counselingSessions: CounselingSession[];
  technicalBugs: TechnicalBug[];
  courses: CourseCatalogItem[];
  batches: BatchItem[];
  students: StudentRecord[];
  events: CompanyEvent[];
  assets: CompanyAsset[];
  expenseClaims: ExpenseClaim[];
  recurringBills: RecurringBill[];
  gstRecords: GSTRecord[];
  documents: DocumentRecord[];
  notifications: NotificationItem[];

  // Actions
  addEmployee: (emp: Omit<Employee, 'id' | 'permanentId' | 'activityHistory'>) => void;
  updateEmployee: (id: string, updates: Partial<Employee>) => void;
  transferEmployeeDepartment: (id: string, dept: DepartmentType, seatId: string) => void;
  updateOffboardingChecklist: (
    id: string,
    key: keyof NonNullable<Employee['offboardingChecklist']>,
    val: boolean
  ) => void;
  togglePermission: (
    moduleName: string,
    role: RoleType,
    field: 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export'
  ) => void;
  addTask: (task: Omit<TaskItem, 'id' | 'transferHistory' | 'priorityHistory' | 'comments'>) => void;
  updateTaskStatus: (taskId: string, status: TaskLifecycleStatus, progressPct?: number, note?: string) => void;
  editTaskDetails: (
    taskId: string,
    updates: {
      title?: string;
      assignedToId?: string;
      dueDate?: string;
      dueTime?: string;
      priority?: TaskPriority;
      status?: TaskLifecycleStatus;
    }
  ) => void;
  transferTask: (taskId: string, newAssigneeId: string, reason: string) => void;
  respondToTask: (taskId: string, responseStatus: 'Accepted' | 'Reschedule Requested' | 'Declined', reason?: string) => void;
  addTaskComment: (taskId: string, text: string) => void;
  escalatePriorityConflict: (taskIds: string[]) => void;
  founderOverridePriority: (
    taskId: string,
    newPriority: TaskPriority,
    newDirectorPriority: DirectorPriority,
    newDueDate: string,
    decisionNote: string
  ) => void;
  submitDailyReport: (report: Omit<DailyWorkReport, 'id' | 'status'>) => void;
  reviewDailyReport: (reportId: string, status: 'Reviewed' | 'Changes Requested') => void;
  addCampaign: (campaign: Omit<CampaignWorkspace, 'id'>) => void;
  updatePodcastStage: (id: string, stage: PodcastEpisode['stage']) => void;
  updateReelStage: (id: string, stage: ReelItem['stage']) => void;
  updateCRMStage: (id: string, stage: CRMPipelineStage) => void;
  addCRMLead: (lead: Omit<CRMLead, 'id' | 'interactionHistory'>) => void;
  updateOpenMarketStage: (id: string, stage: CRMPipelineStage) => void;
  updateCollegeWorkshop: (id: string, status: CollegePartner['workshopStatus']) => void;
  addTeleCallerRecord: (rec: Omit<TeleCallerRecord, 'id'>) => void;
  updateTeleCallerOutcome: (id: string, outcome: CallOutcome, notes?: string) => void;
  updateBugStatus: (id: string, status: TechnicalBug['status']) => void;
  addStudent: (student: Omit<StudentRecord, 'id'>) => void;
  bulkImportStudents: (rows: Omit<StudentRecord, 'id'>[]) => void;
  updateStudentAttendance: (studentId: string, present: boolean) => void;
  addBatch: (batch: Omit<BatchItem, 'id'>) => void;
  assignAsset: (assetId: string, employeeId: string) => void;
  returnAsset: (assetId: string, status: AssetLifecycleStatus) => void;
  submitExpenseClaim: (claim: Omit<ExpenseClaim, 'id' | 'status'>) => void;
  updateExpenseClaimStatus: (claimId: string, status: ExpenseClaim['status']) => void;
  markBillPaid: (billId: string) => void;
  addDocument: (doc: Omit<DocumentRecord, 'id'>) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: (userId?: string) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

// M14: the neutral state for signed-out, unlinked, ineligible, loading or failed sessions. Its role is a sentinel
// and it has no permissions. A verified Founder receives a UI projection of the real RBAC identity below; it never
// enables demo preview state. APIs authorize the verified session independently.
export const NO_PERSONA_ROLE = 'NO_PERSONA' as unknown as RoleType;
const NO_DEMO_PERSONA: Employee = {
  id: 'NO-DEMO-PERSONA',
  permanentId: 'NO-DEMO-PERSONA',
  name: 'No demo persona',
  email: '',
  phone: '',
  designation: 'Demo preview is off',
  role: NO_PERSONA_ROLE,
  department: 'Interns',
  team: 'No demo persona',
  employmentType: 'Full-time',
  joiningDate: '',
  reportingManagerId: null,
  reportingManagerName: '',
  reportingDirectorId: null,
  responsibleDepartments: [],
  roleSeatId: '',
  employmentStatus: 'Active',
  avatarInitials: 'ND',
  avatarColor: 'bg-slate-500',
  bio: '',
  responsibilities: [],
  skills: [],
  activityHistory: [],
};

function getDefaultEmployee(role: RoleType, list: Employee[]): Employee {
  const map: Record<RoleType, string> = {
    CHAIRPERSON: 'AWF-EMP-001',
    DIRECTOR: 'AWF-EMP-002',
    OPERATION_HEAD: 'AWF-EMP-005',
    TEAM_LEAD: 'AWF-EMP-008',
    FACULTY: 'AWF-EMP-011',
    STAFF: 'AWF-EMP-013',
    INTERN: 'AWF-INT-001',
  };
  return list.find((e) => e.id === map[role]) || list[0];
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [darkMode, setDarkMode] = useState(false);
  const [darkPalette, setDarkPaletteState] = useState<DarkPalette>('default');
  const paletteTransitionTimer = useRef<number | null>(null);
  const [employees, setEmployees] = useState<Employee[]>(MOCK_EMPLOYEES);
  const [roleSeats] = useState<RoleSeat[]>(MOCK_ROLE_SEATS);
  const [permissionMatrix, setPermissionMatrix] = useState<PermissionMatrixRow[]>(INITIAL_PERMISSION_MATRIX);
  const [tasks, setTasks] = useState<TaskItem[]>(MOCK_TASKS);
  const [followUps] = useState<FollowUpItem[]>(MOCK_FOLLOWUPS);
  const [dailyReports, setDailyReports] = useState<DailyWorkReport[]>(MOCK_DAILY_REPORTS);
  const [campaigns, setCampaigns] = useState<CampaignWorkspace[]>(MOCK_CAMPAIGNS);
  const [socialMetrics] = useState<SocialMediaMetric[]>(MOCK_SOCIAL_METRICS);
  const [podcasts, setPodcasts] = useState<PodcastEpisode[]>(MOCK_PODCASTS);
  const [reels, setReels] = useState<ReelItem[]>(MOCK_REELS);
  const [crmLeads, setCrmLeads] = useState<CRMLead[]>(MOCK_CRM_LEADS);
  const [colleges, setColleges] = useState<CollegePartner[]>(MOCK_COLLEGES);
  const [experts] = useState<ExpertProfile[]>(MOCK_EXPERTS);
  const [openMarketLeads, setOpenMarketLeads] = useState<OpenMarketLead[]>(MOCK_OPEN_MARKET_LEADS);
  const [telecallerRecords, setTelecallerRecords] = useState<TeleCallerRecord[]>(MOCK_TELECALLER_RECORDS);
  const [counselingSessions] = useState<CounselingSession[]>(MOCK_COUNSELING_SESSIONS);
  const [technicalBugs, setTechnicalBugs] = useState<TechnicalBug[]>(MOCK_TECHNICAL_BUGS);
  const [courses] = useState<CourseCatalogItem[]>(MOCK_COURSES);
  const [batches, setBatches] = useState<BatchItem[]>(MOCK_BATCHES);
  const [students, setStudents] = useState<StudentRecord[]>(MOCK_STUDENTS);
  const [events] = useState<CompanyEvent[]>(MOCK_EVENTS);
  const [assets, setAssets] = useState<CompanyAsset[]>(MOCK_ASSETS);
  const [expenseClaims, setExpenseClaims] = useState<ExpenseClaim[]>(MOCK_EXPENSE_CLAIMS);
  const [recurringBills, setRecurringBills] = useState<RecurringBill[]>(MOCK_RECURRING_BILLS);
  const [gstRecords] = useState<GSTRecord[]>(MOCK_GST_RECORDS);
  const [documents, setDocuments] = useState<DocumentRecord[]>(MOCK_DOCUMENTS);
  const [notifications, setNotifications] = useState<NotificationItem[]>(MOCK_NOTIFICATIONS);
  const [activeToast, setActiveToast] = useState<NotificationItem | null>(null);
  const dismissToast = () => setActiveToast(null);

  const pushTaskNotification = (params: {
    userId?: string;
    taskId?: string;
    type: string;
    title: string;
    message: string;
    category: NotificationItem['category'];
    priority?: TaskPriority;
    dueDate?: string;
  }) => {
    const recipient = employees.find((e) => e.id === params.userId);
    const useMyTasksRoute =
      recipient &&
      (recipient.role === 'TEAM_LEAD' ||
        recipient.role === 'STAFF' ||
        recipient.role === 'INTERN' ||
        recipient.role === 'FACULTY' ||
        ((recipient.role === 'DIRECTOR' || recipient.role === 'OPERATION_HEAD') &&
          (params.type === 'TASK_ASSIGNED' ||
            params.type === 'TASK_REASSIGNED' ||
            params.type === 'TASK_APPROVED' ||
            params.type === 'TASK_RETURNED' ||
            params.type === 'PRIORITY_OR_DATE_CHANGED')));
    const baseRoute = useMyTasksRoute ? '/my-tasks' : '/tasks';
    const newNotif: NotificationItem = {
      id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      userId: params.userId,
      taskId: params.taskId,
      type: params.type,
      title: params.title,
      message: params.message,
      category: params.category,
      createdBy: currentEmployee.name,
      createdAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      priority: params.priority,
      dueDate: params.dueDate,
      timestamp: 'Just now',
      isRead: false,
      targetUrl: params.taskId ? `${baseRoute}?taskId=${params.taskId}` : baseRoute,
    };
    setNotifications((prev) => [newNotif, ...prev]);
    setActiveToast(newNotif);
  };

  // M14: the selected persona is demo state only. It is presented ONLY while a demo preview is explicitly active
  // and the real /api/me identity is eligible. Outside preview, only a verified RBAC Founder gets a real-identity
  // UI projection; other consumers get NO_DEMO_PERSONA. Demo state never reaches AuthContext or APIs.
  const { status: authStatus, identity: authIdentity } = useAuth();
  // Preview needs a verified, signed-in AND eligible identity: /api/me reports 'signed-in' for ineligible accounts too.
  const previewEligible = authStatus === 'signed-in' && authIdentity?.eligible === true;
  const realFounderEmployee: Employee | null =
    previewEligible && authIdentity?.isFounder
      ? {
          ...NO_DEMO_PERSONA,
          id: authIdentity.employee.id,
          permanentId: authIdentity.employee.employeeId,
          name: authIdentity.employee.name,
          designation: authIdentity.employee.designation,
          role: 'CHAIRPERSON',
          department: 'Operation Team',
          team: 'Executive Board',
          employmentType: 'Full-time',
          employmentStatus: authIdentity.employee.status === 'INACTIVE' ? 'Offboarded' : 'Active',
          avatarInitials: authIdentity.employee.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase(),
        }
      : null;
  const [personaRole, setCurrentRole] = useState<RoleType>(NO_DEMO_PERSONA.role);
  const [personaEmployee, setCurrentEmployee] = useState<Employee>(NO_DEMO_PERSONA);
  const [demoPreviewRequested, setDemoPreview] = useState(false);
  const demoPreview = demoPreviewRequested && previewEligible;
  // Losing eligibility (sign-out, unlink, unverify, failure) ends the preview; it never resumes without a new choice.
  useEffect(() => {
    if (!previewEligible) setDemoPreview(false);
  }, [previewEligible]);
  const currentRole: RoleType = demoPreview ? personaRole : realFounderEmployee ? 'CHAIRPERSON' : NO_DEMO_PERSONA.role;
  const currentEmployee: Employee = demoPreview ? personaEmployee : realFounderEmployee ?? NO_DEMO_PERSONA;
  const exitDemoPreview = () => setDemoPreview(false);
  const [directorPriorityOrder, setDirectorPriorityOrder] = useState<string>(
    'Equal Authority (Founder Resolves Conflicts)'
  );

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', darkMode);
    if (darkMode && darkPalette === 'gold') {
      root.dataset.darkPalette = 'gold';
    } else {
      delete root.dataset.darkPalette;
    }
  }, [darkMode, darkPalette]);

  useEffect(() => {
    setDarkPaletteState(readDarkPalettePreference());
  }, []);

  const setDarkPalette = (palette: DarkPalette) => {
    const root = document.documentElement;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.dataset.darkPaletteTransition = 'true';
      if (paletteTransitionTimer.current !== null) {
        window.clearTimeout(paletteTransitionTimer.current);
      }
      paletteTransitionTimer.current = window.setTimeout(() => {
        delete root.dataset.darkPaletteTransition;
        paletteTransitionTimer.current = null;
      }, 400);
    }
    setDarkPaletteState(palette);
    saveDarkPalettePreference(palette);
  };

  const toggleDarkMode = () => setDarkMode((d) => !d);

  const switchRole = (role: RoleType, employeeId?: string) => {
    if (!previewEligible) return;
    setDemoPreview(true);
    setCurrentRole(role);
    if (role === 'CHAIRPERSON' && employeeId === 'ADMIN-001') {
      const chairperson = employees.find((employee) => employee.id === 'AWF-EMP-001');
      if (chairperson) {
        setCurrentEmployee({
          ...chairperson,
          id: 'ADMIN-001',
          permanentId: 'ADMIN-001',
          name: 'Administrator',
          email: 'admin@awfishub.in',
          designation: 'System Administrator',
          department: 'Operation Team',
        });
        return;
      }
    }
    if (employeeId) {
      const target = employees.find((e) => e.id === employeeId);
      if (target) {
        setCurrentEmployee(target);
        return;
      }
    }
    setCurrentEmployee(getDefaultEmployee(role, employees));
  };

  const switchEmployee = (employeeId: string) => {
    if (!previewEligible) return;
    const target = employees.find((e) => e.id === employeeId);
    if (target) {
      setDemoPreview(true);
      setCurrentEmployee(target);
      setCurrentRole(target.role);
    }
  };

  const getDirectorAllowedDepartments = (directorId: string): DepartmentType[] => {
    const emp = employees.find((e) => e.id === directorId);
    if (!emp) return [];
    if (emp.responsibleDepartments && emp.responsibleDepartments.length > 0) {
      return emp.responsibleDepartments;
    }
    return [emp.department];
  };

  const getVisibleEmployees = (_includeOtherTeams = false): Employee[] => {
    if (currentRole === 'CHAIRPERSON') {
      return employees.filter((e) => e.id !== currentEmployee.id && e.name !== currentEmployee.name);
    }
    if (currentRole === 'DIRECTOR' || currentRole === 'OPERATION_HEAD') {
      const allowed = getDirectorAllowedDepartments(currentEmployee.id);
      return employees.filter(
        (e) =>
          e.id !== currentEmployee.id &&
          e.role !== 'CHAIRPERSON' &&
          (e.reportingDirectorId === currentEmployee.id ||
            e.reportingManagerId === currentEmployee.id ||
            allowed.includes(e.department))
      );
    }
    return employees.filter((e) => e.id === currentEmployee.id);
  };

  const getEmployeeWorkload = (employeeId: string) => {
    const empTasks = tasks.filter((t) => t.assignedToId === employeeId);
    const activeTasks = empTasks.filter((t) => t.status !== 'Approved');
    const activeCount = activeTasks.length;
    const inProgressCount = activeTasks.filter((t) => t.status === 'In Progress').length;
    const submittedCount = activeTasks.filter((t) => t.status === 'Submitted').length;
    const overdueCount = activeTasks.filter((t) => t.dueDate < '2026-11-25').length;
    const criticalCount = activeTasks.filter((t) => t.priority === 'Critical').length;
    const hasOverdueCritical = activeTasks.some(
      (t) => t.priority === 'Critical' && t.dueDate < '2026-11-25'
    );
    const sortedDates = activeTasks
      .map((t) => t.dueDate)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    const nextDueDate = sortedDates[0] || null;

    let availability: 'Free' | 'Light' | 'Busy' | 'Overloaded' = 'Free';
    if (activeCount >= 6 || hasOverdueCritical) {
      availability = 'Overloaded';
    } else if (activeCount >= 3) {
      availability = 'Busy';
    } else if (activeCount >= 1) {
      availability = 'Light';
    }

    return {
      activeCount,
      inProgressCount,
      submittedCount,
      overdueCount,
      criticalCount,
      nextDueDate,
      availability,
      tasks: empTasks,
      activeTasks,
    };
  };

  const getVisibleTasksForCurrentUser = (): TaskItem[] => {
    if (currentRole === 'CHAIRPERSON') return tasks;
    const founder = employees.find((e) => e.role === 'CHAIRPERSON');
    const founderId = founder?.id;

    if (currentRole === 'DIRECTOR' || currentRole === 'OPERATION_HEAD') {
      const allowed = getDirectorAllowedDepartments(currentEmployee.id);
      const areaEmployeeIds = new Set(getVisibleEmployees().map((e) => e.id));
      return tasks.filter((t) => {
        // Always allow tasks assigned directly to this Director / Operational Head
        if (t.assignedToId === currentEmployee.id) {
          return true;
        }
        // Strictly hide Founder's tasks and other Directors' tasks
        if (founderId && (t.assignedToId === founderId || t.assignedById === founderId)) {
          return false;
        }
        if (t.assigningDirectorId && t.assigningDirectorId !== currentEmployee.id) {
          return false;
        }
        if (t.isPrivate && t.assignedById !== currentEmployee.id) {
          return false;
        }
        return (
          t.assigningDirectorId === currentEmployee.id ||
          t.assignedById === currentEmployee.id ||
          areaEmployeeIds.has(t.assignedToId) ||
          allowed.includes(t.department)
        );
      });
    }

    // Team Leads, Faculty, Staff, Interns: strictly only their own assigned tasks
    return tasks.filter((t) => t.assignedToId === currentEmployee.id);
  };

  const getPriorityConflicts = () => {
    const byEmployee = new Map<string, TaskItem[]>();
    tasks.forEach((t) => {
      if (t.status === 'Approved') return;
      if (!t.assigningDirectorId || !t.assignedToId) return;
      if (t.priority !== 'Critical' && t.priority !== 'High' && t.directorPriority !== 'Priority 1') return;
      const list = byEmployee.get(t.assignedToId) || [];
      list.push(t);
      byEmployee.set(t.assignedToId, list);
    });

    const conflicts: Array<{
      employeeId: string;
      employeeName: string;
      tasks: TaskItem[];
      escalated: boolean;
    }> = [];

    byEmployee.forEach((empTasks, employeeId) => {
      const uniqueDirectors = new Set(empTasks.map((t) => t.assigningDirectorId));
      if (uniqueDirectors.size >= 2) {
        conflicts.push({
          employeeId,
          employeeName: empTasks[0].assignedToName,
          tasks: empTasks,
          escalated: empTasks.some((t) => Boolean(t.conflictEscalated)),
        });
      }
    });

    return conflicts;
  };

  // Actions
  const addEmployee = (emp: Omit<Employee, 'id' | 'permanentId' | 'activityHistory'>) => {
    const num = employees.length + 1;
    const prefix = emp.role === 'INTERN' ? 'AWF-INT-' : 'AWF-EMP-';
    const id = `${prefix}${String(num).padStart(3, '0')}`;
    setEmployees((prev) => [
      {
        ...emp,
        id,
        permanentId: id,
        activityHistory: [{ date: new Date().toISOString().split('T')[0], action: 'Onboarded to AWFIS HUB' }],
      },
      ...prev,
    ]);
  };

  const updateEmployee = (id: string, updates: Partial<Employee>) => {
    setEmployees((prev) => prev.map((e) => (e.id === id ? { ...e, ...updates } : e)));
    if (demoPreview && personaEmployee.id === id) setCurrentEmployee((prev) => ({ ...prev, ...updates }));
  };

  const transferEmployeeDepartment = (id: string, dept: DepartmentType, seatId: string) => {
    setEmployees((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              department: dept,
              roleSeatId: seatId,
              activityHistory: [
                { date: new Date().toISOString().split('T')[0], action: `Transferred to ${dept} (${seatId})` },
                ...e.activityHistory,
              ],
            }
          : e
      )
    );
  };

  const updateOffboardingChecklist = (
    id: string,
    key: keyof NonNullable<Employee['offboardingChecklist']>,
    val: boolean
  ) => {
    setEmployees((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        const curr = e.offboardingChecklist || {
          assetsReturned: false,
          knowledgeHandoverDone: false,
          credentialsRevoked: false,
          exitInterviewCompleted: false,
          financialSettlementDone: false,
        };
        const next = { ...curr, [key]: val };
        const done = Object.values(next).every(Boolean);
        return { ...e, employmentStatus: done ? 'Offboarded' : 'Notice Period', offboardingChecklist: next };
      })
    );
  };

  const togglePermission = (
    moduleName: string,
    role: RoleType,
    field: 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export'
  ) => {
    setPermissionMatrix((prev) =>
      prev.map((row) =>
        row.module === moduleName
          ? {
              ...row,
              rolePermissions: {
                ...row.rolePermissions,
                [role]: {
                  ...row.rolePermissions[role],
                  [field]: !row.rolePermissions[role][field],
                },
              },
            }
          : row
      )
    );
  };

  const addTask = (task: Omit<TaskItem, 'id' | 'transferHistory' | 'priorityHistory' | 'comments'>) => {
    const id = `TSK-${Math.floor(118 + Math.random() * 880)}`;
    setTasks((prev) => [
      {
        ...task,
        id,
        employeeResponse: { status: 'Pending' },
        transferHistory: [],
        priorityHistory: [
          {
            id: `PH-${Date.now()}`,
            date: new Date().toISOString().split('T')[0],
            actorName: task.assigningDirectorName || currentEmployee.name,
            actorRole: currentRole,
            action: 'Initial Priority Assigned',
            newPriority: task.priority,
            newDirectorPriority: task.directorPriority,
            note: task.reasonForUrgency || 'Task created',
          },
        ],
        comments: [],
      },
      ...prev,
    ]);
    if (task.assignedToId) {
      pushTaskNotification({
        userId: task.assignedToId,
        taskId: id,
        type: 'TASK_ASSIGNED',
        title: `New task assigned by ${task.assignedByName}`,
        message: `New task assigned by ${task.assignedByName}: ${task.title} (Due ${task.dueDate})`,
        category: 'Task Assignment',
        priority: task.priority,
        dueDate: task.dueDate,
      });
    }
  };

  const escalatePriorityConflict = (taskIds: string[]) => {
    setTasks((prev) =>
      prev.map((t) => (taskIds.includes(t.id) ? { ...t, conflictEscalated: true } : t))
    );
  };

  const founderOverridePriority = (
    taskId: string,
    newPriority: TaskPriority,
    newDirectorPriority: DirectorPriority,
    newDueDate: string,
    decisionNote: string
  ) => {
    const today = new Date().toISOString().split('T')[0];
    const targetTask = tasks.find((t) => t.id === taskId);
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        return {
          ...t,
          priority: newPriority,
          directorPriority: newDirectorPriority,
          dueDate: newDueDate,
          conflictEscalated: false,
          priorityHistory: [
            {
              id: `PH-${Date.now()}`,
              date: today,
              actorName: currentEmployee.name,
              actorRole: 'Founder / Chairperson',
              action: 'Founder Priority Override',
              previousPriority: t.priority,
              newPriority,
              previousDirectorPriority: t.directorPriority,
              newDirectorPriority,
              note: decisionNote,
            },
            ...t.priorityHistory,
          ],
        };
      })
    );
    if (targetTask?.assignedToId) {
      pushTaskNotification({
        userId: targetTask.assignedToId,
        taskId,
        type: 'PRIORITY_OR_DATE_CHANGED',
        title: `Priority/Schedule updated for ${taskId}`,
        message: `${currentEmployee.name} updated ${targetTask.title} to ${newPriority} (${newDirectorPriority}), Due ${newDueDate}`,
        category: 'Approval',
        priority: newPriority,
        dueDate: newDueDate,
      });
    }
  };

  const updateTaskStatus = (
    taskId: string,
    status: TaskLifecycleStatus,
    progressPct?: number,
    note?: string
  ) => {
    const targetTask = tasks.find((t) => t.id === taskId);
    const founder = employees.find((e) => e.role === 'CHAIRPERSON');
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        const nextComments =
          note && note.trim()
            ? [
                ...t.comments,
                {
                  id: `CMT-${Date.now()}`,
                  author: currentEmployee.name,
                  role: currentEmployee.designation,
                  text: note.trim(),
                  timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
                },
              ]
            : t.comments;
        return {
          ...t,
          status,
          progressPct: progressPct !== undefined ? progressPct : status === 'Approved' ? 100 : t.progressPct,
          completionDate: status === 'Approved' ? new Date().toISOString().split('T')[0] : t.completionDate,
          comments: nextComments,
        };
      })
    );
    if (targetTask) {
      if (status === 'Approved' || status === 'Returned') {
        pushTaskNotification({
          userId: targetTask.assignedToId,
          taskId,
          type: status === 'Approved' ? 'TASK_APPROVED' : 'TASK_RETURNED',
          title: `Task ${status === 'Approved' ? 'approved' : 'sent back'}: ${targetTask.id}`,
          message: note
            ? `${currentEmployee.name} sent back "${targetTask.title}": ${note}`
            : `${currentEmployee.name} marked "${targetTask.title}" as ${status}.`,
          category: 'Approval',
          priority: targetTask.priority,
          dueDate: targetTask.dueDate,
        });
      } else if (status === 'Submitted') {
        const recipients = new Set<string>();
        if (targetTask.assigningDirectorId) recipients.add(targetTask.assigningDirectorId);
        if (targetTask.assignedById) recipients.add(targetTask.assignedById);
        if (founder?.id) recipients.add(founder.id);
        recipients.forEach((uid) => {
          if (uid === currentEmployee.id) return;
          pushTaskNotification({
            userId: uid,
            taskId,
            type: 'TASK_SUBMITTED',
            title: `${targetTask.assignedToName} submitted ${targetTask.id}`,
            message: `"${targetTask.title}" is ready for review.`,
            category: 'Approval',
            priority: targetTask.priority,
            dueDate: targetTask.dueDate,
          });
        });
      } else if (status === 'In Progress' && targetTask.assignedById) {
        pushTaskNotification({
          userId: targetTask.assignedById,
          taskId,
          type: 'TASK_STARTED',
          title: `Work started on ${targetTask.id}`,
          message: `${targetTask.assignedToName} started working on "${targetTask.title}".`,
          category: 'Task Assignment',
          priority: targetTask.priority,
          dueDate: targetTask.dueDate,
        });
      }
    }
  };

  const editTaskDetails = (
    taskId: string,
    updates: {
      title?: string;
      assignedToId?: string;
      dueDate?: string;
      dueTime?: string;
      priority?: TaskPriority;
      status?: TaskLifecycleStatus;
    }
  ) => {
    const targetTask = tasks.find((t) => t.id === taskId);
    if (!targetTask) return;
    const nextAssignee = updates.assignedToId
      ? employees.find((e) => e.id === updates.assignedToId)
      : undefined;

    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        return {
          ...t,
          title: updates.title ?? t.title,
          assignedToId: nextAssignee ? nextAssignee.id : t.assignedToId,
          assignedToName: nextAssignee ? nextAssignee.name : t.assignedToName,
          department: nextAssignee ? nextAssignee.department : t.department,
          dueDate: updates.dueDate ?? t.dueDate,
          dueTime: updates.dueTime ?? t.dueTime,
          priority: updates.priority ?? t.priority,
          status: updates.status ?? t.status,
          employeeResponse:
            nextAssignee && nextAssignee.id !== t.assignedToId
              ? { status: 'Pending' }
              : t.employeeResponse,
        };
      })
    );

    const notifyId = nextAssignee?.id || targetTask.assignedToId;
    if (notifyId) {
      pushTaskNotification({
        userId: notifyId,
        taskId,
        type: nextAssignee && nextAssignee.id !== targetTask.assignedToId ? 'TASK_REASSIGNED' : 'PRIORITY_OR_DATE_CHANGED',
        title:
          nextAssignee && nextAssignee.id !== targetTask.assignedToId
            ? `Task given to you by ${currentEmployee.name}`
            : `Task updated: ${taskId}`,
        message: `${updates.title ?? targetTask.title} (Due ${updates.dueDate ?? targetTask.dueDate}, ${updates.priority ?? targetTask.priority})`,
        category: 'Task Assignment',
        priority: updates.priority ?? targetTask.priority,
        dueDate: updates.dueDate ?? targetTask.dueDate,
      });
    }
  };

  const transferTask = (taskId: string, newAssigneeId: string, reason: string) => {
    const newAssignee = employees.find((e) => e.id === newAssigneeId);
    const targetTask = tasks.find((t) => t.id === taskId);
    if (!newAssignee) return;
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        return {
          ...t,
          assignedToId: newAssignee.id,
          assignedToName: newAssignee.name,
          department: newAssignee.department,
          employeeResponse: { status: 'Pending' },
          transferHistory: [
            {
              id: `TR-${Date.now()}`,
              originalAssignee: t.assignedToName,
              newAssignee: newAssignee.name,
              originalAssigner: t.assignedByName,
              transferInitiator: currentEmployee.name,
              reason,
              transferDate: new Date().toISOString().split('T')[0],
              newReportingManager: newAssignee.reportingManagerName,
              acceptanceStatus: 'Accepted',
            },
            ...t.transferHistory,
          ],
        };
      })
    );
    if (targetTask) {
      pushTaskNotification({
        userId: newAssignee.id,
        taskId,
        type: 'TASK_REASSIGNED',
        title: `Task reassigned to you by ${currentEmployee.name}`,
        message: `${targetTask.title} reassigned to ${newAssignee.name} (Due ${targetTask.dueDate}). Reason: ${reason}`,
        category: 'Task Transfer',
        priority: targetTask.priority,
        dueDate: targetTask.dueDate,
      });
    }
  };

  const respondToTask = (
    taskId: string,
    responseStatus: 'Accepted' | 'Reschedule Requested' | 'Declined',
    reason?: string
  ) => {
    const targetTask = tasks.find((t) => t.id === taskId);
    const now = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        return {
          ...t,
          status: responseStatus === 'Accepted' && t.status === 'Assigned' ? 'In Progress' : t.status,
          employeeResponse: {
            status: responseStatus,
            reason,
            respondedAt: now,
          },
        };
      })
    );
    if (targetTask) {
      const founder = employees.find((e) => e.role === 'CHAIRPERSON');
      const recipients = new Set<string>();
      if (targetTask.assigningDirectorId) recipients.add(targetTask.assigningDirectorId);
      if (targetTask.assignedById) recipients.add(targetTask.assignedById);
      if (founder?.id) recipients.add(founder.id);
      recipients.forEach((uid) => {
        if (uid === currentEmployee.id) return;
        pushTaskNotification({
          userId: uid,
          taskId,
          type: 'EMPLOYEE_RESPONSE',
          title: `${currentEmployee.name} ${responseStatus} ${targetTask.id}`,
          message: reason
            ? `${currentEmployee.name} (${responseStatus}) on "${targetTask.title}": ${reason}`
            : `${currentEmployee.name} accepted "${targetTask.title}" and started work.`,
          category: 'Task Assignment',
          priority: targetTask.priority,
          dueDate: targetTask.dueDate,
        });
      });
    }
  };

  const addTaskComment = (taskId: string, text: string) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              comments: [
                ...t.comments,
                {
                  id: `CMT-${Date.now()}`,
                  author: currentEmployee.name,
                  role: currentEmployee.designation,
                  text,
                  timestamp: 'Just now',
                },
              ],
            }
          : t
      )
    );
  };

  const submitDailyReport = (report: Omit<DailyWorkReport, 'id' | 'status'>) => {
    setDailyReports((prev) => [{ ...report, id: `DWR-${Date.now()}`, status: 'Submitted' }, ...prev]);
  };

  const reviewDailyReport = (reportId: string, status: 'Reviewed' | 'Changes Requested') => {
    setDailyReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, status } : r)));
  };

  const addCampaign = (campaign: Omit<CampaignWorkspace, 'id'>) => {
    setCampaigns((prev) => [{ ...campaign, id: `CMP-${prev.length + 201}` }, ...prev]);
  };

  const updatePodcastStage = (id: string, stage: PodcastEpisode['stage']) => {
    setPodcasts((prev) => prev.map((p) => (p.id === id ? { ...p, stage } : p)));
  };

  const updateReelStage = (id: string, stage: ReelItem['stage']) => {
    setReels((prev) => prev.map((r) => (r.id === id ? { ...r, stage } : r)));
  };

  const updateCRMStage = (id: string, stage: CRMPipelineStage) => {
    setCrmLeads((prev) => prev.map((l) => (l.id === id ? { ...l, stage } : l)));
  };

  const addCRMLead = (lead: Omit<CRMLead, 'id' | 'interactionHistory'>) => {
    setCrmLeads((prev) => [{ ...lead, id: `CRM-${Date.now()}`, interactionHistory: [] }, ...prev]);
  };

  const updateOpenMarketStage = (id: string, stage: CRMPipelineStage) => {
    setOpenMarketLeads((prev) => prev.map((l) => (l.id === id ? { ...l, stage } : l)));
  };

  const updateCollegeWorkshop = (id: string, workshopStatus: CollegePartner['workshopStatus']) => {
    setColleges((prev) => prev.map((c) => (c.id === id ? { ...c, workshopStatus } : c)));
  };

  const addTeleCallerRecord = (rec: Omit<TeleCallerRecord, 'id'>) => {
    setTelecallerRecords((prev) => [{ ...rec, id: `TC-${Date.now()}` }, ...prev]);
  };

  const updateTeleCallerOutcome = (id: string, callOutcome: CallOutcome, notes?: string) => {
    setTelecallerRecords((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              callOutcome,
              conversionStatus: callOutcome === 'Converted' ? 'Converted' : callOutcome === 'Not Interested' ? 'Dropped' : 'Open',
              notes: notes ?? r.notes,
            }
          : r
      )
    );
  };

  const updateBugStatus = (id: string, status: TechnicalBug['status']) => {
    setTechnicalBugs((prev) => prev.map((b) => (b.id === id ? { ...b, status } : b)));
  };

  const addStudent = (student: Omit<StudentRecord, 'id'>) => {
    setStudents((prev) => [{ ...student, id: `STU-${String(prev.length + 1).padStart(3, '0')}` }, ...prev]);
  };

  const bulkImportStudents = (rows: Omit<StudentRecord, 'id'>[]) => {
    setStudents((prev) => [
      ...rows.map((r, idx) => ({ ...r, id: `STU-${String(prev.length + idx + 1).padStart(3, '0')}` })),
      ...prev,
    ]);
  };

  const updateStudentAttendance = (studentId: string, present: boolean) => {
    setStudents((prev) =>
      prev.map((s) => {
        if (s.id !== studentId) return s;
        const next = Math.min(100, Math.max(0, Number((s.attendancePct + (present ? 1.5 : -2.0)).toFixed(1))));
        return { ...s, attendancePct: next, status: next < 75 ? 'At Risk' : 'Active' };
      })
    );
  };

  const addBatch = (batch: Omit<BatchItem, 'id'>) => {
    setBatches((prev) => [{ ...batch, id: `BATCH-${Date.now()}` }, ...prev]);
  };

  const assignAsset = (assetId: string, employeeId: string) => {
    const emp = employees.find((e) => e.id === employeeId);
    if (!emp) return;
    const today = new Date().toISOString().split('T')[0];
    setAssets((prev) =>
      prev.map((a) =>
        a.id === assetId
          ? {
              ...a,
              assignedToId: emp.id,
              assignedToName: emp.name,
              issueDate: today,
              status: 'Assigned',
              custodyHistory: [{ employeeName: emp.name, issued: today }, ...a.custodyHistory],
            }
          : a
      )
    );
  };

  const returnAsset = (assetId: string, status: AssetLifecycleStatus) => {
    const today = new Date().toISOString().split('T')[0];
    setAssets((prev) =>
      prev.map((asset) => {
        if (asset.id !== assetId) return asset;
        const isCompletedReturn = status === 'Returned' || status === 'Available';
        const activeHistoryIndex = isCompletedReturn
          ? asset.custodyHistory.findIndex(
              (entry) => !entry.returned && entry.employeeName === asset.assignedToName
            )
          : -1;
        const custodyHistory =
          activeHistoryIndex >= 0
            ? asset.custodyHistory.map((entry, index) =>
                index === activeHistoryIndex ? { ...entry, returned: today } : entry
              )
            : asset.custodyHistory;

        return {
          ...asset,
          status,
          actualReturnDate: isCompletedReturn ? today : asset.actualReturnDate,
          assignedToId: status === 'Available' ? null : asset.assignedToId,
          assignedToName: status === 'Available' ? null : asset.assignedToName,
          custodyHistory,
        };
      })
    );
  };

  const submitExpenseClaim = (claim: Omit<ExpenseClaim, 'id' | 'status'>) => {
    setExpenseClaims((prev) => [{ ...claim, id: `EXP-CLM-${prev.length + 1}`, status: 'Submitted' }, ...prev]);
  };

  const updateExpenseClaimStatus = (claimId: string, status: ExpenseClaim['status']) => {
    setExpenseClaims((prev) => prev.map((c) => (c.id === claimId ? { ...c, status } : c)));
  };

  const markBillPaid = (billId: string) => {
    const today = new Date().toISOString().split('T')[0];
    setRecurringBills((prev) =>
      prev.map((b) =>
        b.id === billId ? { ...b, paymentStatus: 'Paid', paymentDate: today, reminderBadge: undefined } : b
      )
    );
  };

  const addDocument = (doc: Omit<DocumentRecord, 'id'>) => {
    setDocuments((prev) => [{ ...doc, id: `DOC-${prev.length + 1}` }, ...prev]);
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
  };

  const markAllNotificationsRead = (userId?: string) => {
    setNotifications((prev) =>
      prev.map((notification) =>
        userId
          ? notification.userId === userId
            ? { ...notification, isRead: true }
            : notification
          : { ...notification, isRead: true }
      )
    );
  };

  return (
    <AppContext.Provider
      value={{
        currentRole,
        currentEmployee,
        switchRole,
        switchEmployee,
        demoPreview,
        exitDemoPreview,
        darkMode,
        toggleDarkMode,
        darkPalette,
        setDarkPalette,
        isChairperson: currentRole === 'CHAIRPERSON',
        isDirector: currentRole === 'DIRECTOR',
        isOperationHead: currentRole === 'OPERATION_HEAD',
        isTeamLead: currentRole === 'TEAM_LEAD',
        isFaculty: currentRole === 'FACULTY',
        isStaff: currentRole === 'STAFF',
        isIntern: currentRole === 'INTERN',
        getDirectorAllowedDepartments,
        getVisibleTasksForCurrentUser,
        getVisibleEmployees,
        getEmployeeWorkload,
        getPriorityConflicts,
        directorPriorityOrder,
        setDirectorPriorityOrder,
        activeToast,
        dismissToast,
        employees,
        roleSeats,
        permissionMatrix,
        tasks,
        followUps,
        dailyReports,
        campaigns,
        socialMetrics,
        podcasts,
        reels,
        crmLeads,
        colleges,
        experts,
        openMarketLeads,
        telecallerRecords,
        counselingSessions,
        technicalBugs,
        courses,
        batches,
        students,
        events,
        assets,
        expenseClaims,
        recurringBills,
        gstRecords,
        documents,
        notifications,
        addEmployee,
        updateEmployee,
        transferEmployeeDepartment,
        updateOffboardingChecklist,
        togglePermission,
        addTask,
        updateTaskStatus,
        editTaskDetails,
        transferTask,
        respondToTask,
        addTaskComment,
        escalatePriorityConflict,
        founderOverridePriority,
        submitDailyReport,
        reviewDailyReport,
        addCampaign,
        updatePodcastStage,
        updateReelStage,
        updateCRMStage,
        addCRMLead,
        updateOpenMarketStage,
        updateCollegeWorkshop,
        addTeleCallerRecord,
        updateTeleCallerOutcome,
        updateBugStatus,
        addStudent,
        bulkImportStudents,
        updateStudentAttendance,
        addBatch,
        assignAsset,
        returnAsset,
        submitExpenseClaim,
        updateExpenseClaimStatus,
        markBillPaid,
        addDocument,
        markNotificationRead,
        markAllNotificationsRead,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
