import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { andWhere, scopeWhere } from '@/lib/authz-core';
import { buildMonthlyLeaveReport, type LeaveReportEmployee, type LeaveReportRequest } from '@/lib/hr-leave-reports';
import { buildWorkforceSummary, tenureMonths, type WorkforceEmployee } from '@/lib/hr-workforce-reports';
import { summarizeMonthlyAttendance } from '@/lib/attendance-monthly-report';
import { isUuid } from '@/lib/ids';
import { orgDateOf, orgMidnight } from '@/lib/ops/core';

export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const isDate = (value: string | null) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export async function GET(request: Request) {
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!auth.ctx.roles.has('HR')) return json({ error: 'HR reports are available to authorized HR accounts only.' }, 403);
  const url = new URL(request.url);
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const departmentId = url.searchParams.get('departmentId') || '';
  if (!isDate(from) || !isDate(to) || from! > to!) return json({ error: 'Select a valid report date range.' }, 400);
  if (departmentId && departmentId !== '__unassigned' && !isUuid(departmentId)) return json({ error: 'Select a valid department.' }, 400);
  const fromInstant = orgMidnight(from!);
  const toInstant = new Date(orgMidnight(to!).getTime() + 86_400_000 - 1);

  const employeesScope = scopeWhere(auth.ctx, 'employees.view', { employee: ['id'], department: ['departmentId'] });
  if (!employeesScope.ok) return json({ error: employeesScope.error }, employeesScope.status);
  try {
    const allEmployees = await prisma.employee.findMany({
      where: employeesScope.where,
      select: { id: true, employeeId: true, name: true, status: true, joiningDate: true, department: { select: { id: true, name: true } } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const employees = allEmployees.filter((employee) => !departmentId || (departmentId === '__unassigned' ? !employee.department : employee.department?.id === departmentId));
    const asOf = new Date();
    const reportEmployees: WorkforceEmployee[] = employees.map((employee) => ({
      ...employee, joiningDate: employee.joiningDate.toISOString(), tenureMonths: tenureMonths(employee.joiningDate, asOf), attendanceRecords: 0, leaveRequests: 0,
    }));
    const summary = buildWorkforceSummary(reportEmployees, asOf);
    summary.joinings = buildWorkforceSummary(reportEmployees.filter((employee) => employee.joiningDate.slice(0, 10) >= from! && employee.joiningDate.slice(0, 10) <= to!), asOf).joinings;
    const employeeIds = employees.map((employee) => employee.id);
    const attendanceScope = scopeWhere(auth.ctx, 'attendance.view', { employee: ['employeeId'], department: ['employee.departmentId'] });
    const leaveScope = scopeWhere(auth.ctx, 'leave.view', { employee: ['employeeId'], department: ['employee.departmentId'] });
    const attendanceAvailable = attendanceScope.ok;
    const leaveAvailable = leaveScope.ok;
    let attendance = { records: 0, present: 0, absent: 0, late: 0, halfDay: 0, onLeave: 0, workHours: 0 };
    let leave = { requests: 0, approved: 0, pending: 0, rejected: 0, cancelled: 0, approvedDays: 0 };
    const attendanceByEmployee = new Map<string, number>();
    const leaveByEmployee = new Map<string, number>();
    let lifecycle = { transfers: 0, deactivations: 0, reactivations: 0 };

    if (attendanceScope.ok) {
      const attendanceWhere = andWhere(attendanceScope.where, {
        employeeId: { in: employeeIds }, date: { gte: from, lte: to },
        ...(departmentId === '__unassigned' ? { employee: { departmentId: null } } : departmentId ? { employee: { departmentId } } : {}),
      });
      const records = await prisma.attendance.findMany({ where: attendanceWhere, select: { id: true, employeeId: true, date: true, status: true, workHours: true } });
      attendance = summarizeMonthlyAttendance(records);
      for (const record of records) attendanceByEmployee.set(record.employeeId, (attendanceByEmployee.get(record.employeeId) ?? 0) + 1);
    }
    if (leaveScope.ok) {
      const requests = await prisma.leaveRequest.findMany({
        where: andWhere(leaveScope.where, {
          employeeId: { in: employeeIds },
          endDate: { gte: fromInstant }, startDate: { lte: toInstant },
          ...(departmentId === '__unassigned' ? { employee: { departmentId: null } } : departmentId ? { employee: { departmentId } } : {}),
        }),
        select: { id: true, leaveNumber: true, employeeId: true, leaveType: true, halfDayPortion: true, startDate: true, endDate: true, totalDays: true, status: true, reason: true, employee: { select: { id: true, employeeId: true, name: true, departmentId: true } } },
      });
      const leaveEmployees: LeaveReportEmployee[] = employees.map((employee) => ({ id: employee.id, employeeId: employee.employeeId, name: employee.name, department: employee.department }));
      const requestRows: LeaveReportRequest[] = requests.map((request) => {
        const startDate = orgDateOf(request.startDate);
        const endDate = orgDateOf(request.endDate);
        return { ...request, leaveTypeLabel: request.leaveType, startDate: startDate < from! ? from! : startDate, endDate: endDate > to! ? to! : endDate };
      });
      const statusCounts = { APPROVED: 0, PENDING: 0, REJECTED: 0, CANCELLED: 0 };
      for (const requestRow of requestRows) {
        if (requestRow.status in statusCounts) statusCounts[requestRow.status as keyof typeof statusCounts]++;
        leaveByEmployee.set(requestRow.employeeId, (leaveByEmployee.get(requestRow.employeeId) ?? 0) + 1);
      }
      let approvedDays = 0;
      const months = new Set<string>();
      const startMonth = from!.slice(0, 7); const endMonth = to!.slice(0, 7);
      for (let cursor = new Date(`${startMonth}-01T00:00:00.000Z`); cursor <= new Date(`${endMonth}-01T00:00:00.000Z`); cursor.setUTCMonth(cursor.getUTCMonth() + 1)) months.add(cursor.toISOString().slice(0, 7));
      for (const month of Array.from(months)) approvedDays += buildMonthlyLeaveReport(requestRows, leaveEmployees, month).approvedDays;
      leave = { requests: requestRows.length, ...{ approved: statusCounts.APPROVED, pending: statusCounts.PENDING, rejected: statusCounts.REJECTED, cancelled: statusCounts.CANCELLED }, approvedDays };
    }
    for (const employee of reportEmployees) {
      employee.attendanceRecords = attendanceByEmployee.get(employee.id) ?? 0;
      employee.leaveRequests = leaveByEmployee.get(employee.id) ?? 0;
    }
    if (employeeIds.length) {
      const audits = await prisma.auditLog.findMany({
        where: { entity: 'Employee', entityId: { in: employeeIds }, action: { in: ['EMPLOYEE_TRANSFER', 'EMPLOYEE_DEACTIVATE', 'EMPLOYEE_REACTIVATE'] }, createdAt: { gte: fromInstant, lte: toInstant } },
        select: { action: true },
      });
      lifecycle = { transfers: audits.filter((row) => row.action === 'EMPLOYEE_TRANSFER').length, deactivations: audits.filter((row) => row.action === 'EMPLOYEE_DEACTIVATE').length, reactivations: audits.filter((row) => row.action === 'EMPLOYEE_REACTIVATE').length };
    }
    const departments = Array.from(new Map(allEmployees.filter((employee) => employee.department).map((employee) => [employee.department!.id, employee.department!])).values()).sort((a, b) => a.name.localeCompare(b.name));
    if (allEmployees.some((employee) => !employee.department)) departments.push({ id: '__unassigned', name: 'Unassigned' });
    return json({ summary, attendanceAvailable, attendance, leaveAvailable, leave, lifecycle, employees: reportEmployees, departments });
  } catch {
    return json({ error: 'HR report data is temporarily unavailable.' }, 503);
  }
}
