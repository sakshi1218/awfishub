export type AdminRolePermission = { code: string; scope: string };
export type AdminRole = { id: string; code: string; name: string; permissions: AdminRolePermission[] };

export function searchAdminRoles<T extends AdminRole>(roles: T[], query: string): T[] {
  const q = query.trim().toLocaleLowerCase();
  return roles.filter((role) => !q || role.name.toLocaleLowerCase().includes(q) || role.code.toLocaleLowerCase().includes(q));
}

export function summarizeAdminRolePermissions(permissions: AdminRolePermission[]) {
  return { permissionCount: permissions.length, scopes: Array.from(new Set(permissions.map((p) => p.scope))).sort(), scopeCount: new Set(permissions.map((p) => p.scope)).size };
}

export function filterAdminRolePermissions(permissions: AdminRolePermission[], query: string, scope = 'all') {
  const q = query.trim().toLocaleLowerCase();
  return permissions.filter((p) => (!q || p.code.toLocaleLowerCase().includes(q)) && (scope === 'all' || p.scope === scope));
}

export function groupAdminPermissionsByNamespace(permissions: AdminRolePermission[]) {
  const groups = new Map<string, AdminRolePermission[]>();
  permissions.forEach((permission) => {
    const namespace = permission.code.split('.')[0];
    groups.set(namespace, [...(groups.get(namespace) ?? []), permission]);
  });
  return Array.from(groups.entries());
}
