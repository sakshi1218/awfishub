import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { handleEmployeeFormOptions } from '@/lib/employee-creation';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handleEmployeeFormOptions({
    authorize: () => requirePermission('employees.manage'),
    listDepartments: (where) => prisma.department.findMany({
      where: { ...(where as object), isActive: true },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    }),
    listDesignations: (where) => prisma.employee.findMany({
      where: where as never,
      select: { designation: true },
      distinct: ['designation'],
      orderBy: { designation: 'asc' },
    }),
  });
}
