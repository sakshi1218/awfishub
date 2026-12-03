'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  LockKeyhole,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { DepartmentType, Employee, EmploymentType, RoleType } from '@/types';
import {
  ACTIONS,
  ACTION_DESCRIPTIONS,
  COMPANY_VERTICALS,
  MODULES,
  MODULE_FEATURES,
  MODULE_GROUPS,
  MODULE_ROUTES,
  MODULE_VERTICALS,
  ROLE_TEMPLATES,
  AccessHistoryEntry,
  EmployeePermission,
  PermissionAction,
  PermissionModule,
  canViewModule,
  createDefaultPermission,
  usePermissionStore,
} from '@/lib/permissions';

type AdminSection = 'overview' | 'directory' | 'configure' | 'templates' | 'history';

const MODULE_SUMMARIES: Record<PermissionModule, string> = {
  Education: 'Courses, batches, students and faculty',
  Innovation: 'R&D initiatives, patents and incubation',
  'AI IT Solutions': 'AI systems, client solutions and software',
  Media: 'Content, social channels, ads and podcasts',
  Sales: 'College visits, FDPs, tie-ups and leads',
  'Technical Team': 'Projects, docs, sprints and bug tracking',
  Accounts: 'Funds, budgets, bills and TDS records',
  HR: 'Hiring, onboarding, attendance and leave',
  'Overall Employees': 'Company-wide employee activity summary',
  'Employee Directory': 'Employee profiles and contact records',
  'Organization Structure': 'Reporting lines and org hierarchy',
  'Department Management': 'Departments and team leads',
  'Director and Team Management': 'Directors and role seat assignments',
  'Employee Roles': 'Role definitions and permissions',
  'My Tasks': 'Personal assigned tasks and updates',
  Projects: 'Active projects and milestone tracking',
  Reports: 'Daily work logs and department reports',
};

function ToggleSwitch({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40 ${
        checked
          ? 'border-primary bg-primary'
          : 'border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

export default function AdminDashboard() {
  const router = useRouter();
  const pathname = usePathname();
  const { currentEmployee, employees, switchEmployee, addEmployee, updateEmployee } = useApp();
  const { store, setStore, ready, error } = usePermissionStore();

  const [section, setSection] = useState<AdminSection>(
    pathname === '/admin' ? 'directory' : 'overview'
  );
  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('All departments');
  const [statusFilter, setStatusFilter] = useState('All status');
  const [historySearch, setHistorySearch] = useState('');

  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState<EmployeePermission | null>(null);
  const [copyFromId, setCopyFromId] = useState('');
  const [selectedModule, setSelectedModule] = useState<PermissionModule>('Sales');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'info' | 'warning';
    text: string;
  } | null>(null);
  const [revokeDialogOpen, setRevokeDialogOpen] = useState(false);

  // Add / View-Edit Employee Profile modal state
  const [createProfileOpen, setCreateProfileOpen] = useState(false);
  const [profileModalEmployee, setProfileModalEmployee] = useState<Employee | null>(null);
  const [newProfile, setNewProfile] = useState<{
    name: string;
    email: string;
    phone: string;
    designation: string;
    role: RoleType;
    department: DepartmentType;
    team: string;
    employmentType: EmploymentType;
    directorId: string;
    roleTemplate: string;
    verticals: string[];
    bio: string;
    skills: string;
  }>({
    name: '',
    email: '',
    phone: '',
    designation: '',
    role: 'STAFF',
    department: 'Sales Department',
    team: 'Institutional & Open Market Sales',
    employmentType: 'Full-time',
    directorId: 'AWF-EMP-003',
    roleTemplate: 'Sales Executive',
    verticals: ['Innovation'],
    bio: '',
    skills: '',
  });
  const [editProfileForm, setEditProfileForm] = useState<{
    name: string;
    email: string;
    phone: string;
    designation: string;
    department: DepartmentType;
    employmentStatus: Employee['employmentStatus'];
    reportingDirectorId: string;
    bio: string;
  } | null>(null);

  useEffect(() => {
    if (pathname === '/admin' && section === 'overview') {
      setSection('directory');
    }
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const manageableEmployees = employees.filter(
    (employee) => employee.id !== 'ADMIN-001' && employee.role !== 'CHAIRPERSON'
  );

  useEffect(() => {
    if (!selectedId && manageableEmployees.length) {
      setSelectedId(manageableEmployees[0].id);
    }
  }, [manageableEmployees, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const saved = store.permissions[selectedId] ?? createDefaultPermission(selectedId);
    setDraft(structuredClone(saved));
  }, [selectedId, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  if (currentEmployee.id !== 'ADMIN-001') {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center">
        <LockKeyhole className="mx-auto h-8 w-8 text-primary" />
        <h1 className="mt-4 text-xl font-bold text-foreground">Administrator access required</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Employees cannot access the Admin Permission Management screen.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
        >
          Return to dashboard
        </Link>
      </div>
    );
  }

  const hasGrantedAccess = (permission?: EmployeePermission) =>
    permission?.status === 'Active' && MODULES.some((module) => canViewModule(permission, module));

  const getAccessStatus = (permission?: EmployeePermission): 'Active' | 'Pending' | 'Revoked' => {
    if (!permission) return 'Pending';
    if (permission.status === 'Revoked') return 'Revoked';
    if (hasGrantedAccess(permission)) return 'Active';
    return 'Pending';
  };

  const visibleEmployees = manageableEmployees.filter((employee) => {
    const permission = store.permissions[employee.id];
    const accessStatus = getAccessStatus(permission);
    const matchesSearch =
      `${employee.id} ${employee.name} ${employee.designation} ${employee.department}`
        .toLowerCase()
        .includes(search.toLowerCase());
    const matchesDepartment =
      departmentFilter === 'All departments' || employee.department === departmentFilter;
    const matchesStatus = statusFilter === 'All status' || accessStatus === statusFilter;
    return matchesSearch && matchesDepartment && matchesStatus;
  });

  const departments = [
    'All departments',
    ...Array.from(new Set(manageableEmployees.map((employee) => employee.department))),
  ];

  const selectedEmployee = manageableEmployees.find((employee) => employee.id === selectedId);
  const savedDraft = selectedId ? store.permissions[selectedId] : undefined;
  const isDirty = Boolean(
    draft && savedDraft && JSON.stringify(draft) !== JSON.stringify(savedDraft)
  );

  const employeeCount = manageableEmployees.length;
  const activeCount = manageableEmployees.filter(
    (employee) => employee.employmentStatus === 'Active'
  ).length;
  const accessCount = manageableEmployees.filter((employee) =>
    hasGrantedAccess(store.permissions[employee.id])
  ).length;
  const pendingCount = manageableEmployees.filter(
    (employee) => getAccessStatus(store.permissions[employee.id]) === 'Pending'
  ).length;

  const metrics = [
    {
      label: 'Total Employees',
      value: employeeCount,
      hint: 'View all staff',
      onClick: () => {
        setStatusFilter('All status');
        setSection('directory');
      },
    },
    {
      label: 'Active Employees',
      value: activeCount,
      hint: 'Currently employed',
      onClick: () => {
        setStatusFilter('All status');
        setSection('directory');
      },
    },
    {
      label: 'Employees with Access',
      value: accessCount,
      hint: 'Configured & active',
      onClick: () => {
        setStatusFilter('Active');
        setSection('directory');
      },
    },
    {
      label: 'Pending Access Requests',
      value: pendingCount,
      hint: 'Awaiting setup',
      onClick: () => {
        setStatusFilter('Pending');
        setSection('directory');
      },
    },
  ];

  const openEmployeeEditor = (employeeId: string, focusModule?: PermissionModule) => {
    setSelectedId(employeeId);
    const saved = store.permissions[employeeId] ?? createDefaultPermission(employeeId);
    setDraft(structuredClone(saved));
    if (focusModule) setSelectedModule(focusModule);
    setFeedback(null);
    setSection('configure');
  };

  const updateModuleAccess = (module: PermissionModule, enabled: boolean) => {
    if (!draft) return;
    const nextModuleAccess = { ...draft.moduleAccess, [module]: enabled };
    const anyModuleEnabled = Object.values(nextModuleAccess).some(Boolean);
    const requiredVertical = MODULE_VERTICALS[module];
    const nextVerticals =
      enabled && requiredVertical && !draft.verticals.includes(requiredVertical)
        ? [...draft.verticals, requiredVertical]
        : draft.verticals;

    const nextFeatures = { ...draft.features };
    if (enabled && nextFeatures[module].every((f) => !f.enabled)) {
      nextFeatures[module] = nextFeatures[module].map((f) => ({
        ...f,
        enabled: true,
        actions: { ...f.actions, view: true },
      }));
    }

    setDraft({
      ...draft,
      moduleAccess: nextModuleAccess,
      verticals: nextVerticals,
      features: nextFeatures,
      status: anyModuleEnabled ? 'Active' : draft.status === 'Revoked' ? 'Revoked' : 'Pending',
    });
  };

  const updateFeatureAccess = (module: PermissionModule, featureId: string, enabled: boolean) => {
    if (!draft) return;
    setDraft({
      ...draft,
      features: {
        ...draft.features,
        [module]: draft.features[module].map((feature) => {
          if (feature.id !== featureId) return feature;
          const hasAnyAction = Object.values(feature.actions).some(Boolean);
          return {
            ...feature,
            enabled,
            actions:
              enabled && !hasAnyAction
                ? { ...feature.actions, view: true }
                : feature.actions,
          };
        }),
      },
    });
  };

  const updateAction = (
    module: PermissionModule,
    featureId: string,
    action: PermissionAction,
    enabled: boolean
  ) => {
    if (!draft) return;
    setDraft({
      ...draft,
      features: {
        ...draft.features,
        [module]: draft.features[module].map((feature) =>
          feature.id === featureId
            ? { ...feature, actions: { ...feature.actions, [action]: enabled } }
            : feature
        ),
      },
    });
  };

  const setFeatureQuickMode = (
    module: PermissionModule,
    featureId: string,
    mode: 'view-only' | 'full'
  ) => {
    if (!draft) return;
    setDraft({
      ...draft,
      features: {
        ...draft.features,
        [module]: draft.features[module].map((feature) => {
          if (feature.id !== featureId) return feature;
          const nextActions = Object.fromEntries(
            ACTIONS.map((a) => [a, mode === 'full' ? true : a === 'view'])
          ) as Record<PermissionAction, boolean>;
          return { ...feature, enabled: true, actions: nextActions };
        }),
      },
    });
  };

  const applyTemplate = (templateName: string) => {
    if (!draft) return;
    const template = ROLE_TEMPLATES[templateName];
    if (!template) return;
    const moduleAccess = Object.fromEntries(
      MODULES.map((module) => [module, template.modules.includes(module)])
    ) as Record<PermissionModule, boolean>;
    const features = { ...draft.features };
    MODULES.forEach((module) => {
      features[module] = MODULE_FEATURES[module].map((name, index) => {
        const actions = Object.fromEntries(
          ACTIONS.map((action) => [
            action,
            template.modules.includes(module) && template.actions.includes(action),
          ])
        ) as Record<PermissionAction, boolean>;
        return {
          id: `${module}-${index}-${name}`.toLowerCase().replace(/\W+/g, '-'),
          name,
          enabled: template.modules.includes(module),
          actions,
        };
      });
    });
    setDraft({
      ...draft,
      roleTemplate: templateName,
      moduleAccess,
      verticals: [...template.verticals],
      features,
      status: template.modules.length ? 'Active' : 'Pending',
    });
    setFeedback({
      type: 'info',
      text: `Applied "${templateName}" template. Click Save Permissions to confirm.`,
    });
  };

  const copyPermissions = () => {
    if (!draft || !copyFromId) return;
    const source = store.permissions[copyFromId] ?? createDefaultPermission(copyFromId);
    const sourceName = manageableEmployees.find((employee) => employee.id === copyFromId)?.name;
    setDraft(
      structuredClone({
        ...source,
        employeeId: draft.employeeId,
        roleTemplate: 'Custom Role',
        updatedAt: draft.updatedAt,
      })
    );
    setFeedback({
      type: 'info',
      text: `Copied permissions from ${sourceName}. Click Save Permissions to apply.`,
    });
  };

  const setAll = (enabled: boolean, revoked = false) => {
    if (!draft) return;
    const moduleAccess = Object.fromEntries(
      MODULES.map((module) => [module, enabled])
    ) as Record<PermissionModule, boolean>;
    const features = { ...draft.features };
    MODULES.forEach((module) => {
      features[module] = draft.features[module].map((feature) => ({
        ...feature,
        enabled,
        actions: Object.fromEntries(
          ACTIONS.map((action) => [action, enabled])
        ) as Record<PermissionAction, boolean>,
      }));
    });
    setDraft({
      ...draft,
      moduleAccess,
      features,
      verticals: enabled ? [...COMPANY_VERTICALS] : [],
      status: enabled ? 'Active' : revoked ? 'Revoked' : 'Pending',
    });
  };

  const confirmRevokeAccess = () => {
    if (!draft || !selectedEmployee) return;
    setAll(false, true);
    setRevokeDialogOpen(false);
    setFeedback({
      type: 'warning',
      text: `Access marked for revocation for ${selectedEmployee.name}. Click Save Permissions to confirm.`,
    });
  };

  const saveDraft = () => {
    if (!draft || !selectedEmployee) return;
    const previous = store.permissions[selectedId] ?? createDefaultPermission(selectedId);
    const entries: AccessHistoryEntry[] = [];
    const now = new Date();
    const formattedDate = now.toLocaleString('en-IN');

    MODULES.forEach((module) => {
      if (previous.moduleAccess[module] !== draft.moduleAccess[module]) {
        entries.push({
          id: `${now.getTime()}-${module}-${entries.length}`,
          employeeId: selectedId,
          employeeName: selectedEmployee.name,
          actor: currentEmployee.name,
          module,
          previous: previous.moduleAccess[module] ? 'Enabled' : 'Disabled',
          next: draft.moduleAccess[module] ? 'Enabled' : 'Disabled',
          date: formattedDate,
        });
      }
      const beforeFeatures = previous.features[module] ?? [];
      const afterFeatures = draft.features[module] ?? [];
      const featureNames = new Set([
        ...beforeFeatures.map((feature) => feature.name),
        ...afterFeatures.map((feature) => feature.name),
      ]);
      featureNames.forEach((featureName) => {
        const before = beforeFeatures.find((feature) => feature.name === featureName);
        const after = afterFeatures.find((feature) => feature.name === featureName);
        if (Boolean(before?.enabled) !== Boolean(after?.enabled)) {
          entries.push({
            id: `${now.getTime()}-${module}-${featureName}-feature-${entries.length}`,
            employeeId: selectedId,
            employeeName: selectedEmployee.name,
            actor: currentEmployee.name,
            module: `${module} · ${featureName} / Feature access`,
            previous: before?.enabled ? 'Enabled' : 'Disabled',
            next: after?.enabled ? 'Enabled' : 'Disabled',
            date: formattedDate,
          });
        }
        ACTIONS.forEach((action) => {
          const previousValue = Boolean(before?.actions[action]);
          const nextValue = Boolean(after?.actions[action]);
          if (previousValue === nextValue) return;
          entries.push({
            id: `${now.getTime()}-${module}-${featureName}-${action}-${entries.length}`,
            employeeId: selectedId,
            employeeName: selectedEmployee.name,
            actor: currentEmployee.name,
            module: `${module} · ${featureName} / ${action}`,
            previous: previousValue ? 'Allowed' : 'Not allowed',
            next: nextValue ? 'Allowed' : 'Not allowed',
            date: formattedDate,
          });
        });
      });
    });

    const previousVerticals = [...previous.verticals].sort().join(', ');
    const nextVerticals = [...draft.verticals].sort().join(', ');
    if (previousVerticals !== nextVerticals) {
      entries.push({
        id: `${now.getTime()}-verticals-${entries.length}`,
        employeeId: selectedId,
        employeeName: selectedEmployee.name,
        actor: currentEmployee.name,
        module: 'Company vertical assignments',
        previous: previousVerticals || 'None',
        next: nextVerticals || 'None',
        date: formattedDate,
      });
    }

    if (previous.roleTemplate !== draft.roleTemplate) {
      entries.push({
        id: `${now.getTime()}-role-template-${entries.length}`,
        employeeId: selectedId,
        employeeName: selectedEmployee.name,
        actor: currentEmployee.name,
        module: 'Role template',
        previous: previous.roleTemplate,
        next: draft.roleTemplate,
        date: formattedDate,
      });
    }

    if (previous.status !== draft.status) {
      entries.push({
        id: `${now.getTime()}-access-${entries.length}`,
        employeeId: selectedId,
        employeeName: selectedEmployee.name,
        actor: currentEmployee.name,
        module: 'Employee Access',
        previous: previous.status,
        next: draft.status,
        date: formattedDate,
      });
    }

    const nextDraft = { ...draft, updatedAt: now.toISOString() };
    setStore((previousStore) => ({
      permissions: { ...previousStore.permissions, [selectedId]: nextDraft },
      history: [...entries, ...previousStore.history],
    }));
    setDraft(nextDraft);
    setFeedback({
      type: 'success',
      text: entries.length
        ? `Saved permissions for ${selectedEmployee.name} (${entries.length} change${entries.length === 1 ? '' : 's'} logged).`
        : `Permissions saved for ${selectedEmployee.name}.`,
    });
  };

  const resetDraft = () => {
    if (!selectedId) return;
    setDraft(structuredClone(store.permissions[selectedId] ?? createDefaultPermission(selectedId)));
    setFeedback({ type: 'info', text: 'Unsaved changes reset.' });
  };

  const simulateEmployeeLogin = () => {
    if (!selectedEmployee) return;
    if (isDirty) saveDraft();
    switchEmployee(selectedEmployee.id);
    router.push('/');
  };

  const directorsList = employees.filter(
    (emp) => emp.role === 'DIRECTOR' || emp.role === 'CHAIRPERSON'
  );

  const openCreateProfileModal = () => {
    setNewProfile({
      name: '',
      email: '',
      phone: '',
      designation: '',
      role: 'STAFF',
      department: 'Sales Department',
      team: 'Core Operations',
      employmentType: 'Full-time',
      directorId: directorsList[1]?.id ?? directorsList[0]?.id ?? 'AWF-EMP-001',
      roleTemplate: 'Employee',
      verticals: ['Education'],
      bio: '',
      skills: '',
    });
    setCreateProfileOpen(true);
  };

  const handleCreateProfileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfile.name.trim() || !newProfile.email.trim()) return;

    const initials = newProfile.name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();

    const director = employees.find((emp) => emp.id === newProfile.directorId);

    const created = addEmployee({
      name: newProfile.name.trim(),
      email: newProfile.email.trim(),
      phone: newProfile.phone.trim() || '+91 98220 00000',
      designation: newProfile.designation.trim() || 'Executive',
      role: newProfile.role,
      department: newProfile.department,
      team: newProfile.team.trim() || newProfile.department,
      employmentType: newProfile.employmentType,
      joiningDate: new Date().toISOString().split('T')[0],
      reportingManagerId: director?.id ?? null,
      reportingManagerName: director?.name ?? 'Pooja Ahire',
      reportingDirectorId: director?.id ?? null,
      roleSeatId: `SEAT-${newProfile.department.slice(0, 4).toUpperCase()}-NEW`,
      employmentStatus: 'Active',
      avatarInitials: initials || 'EM',
      avatarColor: 'bg-violet-600',
      bio:
        newProfile.bio.trim() ||
        `${newProfile.designation.trim() || 'Team member'} in ${newProfile.department}.`,
      responsibilities: [`Deliver assigned ${newProfile.department} tasks`],
      skills: newProfile.skills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    });

    const initialPerm = createDefaultPermission(created.id, newProfile.roleTemplate);
    initialPerm.verticals = [...newProfile.verticals];
    initialPerm.updatedAt = new Date().toISOString();

    const nowStr = new Date().toLocaleString('en-IN');
    const historyEntry: AccessHistoryEntry = {
      id: `${Date.now()}-create-profile`,
      employeeId: created.id,
      employeeName: created.name,
      actor: currentEmployee.name,
      module: `Profile Created · ${newProfile.roleTemplate}`,
      previous: 'Not registered',
      next: initialPerm.status === 'Active' ? `Active (${newProfile.verticals.join(', ') || 'No verticals'})` : 'Pending',
      date: nowStr,
    };

    setStore((prev) => ({
      permissions: { ...prev.permissions, [created.id]: initialPerm },
      history: [historyEntry, ...prev.history],
    }));

    setCreateProfileOpen(false);
    setSelectedId(created.id);
    setDraft(structuredClone(initialPerm));
    setSection('configure');
    setFeedback({
      type: 'success',
      text: `Created profile for ${created.name} (${created.id}) with "${newProfile.roleTemplate}" template. Configure any fine-grained features below.`,
    });
  };

  const openProfileViewer = (employee: Employee) => {
    setProfileModalEmployee(employee);
    setEditProfileForm({
      name: employee.name,
      email: employee.email,
      phone: employee.phone,
      designation: employee.designation,
      department: employee.department,
      employmentStatus: employee.employmentStatus,
      reportingDirectorId: employee.reportingDirectorId ?? employee.reportingManagerId ?? '',
      bio: employee.bio,
    });
  };

  const handleSaveEmployeeProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileModalEmployee || !editProfileForm) return;
    const director = employees.find((emp) => emp.id === editProfileForm.reportingDirectorId);
    updateEmployee(profileModalEmployee.id, {
      name: editProfileForm.name.trim(),
      email: editProfileForm.email.trim(),
      phone: editProfileForm.phone.trim(),
      designation: editProfileForm.designation.trim(),
      department: editProfileForm.department,
      employmentStatus: editProfileForm.employmentStatus,
      reportingDirectorId: director?.id ?? null,
      reportingManagerId: director?.id ?? null,
      reportingManagerName: director?.name ?? profileModalEmployee.reportingManagerName,
      bio: editProfileForm.bio.trim(),
    });
    setProfileModalEmployee(null);
    setFeedback({
      type: 'success',
      text: `Updated employee profile for ${editProfileForm.name.trim()}.`,
    });
  };

  const filteredHistory = store.history.filter((entry) =>
    `${entry.employeeName} ${entry.employeeId} ${entry.actor} ${entry.module}`
      .toLowerCase()
      .includes(historySearch.toLowerCase())
  );

  const selectedModuleVertical = MODULE_VERTICALS[selectedModule];
  const selectedModuleVerticalBlocked = Boolean(
    draft &&
      draft.moduleAccess[selectedModule] &&
      selectedModuleVertical &&
      !draft.verticals.includes(selectedModuleVertical)
  );

  const navTabs: { id: AdminSection; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'directory', label: 'Employee Access Management' },
    { id: 'templates', label: 'Role Templates' },
    { id: 'history', label: 'Access History' },
  ];

  const isDirectoryOrConfigure = section === 'directory' || section === 'configure';

  return (
    <div className="mx-auto max-w-7xl space-y-8 pb-10">
      {/* Calm Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Welcome Admin
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage modules, employee permissions, company verticals, and access logs.
          </p>
        </div>

        {/* Simple Segmented Navigation */}
        <nav
          aria-label="Admin sections"
          className="inline-flex w-fit flex-wrap gap-1 rounded-xl border border-border bg-card p-1"
        >
          {navTabs.map((tab) => {
            const active =
              tab.id === 'directory' ? isDirectoryOrConfigure : section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {ready && error && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          Saved permission data could not be read: {error}. Using default store.
        </div>
      )}

      {/* 4 Summary Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric) => (
          <button
            key={metric.label}
            type="button"
            onClick={metric.onClick}
            className="rounded-2xl border border-border bg-card p-5 text-left transition hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <p className="text-xs font-medium text-muted-foreground">{metric.label}</p>
            <p className="mt-2 text-3xl font-bold tracking-tight text-foreground tabular-nums">
              {metric.value}
            </p>
            <p className="mt-1 text-[11px] text-primary/80">{metric.hint} →</p>
          </button>
        ))}
      </section>

      {/* SECTION 1: OVERVIEW (Clean Grouped Cards, No Card-in-Card Clutter) */}
      {section === 'overview' && (
        <div className="space-y-8">
          {MODULE_GROUPS.slice(0, 3).map((group) => (
            <section key={group.title} className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-bold text-foreground">{group.title}</h2>
                <span className="text-xs text-muted-foreground">{group.modules.length} modules</span>
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {group.modules.map((module) => (
                  <Link
                    key={module}
                    href={MODULE_ROUTES[module]}
                    className="group flex items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 transition hover:border-primary/50 hover:bg-accent/20"
                  >
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-foreground group-hover:text-primary">
                        {module}
                      </h3>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {MODULE_SUMMARIES[module]}
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </Link>
                ))}
              </div>
            </section>
          ))}

          {/* Group 4: Administration */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-base font-bold text-foreground">Administration</h2>
              <span className="text-xs text-muted-foreground">6 controls</span>
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  title: 'Add Employee Profile',
                  desc: 'Create a new staff profile and assign access',
                  onClick: openCreateProfileModal,
                },
                {
                  title: 'Employee Access Management',
                  desc: 'Assign modules and access per employee',
                  onClick: () => setSection('directory'),
                },
                {
                  title: 'Module Permissions',
                  desc: 'Enable or disable workspace access',
                  onClick: () => setSection('configure'),
                },
                {
                  title: 'Feature Permissions',
                  desc: 'Configure View, Create, Edit & more',
                  onClick: () => setSection('configure'),
                },
                {
                  title: 'Role Templates',
                  desc: 'Apply preset role access profiles',
                  onClick: () => setSection('templates'),
                },
                {
                  title: 'Access History',
                  desc: 'Review who changed access and when',
                  onClick: () => setSection('history'),
                },
              ].map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={item.onClick}
                  className="group flex items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 text-left transition hover:border-primary/50 hover:bg-accent/20"
                >
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-foreground group-hover:text-primary">
                      {item.title}
                    </h3>
                    <p className="mt-1 truncate text-xs text-muted-foreground">{item.desc}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </button>
              ))}
              <Link
                href="/settings"
                className="group flex items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 transition hover:border-primary/50 hover:bg-accent/20"
              >
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground group-hover:text-primary">
                    System Settings
                  </h3>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    Theme preferences and platform defaults
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </Link>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 2: EMPLOYEE DIRECTORY TABLE */}
      {section === 'directory' && (
        <section className="rounded-2xl border border-border bg-card">
          <div className="flex flex-col gap-4 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-foreground">Employee Directory</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Click Manage Access on any employee to choose what they see when logging in.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search name or ID..."
                  className="h-9 w-52 rounded-xl border border-border bg-background pl-9 pr-3 text-xs outline-none focus:border-primary"
                />
              </div>
              <select
                value={departmentFilter}
                onChange={(event) => setDepartmentFilter(event.target.value)}
                aria-label="Filter by department"
                className="h-9 rounded-xl border border-border bg-background px-3 text-xs outline-none focus:border-primary"
              >
                {departments.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                aria-label="Filter by access status"
                className="h-9 rounded-xl border border-border bg-background px-3 text-xs outline-none focus:border-primary"
              >
                <option>All status</option>
                <option>Active</option>
                <option>Pending</option>
                <option>Revoked</option>
              </select>
              <button
                type="button"
                onClick={openCreateProfileModal}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-95"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Add Employee Profile
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left">
              <thead>
                <tr className="border-b border-border bg-muted/30 text-[11px] font-semibold text-muted-foreground">
                  <th className="px-5 py-3.5">Employee ID</th>
                  <th className="px-5 py-3.5">Employee Name</th>
                  <th className="px-5 py-3.5">Designation</th>
                  <th className="px-5 py-3.5">Department</th>
                  <th className="px-5 py-3.5">Assigned Director</th>
                  <th className="px-5 py-3.5">Vertical</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {visibleEmployees.length ? (
                  visibleEmployees.map((employee) => {
                    const permission = store.permissions[employee.id];
                    const accessStatus = getAccessStatus(permission);
                    const director = employees.find(
                      (candidate) =>
                        candidate.id ===
                        (employee.reportingDirectorId ?? employee.reportingManagerId)
                    );

                    return (
                      <tr key={employee.id} className="transition-colors hover:bg-muted/20">
                        <td className="px-5 py-4 font-mono text-[11px] text-muted-foreground">
                          {employee.id}
                        </td>
                        <td className="px-5 py-4 font-semibold text-foreground">{employee.name}</td>
                        <td className="px-5 py-4 text-muted-foreground">{employee.designation}</td>
                        <td className="px-5 py-4 text-muted-foreground">{employee.department}</td>
                        <td className="px-5 py-4 text-muted-foreground">
                          {director?.name ?? employee.reportingManagerName ?? '—'}
                        </td>
                        <td className="px-5 py-4 text-muted-foreground">
                          {permission?.verticals.length
                            ? permission.verticals.join(', ')
                            : 'Unassigned'}
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              accessStatus === 'Active'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : accessStatus === 'Revoked'
                                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                            }`}
                          >
                            {accessStatus}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openProfileViewer(employee)}
                              className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted"
                            >
                              Profile
                            </button>
                            <button
                              type="button"
                              onClick={() => openEmployeeEditor(employee.id)}
                              className="rounded-lg border border-primary/30 bg-accent/40 px-3 py-1.5 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground"
                            >
                              Manage Access
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-5 py-12 text-center text-sm text-muted-foreground"
                    >
                      No employees match your search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SECTION 3: CLEAN TWO-PANE PERMISSION EDITOR */}
      {section === 'configure' && draft && selectedEmployee && (
        <section className="space-y-5" id="permission-editor">
          {/* Employee Identity & Save Bar */}
          <div className="rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSection('directory')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    All Employees
                  </button>
                  <span className="text-border">|</span>
                  <select
                    aria-label="Switch employee"
                    value={selectedId}
                    onChange={(event) => openEmployeeEditor(event.target.value)}
                    className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold outline-none focus:border-primary"
                  >
                    {manageableEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <h2 className="text-xl font-bold text-foreground">{selectedEmployee.name}</h2>
                  <span className="rounded-md bg-accent px-2 py-0.5 text-[11px] font-semibold text-primary">
                    {draft.status}
                  </span>
                  {isDirty && (
                    <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      Unsaved changes
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {selectedEmployee.designation} · {selectedEmployee.department}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openProfileViewer(selectedEmployee)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3.5 text-xs font-semibold text-foreground transition hover:bg-muted"
                >
                  <UserRound className="h-3.5 w-3.5 text-primary" />
                  View / Edit Profile
                </button>
                <button
                  type="button"
                  onClick={simulateEmployeeLogin}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3.5 text-xs font-semibold text-foreground transition hover:bg-muted"
                >
                  <Eye className="h-3.5 w-3.5 text-primary" />
                  Preview as {selectedEmployee.name.split(' ')[0]}
                </button>
                <button
                  type="button"
                  onClick={resetDraft}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3.5 text-xs font-semibold text-foreground transition hover:bg-muted"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={saveDraft}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-95"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Permissions
                </button>
              </div>
            </div>

            {feedback && (
              <div
                role="status"
                className={`mt-4 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                  feedback.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : feedback.type === 'warning'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-primary/20 bg-accent text-accent-foreground'
                }`}
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  {feedback.text}
                </span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="rounded p-0.5 hover:bg-black/5"
                  aria-label="Dismiss message"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Setup Strip: Template, Copy, Verticals, Bulk */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-5">
            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <label className="text-xs font-semibold text-foreground">Role Template</label>
                <select
                  value={draft.roleTemplate}
                  onChange={(event) => applyTemplate(event.target.value)}
                  className="mt-1.5 h-9 w-full rounded-xl border border-border bg-background px-3 text-xs outline-none focus:border-primary"
                >
                  {Object.keys(ROLE_TEMPLATES).map((template) => (
                    <option key={template}>{template}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-foreground">Copy from Employee</label>
                <div className="mt-1.5 flex gap-2">
                  <select
                    value={copyFromId}
                    onChange={(event) => setCopyFromId(event.target.value)}
                    className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-xs outline-none focus:border-primary"
                  >
                    <option value="">Choose employee...</option>
                    {manageableEmployees
                      .filter((employee) => employee.id !== selectedId)
                      .map((employee) => (
                        <option key={employee.id} value={employee.id}>
                          {employee.name}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={copyPermissions}
                    disabled={!copyFromId}
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-border px-3 text-xs font-semibold hover:bg-muted disabled:opacity-40"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-foreground">Company Verticals</label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {COMPANY_VERTICALS.map((vertical) => {
                    const checked = draft.verticals.includes(vertical);
                    return (
                      <button
                        key={vertical}
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            verticals: checked
                              ? draft.verticals.filter((item) => item !== vertical)
                              : [...draft.verticals, vertical],
                          })
                        }
                        className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                          checked
                            ? 'border-primary bg-accent text-accent-foreground'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5 text-primary" />}
                        {vertical}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">
                Quick actions apply only to <strong>{selectedEmployee.name}</strong>.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setAll(true)}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Enable All
                </button>
                <button
                  type="button"
                  onClick={() => setAll(false, false)}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Disable All
                </button>
                <button
                  type="button"
                  onClick={() => setRevokeDialogOpen(true)}
                  className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                >
                  Revoke Access
                </button>
              </div>
            </div>
          </div>

          {/* Clean 2-Column Workspace: Left Module List + Right Feature Pills */}
          <div className="grid gap-5 lg:grid-cols-[310px_1fr] items-start">
            {/* Left: Modules Sidebar List */}
            <div className="rounded-2xl border border-border bg-card p-3 space-y-4">
              {MODULE_GROUPS.map((group) => (
                <div key={group.title}>
                  <p className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    {group.title}
                  </p>
                  <div className="space-y-0.5">
                    {group.modules.map((module) => {
                      const isEnabled = draft.moduleAccess[module];
                      const isSelected = selectedModule === module;
                      return (
                        <div
                          key={module}
                          onClick={() => setSelectedModule(module)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedModule(module);
                            }
                          }}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition ${
                            isSelected
                              ? 'bg-accent text-accent-foreground'
                              : 'hover:bg-muted/60 text-foreground'
                          }`}
                        >
                          <span className="truncate text-xs font-semibold">{module}</span>
                          <ToggleSwitch
                            checked={isEnabled}
                            onChange={(next) => {
                              setSelectedModule(module);
                              updateModuleAccess(module, next);
                            }}
                            label={`Toggle ${module} access`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Right: Selected Module Feature & Action Pills */}
            <div className="rounded-2xl border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-foreground">{selectedModule}</h3>
                    {selectedModuleVertical && (
                      <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {selectedModuleVertical} vertical
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {MODULE_SUMMARIES[selectedModule]}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 rounded-xl border border-border px-3 py-2">
                  <span className="text-xs font-semibold text-foreground">
                    {draft.moduleAccess[selectedModule] ? 'Module Enabled' : 'Module Disabled'}
                  </span>
                  <ToggleSwitch
                    checked={draft.moduleAccess[selectedModule]}
                    onChange={(next) => updateModuleAccess(selectedModule, next)}
                    label={`Enable ${selectedModule}`}
                  />
                </div>
              </div>

              {selectedModuleVerticalBlocked && selectedModuleVertical && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-5 py-3 text-xs text-amber-900">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                    Requires the <strong>{selectedModuleVertical}</strong> vertical to be visible.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        verticals: [...draft.verticals, selectedModuleVertical],
                      })
                    }
                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
                  >
                    Grant {selectedModuleVertical}
                  </button>
                </div>
              )}

              <div className="divide-y divide-border">
                {draft.features[selectedModule].map((feature) => {
                  const moduleOff = !draft.moduleAccess[selectedModule];
                  const featureOff = moduleOff || !feature.enabled;

                  return (
                    <div key={feature.id} className="p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <ToggleSwitch
                            checked={feature.enabled}
                            disabled={moduleOff}
                            onChange={(next) =>
                              updateFeatureAccess(selectedModule, feature.id, next)
                            }
                            label={`Enable ${feature.name}`}
                          />
                          <span
                            className={`text-sm font-semibold ${
                              featureOff ? 'text-muted-foreground' : 'text-foreground'
                            }`}
                          >
                            {feature.name}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            disabled={moduleOff}
                            onClick={() =>
                              setFeatureQuickMode(selectedModule, feature.id, 'view-only')
                            }
                            className="font-semibold text-muted-foreground hover:text-foreground disabled:opacity-40"
                          >
                            View only
                          </button>
                          <span className="text-border">·</span>
                          <button
                            type="button"
                            disabled={moduleOff}
                            onClick={() =>
                              setFeatureQuickMode(selectedModule, feature.id, 'full')
                            }
                            className="font-semibold text-primary hover:underline disabled:opacity-40"
                          >
                            Select all
                          </button>
                        </div>
                      </div>

                      {/* 7 Clickable Action Pills */}
                      <div className="flex flex-wrap gap-2 pl-12">
                        {ACTIONS.map((action) => {
                          const active = feature.actions[action];
                          return (
                            <button
                              key={action}
                              type="button"
                              disabled={featureOff}
                              title={ACTION_DESCRIPTIONS[action]}
                              onClick={() =>
                                updateAction(selectedModule, feature.id, action, !active)
                              }
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold capitalize transition disabled:cursor-not-allowed disabled:opacity-40 ${
                                active
                                  ? 'border-primary/40 bg-accent text-accent-foreground'
                                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {active && <Check className="h-3 w-3 text-primary" />}
                              {action}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SECTION 4: ROLE TEMPLATES */}
      {section === 'templates' && (
        <section className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(ROLE_TEMPLATES).map(([name, config]) => (
              <article
                key={name}
                className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-foreground">{name}</h3>
                    <span className="rounded-md bg-accent px-2 py-0.5 text-[11px] font-semibold text-primary">
                      {config.modules.length} modules
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Verticals:{' '}
                    <span className="font-medium text-foreground">
                      {config.verticals.length ? config.verticals.join(', ') : 'None'}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Actions:{' '}
                    <span className="font-medium capitalize text-foreground">
                      {config.actions.length ? config.actions.join(', ') : 'None'}
                    </span>
                  </p>
                </div>
                {selectedEmployee && (
                  <button
                    type="button"
                    onClick={() => {
                      applyTemplate(name);
                      setSection('configure');
                    }}
                    className="mt-4 w-full rounded-xl border border-primary/30 bg-accent/40 py-2 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground"
                  >
                    Apply to {selectedEmployee.name}
                  </button>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* SECTION 5: ACCESS HISTORY */}
      {section === 'history' && (
        <section className="rounded-2xl border border-border bg-card">
          <div className="flex flex-col gap-3 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-foreground">Access History</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Log of module, feature, vertical, and role permission changes.
              </p>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={historySearch}
                onChange={(event) => setHistorySearch(event.target.value)}
                placeholder="Search history..."
                className="h-9 w-56 rounded-xl border border-border bg-background pl-9 pr-3 text-xs outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left">
              <thead>
                <tr className="border-b border-border bg-muted/30 text-[11px] font-semibold text-muted-foreground">
                  <th className="px-5 py-3.5">Employee</th>
                  <th className="px-5 py-3.5">Changed By</th>
                  <th className="px-5 py-3.5">Module / Feature</th>
                  <th className="px-5 py-3.5">Previous</th>
                  <th className="px-5 py-3.5">New</th>
                  <th className="px-5 py-3.5">Date & Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {filteredHistory.length ? (
                  filteredHistory.map((entry) => (
                    <tr key={entry.id} className="hover:bg-muted/20">
                      <td className="px-5 py-3.5 font-semibold text-foreground">
                        {entry.employeeName}
                      </td>
                      <td className="px-5 py-3.5 text-muted-foreground">{entry.actor}</td>
                      <td className="px-5 py-3.5 font-medium text-foreground">{entry.module}</td>
                      <td className="px-5 py-3.5 text-muted-foreground">{entry.previous}</td>
                      <td className="px-5 py-3.5 font-semibold text-primary">{entry.next}</td>
                      <td className="px-5 py-3.5 text-muted-foreground">{entry.date}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-12 text-center text-sm text-muted-foreground"
                    >
                      No access changes recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* REVOKE ACCESS CONFIRMATION DIALOG */}
      {revokeDialogOpen && selectedEmployee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="revoke-dialog-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <ShieldAlert className="h-5 w-5" />
              </span>
              <div>
                <h3 id="revoke-dialog-title" className="text-base font-bold text-foreground">
                  Revoke All Access?
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  This will remove all module, feature, action, and vertical permissions for{' '}
                  <strong className="text-foreground">{selectedEmployee.name}</strong>.
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeDialogOpen(false)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmRevokeAccess}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Confirm Revoke
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD NEW EMPLOYEE PROFILE MODAL */}
      {createProfileOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-profile-title"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="add-profile-title" className="text-lg font-bold text-foreground">
                  Add New Employee Profile
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Create a profile and assign initial role template and company vertical access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateProfileOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateProfileSubmit} className="mt-5 space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-semibold text-foreground">Full Name *</label>
                  <input
                    required
                    value={newProfile.name}
                    onChange={(e) => setNewProfile({ ...newProfile, name: e.target.value })}
                    placeholder="e.g. Aditya Kulkarni"
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold text-foreground">Work Email *</label>
                  <input
                    required
                    type="email"
                    value={newProfile.email}
                    onChange={(e) => setNewProfile({ ...newProfile, email: e.target.value })}
                    placeholder="e.g. aditya.k@mindlyft.in"
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold text-foreground">Phone</label>
                  <input
                    value={newProfile.phone}
                    onChange={(e) => setNewProfile({ ...newProfile, phone: e.target.value })}
                    placeholder="+91 98220 12345"
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold text-foreground">Designation *</label>
                  <input
                    required
                    value={newProfile.designation}
                    onChange={(e) => setNewProfile({ ...newProfile, designation: e.target.value })}
                    placeholder="e.g. Sales Executive"
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold text-foreground">Department</label>
                  <select
                    value={newProfile.department}
                    onChange={(e) =>
                      setNewProfile({
                        ...newProfile,
                        department: e.target.value as DepartmentType,
                      })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  >
                    {(
                      [
                        'Sales Department',
                        'Media',
                        'Technical Team',
                        'Trainer',
                        'Counselor',
                        'TeleCaller',
                        'Operation Team',
                        'Interns',
                      ] as DepartmentType[]
                    ).map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-foreground">System Role</label>
                  <select
                    value={newProfile.role}
                    onChange={(e) =>
                      setNewProfile({ ...newProfile, role: e.target.value as RoleType })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  >
                    <option value="STAFF">Staff</option>
                    <option value="TEAM_LEAD">Team Lead</option>
                    <option value="FACULTY">Faculty</option>
                    <option value="INTERN">Intern</option>
                    <option value="OPERATION_HEAD">Operation Head</option>
                    <option value="DIRECTOR">Director</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-foreground">Assigned Director</label>
                  <select
                    value={newProfile.directorId}
                    onChange={(e) => setNewProfile({ ...newProfile, directorId: e.target.value })}
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  >
                    {directorsList.map((dir) => (
                      <option key={dir.id} value={dir.id}>
                        {dir.name} ({dir.designation})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-foreground">Employment Type</label>
                  <select
                    value={newProfile.employmentType}
                    onChange={(e) =>
                      setNewProfile({
                        ...newProfile,
                        employmentType: e.target.value as EmploymentType,
                      })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  >
                    <option value="Full-time">Full-time</option>
                    <option value="Internship">Internship</option>
                    <option value="Contract">Contract</option>
                    <option value="Part-time">Part-time</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
                <div>
                  <label className="font-semibold text-foreground">Initial Role Template</label>
                  <select
                    value={newProfile.roleTemplate}
                    onChange={(e) => {
                      const tmplName = e.target.value;
                      const tmpl = ROLE_TEMPLATES[tmplName];
                      setNewProfile({
                        ...newProfile,
                        roleTemplate: tmplName,
                        verticals: tmpl ? [...tmpl.verticals] : [],
                      });
                    }}
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  >
                    {Object.keys(ROLE_TEMPLATES).map((tmpl) => (
                      <option key={tmpl} value={tmpl}>
                        {tmpl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-foreground">Company Verticals</label>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {COMPANY_VERTICALS.map((v) => {
                      const checked = newProfile.verticals.includes(v);
                      return (
                        <button
                          key={v}
                          type="button"
                          onClick={() =>
                            setNewProfile({
                              ...newProfile,
                              verticals: checked
                                ? newProfile.verticals.filter((item) => item !== v)
                                : [...newProfile.verticals, v],
                            })
                          }
                          className={`inline-flex h-9 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition ${
                            checked
                              ? 'border-primary bg-accent text-accent-foreground'
                              : 'border-border bg-background text-muted-foreground'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3 text-primary" />}
                          {v}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div>
                <label className="font-semibold text-foreground">Skills (comma separated)</label>
                <input
                  value={newProfile.skills}
                  onChange={(e) => setNewProfile({ ...newProfile, skills: e.target.value })}
                  placeholder="e.g. Institutional Sales, CRM, Negotiations"
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="font-semibold text-foreground">Profile Bio / Notes</label>
                <textarea
                  rows={2}
                  value={newProfile.bio}
                  onChange={(e) => setNewProfile({ ...newProfile, bio: e.target.value })}
                  placeholder="Brief overview of role and responsibilities..."
                  className="mt-1 w-full rounded-xl border border-border bg-background p-3 outline-none focus:border-primary"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateProfileOpen(false)}
                  className="rounded-xl border border-border px-4 py-2 font-semibold text-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground shadow-sm"
                >
                  Create Profile & Configure Access
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW / EDIT EMPLOYEE PROFILE MODAL */}
      {profileModalEmployee && editProfileForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="view-profile-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-sm font-bold text-primary">
                  {profileModalEmployee.avatarInitials}
                </span>
                <div>
                  <h3 id="view-profile-title" className="text-base font-bold text-foreground">
                    {profileModalEmployee.name}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {profileModalEmployee.id} · Joined {profileModalEmployee.joiningDate}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalEmployee(null)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
                aria-label="Close profile"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEmployeeProfile} className="mt-5 space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-semibold text-foreground">Full Name</label>
                  <input
                    required
                    value={editProfileForm.name}
                    onChange={(e) =>
                      setEditProfileForm({ ...editProfileForm, name: e.target.value })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold text-foreground">Email</label>
                  <input
                    required
                    type="email"
                    value={editProfileForm.email}
                    onChange={(e) =>
                      setEditProfileForm({ ...editProfileForm, email: e.target.value })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold text-foreground">Phone</label>
                  <input
                    value={editProfileForm.phone}
                    onChange={(e) =>
                      setEditProfileForm({ ...editProfileForm, phone: e.target.value })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold text-foreground">Designation</label>
                  <input
                    required
                    value={editProfileForm.designation}
                    onChange={(e) =>
                      setEditProfileForm({ ...editProfileForm, designation: e.target.value })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold text-foreground">Department</label>
                  <select
                    value={editProfileForm.department}
                    onChange={(e) =>
                      setEditProfileForm({
                        ...editProfileForm,
                        department: e.target.value as DepartmentType,
                      })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  >
                    {(
                      [
                        'Sales Department',
                        'Media',
                        'Technical Team',
                        'Trainer',
                        'Counselor',
                        'TeleCaller',
                        'Operation Team',
                        'Interns',
                      ] as DepartmentType[]
                    ).map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-foreground">Employment Status</label>
                  <select
                    value={editProfileForm.employmentStatus}
                    onChange={(e) =>
                      setEditProfileForm({
                        ...editProfileForm,
                        employmentStatus: e.target.value as Employee['employmentStatus'],
                      })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  >
                    <option value="Active">Active</option>
                    <option value="Notice Period">Notice Period</option>
                    <option value="Offboarded">Offboarded</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-foreground">Assigned Director</label>
                <select
                  value={editProfileForm.reportingDirectorId}
                  onChange={(e) =>
                    setEditProfileForm({
                      ...editProfileForm,
                      reportingDirectorId: e.target.value,
                    })
                  }
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                >
                  {directorsList.map((dir) => (
                    <option key={dir.id} value={dir.id}>
                      {dir.name} ({dir.designation})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-foreground">Bio</label>
                <textarea
                  rows={2}
                  value={editProfileForm.bio}
                  onChange={(e) =>
                    setEditProfileForm({ ...editProfileForm, bio: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-border bg-background p-3 outline-none focus:border-primary"
                />
              </div>

              <div className="flex justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const empId = profileModalEmployee.id;
                    setProfileModalEmployee(null);
                    openEmployeeEditor(empId);
                  }}
                  className="rounded-xl border border-primary/30 bg-accent/50 px-3.5 py-2 font-semibold text-primary hover:bg-accent"
                >
                  Configure Permissions
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setProfileModalEmployee(null)}
                    className="rounded-xl border border-border px-4 py-2 font-semibold text-foreground hover:bg-muted"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground"
                  >
                    Save Profile
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
