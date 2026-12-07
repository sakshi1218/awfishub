'use client';

import { Dispatch, SetStateAction, useCallback, useEffect, useState } from 'react';

export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export' | 'manage';

export const ACTIONS: PermissionAction[] = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'];

export const ACTION_DESCRIPTIONS: Record<PermissionAction, string> = {
  view: 'View information',
  create: 'Add new records',
  edit: 'Update existing records',
  delete: 'Delete records',
  approve: 'Approve or reject requests',
  export: 'Export information',
  manage: 'Full management of feature',
};

export const COMPANY_VERTICALS = ['Education', 'Innovation', 'AI IT Solutions'] as const;
export type CompanyVertical = typeof COMPANY_VERTICALS[number];

export const MODULES = [
  'Education',
  'Innovation',
  'AI IT Solutions',
  'Media',
  'Sales',
  'Technical Team',
  'Accounts',
  'HR',
  'Overall Employees',
  'Employee Directory',
  'Organization Structure',
  'Department Management',
  'Director and Team Management',
  'Employee Roles',
  'My Tasks',
  'Projects',
  'Reports',
] as const;

export type PermissionModule = typeof MODULES[number];

export const MODULE_GROUPS: {
  title: string;
  description: string;
  modules: PermissionModule[];
}[] = [
  {
    title: 'Business Pillars',
    description: 'Core company verticals requiring explicit division access.',
    modules: ['Education', 'Innovation', 'AI IT Solutions'],
  },
  {
    title: 'Other Business Modules',
    description: 'Department workspaces and operational modules.',
    modules: ['Media', 'Sales', 'Technical Team', 'Accounts', 'HR'],
  },
  {
    title: 'Organization Management',
    description: 'Employee directories, structures, departments, and roles.',
    modules: [
      'Overall Employees',
      'Employee Directory',
      'Organization Structure',
      'Department Management',
      'Director and Team Management',
      'Employee Roles',
    ],
  },
  {
    title: 'Personal & Operations',
    description: 'Task tracking, projects, and reporting modules.',
    modules: ['My Tasks', 'Projects', 'Reports'],
  },
];

export const MODULE_VERTICALS: Partial<Record<PermissionModule, CompanyVertical>> = {
  Education: 'Education',
  Innovation: 'Innovation',
  'AI IT Solutions': 'AI IT Solutions',
  Sales: 'Innovation',
  Media: 'Innovation',
  'Technical Team': 'AI IT Solutions',
};

export type ModuleFeature = {
  id: string;
  name: string;
  enabled: boolean;
  actions: Record<PermissionAction, boolean>;
};

export type EmployeePermission = {
  employeeId: string;
  moduleAccess: Record<PermissionModule, boolean>;
  verticals: string[];
  features: Record<PermissionModule, ModuleFeature[]>;
  roleTemplate: string;
  status: 'Active' | 'Pending' | 'Revoked';
  updatedAt: string;
};

export type AccessHistoryEntry = {
  id: string;
  employeeId: string;
  employeeName: string;
  actor: string;
  module: string;
  previous: string;
  next: string;
  date: string;
};

export type PermissionStore = {
  permissions: Record<string, EmployeePermission>;
  history: AccessHistoryEntry[];
};

export const MODULE_FEATURES: Record<PermissionModule, string[]> = {
  Education: ['Courses', 'Batches', 'Student Records', 'Faculty Management'],
  Innovation: ['Innovation Projects', 'FDP Programs', 'Partnerships'],
  'AI IT Solutions': ['AI Programs', 'Solution Projects', 'Assessments'],
  Media: [
    'Content Management',
    'Social Media',
    'Meta Ads Campaigns',
    'Media Funds',
    'Podcast Management',
    'Media Reports',
  ],
  Sales: [
    'College Visits',
    'FDP Sessions',
    'Tie-ups',
    'Interested Clients',
    'Agreements',
    'Follow-ups',
    'Sales Reports',
  ],
  'Technical Team': ['Projects', 'Documentation', 'Technical Reports', 'Bug Tracking'],
  Accounts: ['Funds', 'Accounts Information', 'Supporting Documents'],
  HR: [
    'Employee Management',
    'Recruitment',
    'Onboarding',
    'Attendance',
    'Leave Management',
    'Employee Documents',
    'Performance Management',
    'Resignation and Offboarding',
  ],
  'Overall Employees': ['Employee Summary', 'Workforce Reports'],
  'Employee Directory': ['Directory Search', 'Employee Profiles'],
  'Organization Structure': ['Hierarchy', 'Reporting Lines'],
  'Department Management': ['Departments', 'Responsibilities'],
  'Director and Team Management': ['Directors', 'Team Seats'],
  'Employee Roles': ['Role Definitions', 'Role Templates'],
  'My Tasks': ['Assigned Tasks', 'Task Updates'],
  Projects: ['Active Projects', 'Project Milestones'],
  Reports: ['Daily Reports', 'Department Reports'],
};

export const ROLE_TEMPLATES: Record<
  string,
  { modules: PermissionModule[]; actions: PermissionAction[]; verticals: CompanyVertical[] }
> = {
  Director: {
    modules: [...MODULES],
    actions: ['view', 'create', 'edit', 'approve', 'export', 'manage'],
    verticals: ['Education', 'Innovation', 'AI IT Solutions'],
  },
  Manager: {
    modules: [
      'Education',
      'Innovation',
      'AI IT Solutions',
      'Sales',
      'Technical Team',
      'HR',
      'Overall Employees',
      'Department Management',
      'My Tasks',
      'Projects',
      'Reports',
    ],
    actions: ['view', 'create', 'edit', 'approve', 'export'],
    verticals: ['Education', 'Innovation', 'AI IT Solutions'],
  },
  'Team Lead': {
    modules: [
      'Education',
      'Innovation',
      'AI IT Solutions',
      'Sales',
      'Technical Team',
      'Media',
      'Overall Employees',
      'My Tasks',
      'Projects',
      'Reports',
    ],
    actions: ['view', 'create', 'edit', 'approve'],
    verticals: ['Education', 'Innovation', 'AI IT Solutions'],
  },
  Employee: {
    modules: ['Education', 'My Tasks', 'Projects', 'Reports'],
    actions: ['view', 'create', 'edit'],
    verticals: ['Education'],
  },
  HR: {
    modules: [
      'HR',
      'Employee Directory',
      'Overall Employees',
      'Department Management',
      'Employee Roles',
      'My Tasks',
      'Reports',
    ],
    actions: ['view', 'create', 'edit', 'approve', 'export', 'manage'],
    verticals: ['Education', 'Innovation', 'AI IT Solutions'],
  },
  'Sales Executive': {
    modules: ['Sales', 'Innovation', 'My Tasks', 'Reports'],
    actions: ['view', 'create', 'edit', 'export'],
    verticals: ['Innovation'],
  },
  'Media Executive': {
    modules: ['Media', 'Innovation', 'My Tasks', 'Projects'],
    actions: ['view', 'create', 'edit', 'export'],
    verticals: ['Innovation'],
  },
  'Technical Employee': {
    modules: ['Technical Team', 'AI IT Solutions', 'My Tasks', 'Projects', 'Reports'],
    actions: ['view', 'create', 'edit', 'export'],
    verticals: ['AI IT Solutions'],
  },
  Intern: {
    modules: ['Education', 'My Tasks', 'Projects'],
    actions: ['view', 'create'],
    verticals: ['Education'],
  },
  'Custom Role': {
    modules: [],
    actions: [],
    verticals: [],
  },
};

export const MODULE_ROUTES: Record<PermissionModule, string> = {
  Education: '/education',
  Innovation: '/innovation',
  'AI IT Solutions': '/tech',
  Media: '/media',
  Sales: '/sales',
  'Technical Team': '/technical/dashboard',
  Accounts: '/accounts',
  HR: '/hr',
  'Overall Employees': '/overall-employees',
  'Employee Directory': '/employees',
  'Organization Structure': '/organization',
  'Department Management': '/departments',
  'Director and Team Management': '/organization',
  'Employee Roles': '/settings',
  'My Tasks': '/my-tasks',
  Projects: '/projects',
  Reports: '/reports',
};

const MODULE_ROUTE_RULES: { prefix: string; modules: PermissionModule[] }[] = [
  { prefix: '/education', modules: ['Education'] },
  { prefix: '/learning', modules: ['Education'] },
  { prefix: '/telecaller', modules: ['Education'] },
  { prefix: '/innovation', modules: ['Innovation'] },
  { prefix: '/tech', modules: ['AI IT Solutions'] },
  { prefix: '/media', modules: ['Media'] },
  { prefix: '/podcast', modules: ['Media'] },
  { prefix: '/sales', modules: ['Sales'] },
  { prefix: '/colleges', modules: ['Sales'] },
  { prefix: '/open-market', modules: ['Sales'] },
  { prefix: '/campaigns', modules: ['Sales'] },
  { prefix: '/placement-drives', modules: ['Sales'] },
  { prefix: '/fdp-sessions', modules: ['Sales'] },
  { prefix: '/technical', modules: ['Technical Team'] },
  { prefix: '/accounts', modules: ['Accounts'] },
  { prefix: '/hr', modules: ['HR'] },
  { prefix: '/overall-employees', modules: ['Overall Employees'] },
  { prefix: '/employees', modules: ['Employee Directory'] },
  { prefix: '/organization', modules: ['Organization Structure', 'Director and Team Management'] },
  { prefix: '/departments', modules: ['Department Management'] },
  { prefix: '/settings', modules: ['Employee Roles'] },
  { prefix: '/my-tasks', modules: ['My Tasks'] },
  { prefix: '/projects', modules: ['Projects'] },
  { prefix: '/reports', modules: ['Reports'] },
  { prefix: '/my-reports', modules: ['Reports'] },
  { prefix: '/daily-reports', modules: ['Reports'] },
];

export function modulesForRoute(pathname: string): PermissionModule[] | null {
  const rule = MODULE_ROUTE_RULES.find(
    ({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  return rule?.modules ?? null;
}

export function canViewModule(
  permission: EmployeePermission | undefined,
  module: PermissionModule,
  isFullAccess = false
): boolean {
  if (isFullAccess) return true;
  const requiredVertical = MODULE_VERTICALS[module];
  return Boolean(
    permission?.status === 'Active' &&
      permission.moduleAccess[module] &&
      (!requiredVertical || permission.verticals.includes(requiredVertical))
  );
}

export function getEnabledFeatures(
  permission: EmployeePermission | undefined,
  module: PermissionModule
): ModuleFeature[] {
  if (!permission || permission.status !== 'Active' || !permission.moduleAccess[module]) {
    return [];
  }
  return (permission.features[module] ?? []).filter(
    (feature) => feature.enabled && ACTIONS.some((action) => feature.actions[action])
  );
}

export function canAccessFeatureAction(
  permission: EmployeePermission | undefined,
  module: PermissionModule,
  featureName: string,
  action: PermissionAction,
  isFullAccess = false
): boolean {
  if (isFullAccess) return true;
  if (!canViewModule(permission, module, false)) return false;
  const feature = permission?.features[module]?.find((f) => f.name === featureName);
  if (!feature || !feature.enabled) return false;
  return Boolean(feature.actions[action] || feature.actions.manage);
}

const STORAGE_KEY = 'awfis-hub-permissions-v2';
type StoreListener = (store: PermissionStore, error: string | null) => void;
let cachedStore: PermissionStore = { permissions: {}, history: [] };
let cacheInitialized = false;
let cachedError: string | null = null;
const storeListeners = new Set<StoreListener>();

function publishStore(store: PermissionStore, error: string | null = null) {
  cachedStore = store;
  cachedError = error;
  storeListeners.forEach((listener) => listener(store, error));
}

const offActions = (): Record<PermissionAction, boolean> => ({
  view: false,
  create: false,
  edit: false,
  delete: false,
  approve: false,
  export: false,
  manage: false,
});

export function createDefaultPermission(
  employeeId: string,
  roleTemplate = 'Custom Role'
): EmployeePermission {
  const template = ROLE_TEMPLATES[roleTemplate] ?? ROLE_TEMPLATES['Custom Role'];
  const moduleAccess = Object.fromEntries(
    MODULES.map((module) => [module, template.modules.includes(module)])
  ) as Record<PermissionModule, boolean>;
  const features = {} as Record<PermissionModule, ModuleFeature[]>;
  MODULES.forEach((module) => {
    features[module] = MODULE_FEATURES[module].map((name, index) => {
      const actions = offActions();
      if (template.modules.includes(module)) {
        template.actions.forEach((action) => {
          actions[action] = true;
        });
      }
      return {
        id: `${module}-${index}-${name}`.toLowerCase().replace(/\W+/g, '-'),
        name,
        enabled: template.modules.includes(module),
        actions,
      };
    });
  });
  return {
    employeeId,
    moduleAccess,
    verticals: [...template.verticals],
    features,
    roleTemplate,
    status: template.modules.length ? 'Active' : 'Pending',
    updatedAt: new Date(0).toISOString(),
  };
}

function buildCustomPermission(
  employeeId: string,
  roleTemplate: string,
  verticals: CompanyVertical[],
  moduleConfigs: Partial<
    Record<PermissionModule, Record<string, PermissionAction[]> | true>
  >
): EmployeePermission {
  const base = createDefaultPermission(employeeId, 'Custom Role');
  base.roleTemplate = roleTemplate;
  base.verticals = [...verticals];
  base.status = Object.keys(moduleConfigs).length > 0 ? 'Active' : 'Pending';
  base.updatedAt = '2026-12-01T10:30:00.000Z';

  MODULES.forEach((mod) => {
    const config = moduleConfigs[mod];
    if (!config) {
      base.moduleAccess[mod] = false;
      base.features[mod] = base.features[mod].map((f) => ({
        ...f,
        enabled: false,
        actions: offActions(),
      }));
      return;
    }

    base.moduleAccess[mod] = true;
    if (config === true) {
      const tmpl = ROLE_TEMPLATES[roleTemplate] ?? ROLE_TEMPLATES['Employee'];
      base.features[mod] = base.features[mod].map((f) => {
        const acts = offActions();
        tmpl.actions.forEach((a) => {
          acts[a] = true;
        });
        return { ...f, enabled: true, actions: acts };
      });
    } else {
      base.features[mod] = base.features[mod].map((f) => {
        const allowed = config[f.name];
        if (!allowed || allowed.length === 0) {
          return { ...f, enabled: false, actions: offActions() };
        }
        const acts = offActions();
        allowed.forEach((a) => {
          acts[a] = true;
        });
        return { ...f, enabled: true, actions: acts };
      });
    }
  });

  return base;
}

export function createSeededPermissionStore(): PermissionStore {
  const permissions: Record<string, EmployeePermission> = {
    'AWF-EMP-002': buildCustomPermission('AWF-EMP-002', 'Director', ['Education'], {
      Education: true,
      'Overall Employees': true,
      'Employee Directory': true,
      'Organization Structure': true,
      'Department Management': true,
      'Director and Team Management': true,
      'My Tasks': true,
      Projects: true,
      Reports: true,
    }),
    'AWF-EMP-003': buildCustomPermission('AWF-EMP-003', 'Director', ['Innovation'], {
      Innovation: true,
      Sales: true,
      Media: true,
      'Overall Employees': true,
      'Employee Directory': true,
      'Organization Structure': true,
      'Department Management': true,
      'Director and Team Management': true,
      'My Tasks': true,
      Projects: true,
      Reports: true,
    }),
    'AWF-EMP-004': buildCustomPermission('AWF-EMP-004', 'Director', ['AI IT Solutions'], {
      'AI IT Solutions': true,
      'Technical Team': true,
      Accounts: true,
      'Overall Employees': true,
      'Employee Directory': true,
      'Organization Structure': true,
      'Department Management': true,
      'My Tasks': true,
      Projects: true,
      Reports: true,
    }),
    'AWF-EMP-005': buildCustomPermission(
      'AWF-EMP-005',
      'Manager',
      ['Education', 'Innovation', 'AI IT Solutions'],
      {
        Education: true,
        Innovation: true,
        'AI IT Solutions': true,
        HR: true,
        'Overall Employees': true,
        'Department Management': true,
        'My Tasks': true,
        Projects: true,
        Reports: true,
      }
    ),
    'AWF-EMP-006': buildCustomPermission('AWF-EMP-006', 'Media Executive', ['Innovation'], {
      Media: {
        'Content Management': ['view', 'create', 'edit'],
        'Social Media': ['view', 'create', 'edit'],
        'Meta Ads Campaigns': ['view', 'create', 'edit'],
        'Podcast Management': ['view', 'edit'],
        'Media Reports': ['view', 'export'],
      },
      'My Tasks': true,
      Projects: true,
    }),
    'AWF-EMP-007': buildCustomPermission('AWF-EMP-007', 'Team Lead', ['Education'], {
      Education: {
        Courses: ['view'],
        Batches: ['view'],
        'Student Records': ['view', 'create', 'edit'],
      },
      'My Tasks': true,
      Reports: true,
    }),
    'AWF-EMP-008': buildCustomPermission('AWF-EMP-008', 'Team Lead', ['AI IT Solutions'], {
      'AI IT Solutions': true,
      'Technical Team': true,
      'My Tasks': true,
      Projects: true,
      Reports: true,
    }),
    'AWF-EMP-009': buildCustomPermission('AWF-EMP-009', 'Sales Executive', ['Innovation'], {
      Sales: {
        'College Visits': ['view', 'create', 'edit'],
        'FDP Sessions': ['view'],
        'Tie-ups': ['view', 'create'],
        Agreements: ['view'],
        'Follow-ups': ['view', 'create', 'edit'],
      },
      'My Tasks': true,
    }),
    'AWF-EMP-010': buildCustomPermission('AWF-EMP-010', 'Team Lead', ['Education'], {
      Education: true,
      'My Tasks': true,
      Projects: true,
      Reports: true,
    }),
    'AWF-EMP-011': buildCustomPermission('AWF-EMP-011', 'Employee', ['Education'], {
      Education: {
        Courses: ['view'],
        Batches: ['view', 'edit'],
        'Student Records': ['view', 'edit'],
      },
      'My Tasks': {
        'Assigned Tasks': ['view', 'edit'],
        'Task Updates': ['view', 'create'],
      },
      Projects: {
        'Active Projects': ['view'],
        'Project Milestones': ['view'],
      },
      Reports: {
        'Daily Reports': ['view', 'create'],
      },
    }),
    'AWF-EMP-012': buildCustomPermission('AWF-EMP-012', 'HR', ['Education', 'Innovation'], {
      HR: true,
      'Employee Directory': {
        'Directory Search': ['view'],
        'Employee Profiles': ['view', 'edit'],
      },
      'My Tasks': true,
    }),
    'AWF-EMP-013': buildCustomPermission('AWF-EMP-013', 'Technical Employee', ['AI IT Solutions'], {
      'AI IT Solutions': {
        'AI Programs': ['view'],
        'Solution Projects': ['view', 'create', 'edit'],
        Assessments: ['view', 'edit'],
      },
      'Technical Team': {
        Projects: ['view', 'edit'],
        Documentation: ['view', 'create', 'edit'],
        'Bug Tracking': ['view', 'create', 'edit'],
      },
      'My Tasks': true,
      Projects: true,
      Reports: true,
    }),
    'AWF-EMP-014': createDefaultPermission('AWF-EMP-014', 'Custom Role'),
    'AWF-EMP-016': createDefaultPermission('AWF-EMP-016', 'Custom Role'),
    'AWF-INT-001': createDefaultPermission('AWF-INT-001', 'Custom Role'),
    'AWF-INT-002': createDefaultPermission('AWF-INT-002', 'Custom Role'),
  };

  const history: AccessHistoryEntry[] = [
    {
      id: 'HIST-SEED-1',
      employeeId: 'AWF-EMP-009',
      employeeName: 'Ritesh Deshmukh',
      actor: 'Administrator',
      module: 'Sales · Sales Reports / Feature access',
      previous: 'Enabled',
      next: 'Disabled',
      date: '02/12/2026, 04:15 pm',
    },
    {
      id: 'HIST-SEED-2',
      employeeId: 'AWF-EMP-009',
      employeeName: 'Ritesh Deshmukh',
      actor: 'Administrator',
      module: 'Sales · College Visits / edit',
      previous: 'Not allowed',
      next: 'Allowed',
      date: '02/12/2026, 04:14 pm',
    },
    {
      id: 'HIST-SEED-3',
      employeeId: 'AWF-EMP-006',
      employeeName: 'Rohan Kulkarni',
      actor: 'Administrator',
      module: 'Media · Media Funds / Feature access',
      previous: 'Enabled',
      next: 'Disabled',
      date: '01/12/2026, 11:30 am',
    },
    {
      id: 'HIST-SEED-4',
      employeeId: 'AWF-EMP-011',
      employeeName: 'Dr. Kunal More',
      actor: 'Administrator',
      module: 'Company vertical assignments',
      previous: 'None',
      next: 'Education',
      date: '30/11/2026, 02:20 pm',
    },
    {
      id: 'HIST-SEED-5',
      employeeId: 'AWF-EMP-013',
      employeeName: 'Sneha Shinde',
      actor: 'Administrator',
      module: 'Role template',
      previous: 'Custom Role',
      next: 'Technical Employee',
      date: '29/11/2026, 10:05 am',
    },
  ];

  return { permissions, history };
}

function normalizePermission(permission: EmployeePermission): EmployeePermission {
  const features = {} as Record<PermissionModule, ModuleFeature[]>;
  MODULES.forEach((module) => {
    const savedFeatures = Array.isArray(permission.features?.[module])
      ? permission.features[module]
      : [];
    features[module] = MODULE_FEATURES[module].map((name, index) => {
      const saved = savedFeatures.find((feature) => feature.name === name);
      return saved
        ? {
            ...saved,
            enabled:
              typeof saved.enabled === 'boolean'
                ? saved.enabled
                : Object.values(saved.actions ?? {}).some(Boolean),
            actions: { ...offActions(), ...saved.actions },
          }
        : {
            id: `${module}-${index}-${name}`.toLowerCase().replace(/\W+/g, '-'),
            name,
            enabled: false,
            actions: offActions(),
          };
    });
  });

  const normalizedStatus: EmployeePermission['status'] =
    permission.status === 'Revoked'
      ? 'Revoked'
      : permission.status === 'Pending'
        ? 'Pending'
        : 'Active';

  return {
    ...permission,
    moduleAccess: {
      ...createDefaultPermission(permission.employeeId).moduleAccess,
      ...permission.moduleAccess,
    },
    verticals: Array.isArray(permission.verticals) ? permission.verticals : [],
    features,
    status: normalizedStatus,
  };
}

export function loadPermissionStore(): PermissionStore {
  if (typeof window === 'undefined') return createSeededPermissionStore();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedError = null;
      const seeded = createSeededPermissionStore();
      savePermissionStore(seeded);
      return seeded;
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('permissions' in parsed) ||
      !('history' in parsed) ||
      !parsed.permissions ||
      typeof parsed.permissions !== 'object' ||
      !Array.isArray(parsed.history)
    ) {
      throw new Error('Stored permissions must contain a permissions object and history array.');
    }
    cachedError = null;
    const savedStore = parsed as PermissionStore;
    return {
      permissions: Object.fromEntries(
        Object.entries(savedStore.permissions).map(([employeeId, permission]) => [
          employeeId,
          normalizePermission(permission),
        ])
      ),
      history: savedStore.history,
    };
  } catch (error) {
    console.error('[AWFIS HUB] Could not read the saved permission store. Starting with seeded store.', error);
    cachedError = error instanceof Error ? error.message : String(error);
    return createSeededPermissionStore();
  }
}

export function savePermissionStore(store: PermissionStore) {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (error) {
      console.error('[AWFIS HUB] Could not persist the permission store.', error);
    }
  }
}

export function usePermissionStore() {
  const [snapshot, setSnapshot] = useState<{ store: PermissionStore; error: string | null }>({
    store: cachedStore,
    error: cachedError,
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const listener: StoreListener = (store, error) => setSnapshot({ store, error });
    storeListeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      if (!event.newValue) {
        const seeded = createSeededPermissionStore();
        publishStore(seeded);
        return;
      }
      try {
        const parsed = JSON.parse(event.newValue) as PermissionStore;
        if (
          !parsed ||
          !parsed.permissions ||
          typeof parsed.permissions !== 'object' ||
          !Array.isArray(parsed.history)
        ) {
          throw new Error('Stored permissions must contain a permissions object and history array.');
        }
        publishStore({
          permissions: Object.fromEntries(
            Object.entries(parsed.permissions).map(([employeeId, permission]) => [
              employeeId,
              normalizePermission(permission),
            ])
          ),
          history: parsed.history,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('[AWFIS HUB] Could not synchronize the saved permission store.', error);
        publishStore(createSeededPermissionStore(), message);
      }
    };
    window.addEventListener('storage', onStorage);
    if (!cacheInitialized) {
      try {
        const loaded = loadPermissionStore();
        publishStore(loaded, cachedError);
        cacheInitialized = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        publishStore(createSeededPermissionStore(), message);
        cacheInitialized = true;
      }
    } else {
      setSnapshot({ store: cachedStore, error: cachedError });
    }
    setReady(true);
    return () => {
      storeListeners.delete(listener);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setStore: Dispatch<SetStateAction<PermissionStore>> = useCallback((update) => {
    const next =
      typeof update === 'function'
        ? (update as (previous: PermissionStore) => PermissionStore)(cachedStore)
        : update;
    publishStore(next);
    savePermissionStore(next);
  }, []);

  return { store: snapshot.store, setStore, ready, error: snapshot.error };
}
