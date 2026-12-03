'use client';

import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { PaidLeaveBalance } from '@/components/leave/PaidLeaveBalance';
import {
  getLocalDateKey,
  OFFICE_ATTENDANCE_CHANGED_EVENT,
  getWorkingDuration,
  readOfficeAttendanceRecords,
  setEmployeeCheckedOut,
  setEmployeePresent,
  OfficeAttendanceRecord,
} from '@/lib/attendance';
import {
  LEAVE_REQUESTS_CHANGED_EVENT,
  LEAVE_REQUESTS_STORAGE_KEY,
  LeaveRequest,
  getPaidLeaveStatus,
  readLeaveRequests,
} from '@/lib/leave';

export default function AttendancePage() {
  const { employees, currentEmployee, isChairperson } = useApp();
  const [localRecords, setLocalRecords] = useState<OfficeAttendanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  const [leaveLoaded, setLeaveLoaded] = useState(false);

  useEffect(() => {
    const refresh = () => {
      try {
        setLocalRecords(readOfficeAttendanceRecords());
        setAttendanceError(null);
      } catch {
        setLocalRecords([]);
        setAttendanceError(
          'Attendance data could not be loaded from this browser. Saved data may be invalid or browser storage may be unavailable; it has not been changed.'
        );
      } finally {
        setAttendanceLoaded(true);
      }
    };
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener(OFFICE_ATTENDANCE_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener(OFFICE_ATTENDANCE_CHANGED_EVENT, refresh);
    };
  }, []);

  useEffect(() => {
    const refreshLeave = () => {
      try {
        setLeaveRequests(readLeaveRequests());
        setLeaveError(null);
      } catch {
        setLeaveRequests([]);
        setLeaveError(
          'Paid leave balance could not be loaded from this browser. Saved leave requests may be invalid or browser storage may be unavailable.'
        );
      } finally {
        setLeaveLoaded(true);
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === LEAVE_REQUESTS_STORAGE_KEY || event.key === null) refreshLeave();
    };
    refreshLeave();
    window.addEventListener('storage', handleStorage);
    window.addEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refreshLeave);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refreshLeave);
    };
  }, []);

  if (!isChairperson) {
    const today = getLocalDateKey();
    const todayRecord = localRecords.find(
      (record) => record.employeeId === currentEmployee.id && record.date === today
    );
    const present = Boolean(todayRecord);
    const leaveStatus = getPaidLeaveStatus(
      currentEmployee.joiningDate,
      currentEmployee.id,
      leaveRequests,
      new Date()
    );
    const formatProfileDate = (value: string | null) =>
      value ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }) : 'Not provided';

    const togglePresent = () => {
      try {
        setEmployeePresent(
          { id: currentEmployee.id, name: currentEmployee.name },
          !present
        );
      } catch {
        setAttendanceError(
          'Your attendance could not be saved in this browser. Check browser storage availability and try again.'
        );
      }
    };
    const checkOut = () => {
      try {
        setEmployeeCheckedOut(currentEmployee.id);
      } catch {
        setAttendanceError(
          'Your check-out could not be saved in this browser. Check browser storage availability and try again.'
        );
      }
    };

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <PageHeader
          title="My Attendance"
          subtitle="Mark your attendance for today."
          icon={Clock}
        />
        {attendanceError && (
          <p id="attendance-storage-error" role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            {attendanceError}
          </p>
        )}
        {leaveError && (
          <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            {leaveError}
          </p>
        )}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-sm font-bold text-white ${currentEmployee.avatarColor}`}>
                {currentEmployee.avatarInitials}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">
                  {currentEmployee.name}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {currentEmployee.permanentId} · {currentEmployee.department}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Joined {formatProfileDate(currentEmployee.joiningDate)}
                </p>
              </div>
            </div>
            <span className={`inline-flex w-fit rounded-full px-3 py-1.5 text-xs font-bold ${
              present
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}>
              {attendanceError || !attendanceLoaded ? 'Unavailable' : present ? 'Present' : 'Not marked'}
            </span>
          </div>

          <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">Paid leave · {leaveStatus.year}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Eligibility date {formatProfileDate(leaveStatus.eligibilityDate)}
                </p>
              </div>
              <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                leaveStatus.isEligible
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
              }`}>
                {leaveStatus.isEligible ? 'Eligible' : leaveStatus.joiningDate ? 'Probation in progress' : 'Joining date missing'}
              </span>
            </div>
            <PaidLeaveBalance status={leaveStatus} loaded={leaveLoaded} error={leaveError} />
          </div>

          <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">Attendance today</p>
                <p className="mt-1 text-xs text-slate-500">
                  {attendanceError
                    ? 'Attendance status is unavailable'
                    : !attendanceLoaded
                    ? 'Loading attendance status…'
                    : present && todayRecord
                    ? `Checked in at ${todayRecord.checkInTime}`
                    : 'No office attendance marked'}
                </p>
              </div>
              {currentEmployee.role === 'STAFF' ? (
                <div className="flex flex-col items-start gap-2 sm:items-end">
                  {todayRecord?.checkOutTime && (
                    <p className="text-[11px] text-slate-500">
                      Working hours: {getWorkingDuration(todayRecord.checkInTime, todayRecord.checkOutTime) || 'Unavailable'}
                    </p>
                  )}
                  {!present ? (
                    <button
                      type="button"
                      aria-describedby={attendanceError ? 'attendance-storage-error' : undefined}
                      disabled={!attendanceLoaded || Boolean(attendanceError)}
                      onClick={togglePresent}
                      className="rounded-xl bg-violet-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Check in
                    </button>
                  ) : todayRecord?.checkOutTime ? (
                    <span className="rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                      Checked out
                    </span>
                  ) : (
                    <button
                      type="button"
                      aria-describedby={attendanceError ? 'attendance-storage-error' : undefined}
                      disabled={!attendanceLoaded || Boolean(attendanceError)}
                      onClick={checkOut}
                      className="rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Check out
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  role="switch"
                  aria-checked={present}
                  aria-label="Mark my office attendance for today"
                  aria-describedby={attendanceError ? 'attendance-storage-error' : undefined}
                  disabled={!attendanceLoaded || Boolean(attendanceError)}
                  onClick={togglePresent}
                  className="flex items-center gap-3 self-start text-sm font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-200"
                >
                  <span
                    aria-hidden="true"
                    className={`relative h-6 w-11 rounded-full transition-colors ${
                      present ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  >
                    <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      present ? 'left-6' : 'left-1'
                    }`} />
                  </span>
                  {attendanceError || !attendanceLoaded
                    ? 'Attendance unavailable'
                    : present
                    ? 'Turn off'
                    : 'Mark Present'}
                </button>
              )}
            </div>
          </div>
          <p className="mt-4 text-[11px] leading-5 text-slate-500 dark:text-slate-400">
            Prototype only: this self-marked attendance is saved in this browser and is not identity-verified.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workforce Attendance & Check-In"
        subtitle={`Today's self-marked attendance across the workforce · ${getLocalDateKey()}`}
        icon={Clock}
      />

      {attendanceError ? (
        <p id="attendance-storage-error" role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          {attendanceError}
        </p>
      ) : !attendanceLoaded ? (
        <p role="status" className="text-sm text-slate-500">Loading attendance data…</p>
      ) : (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase text-slate-500">
            <tr>
              <th className="py-3 px-4">Employee</th>
              <th className="py-3 px-4">Department</th>
              <th className="py-3 px-4">Check-In</th>
              <th className="py-3 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {employees.map((e) => {
              const record = localRecords.find(
                (item) => item.employeeId === e.id && item.date === getLocalDateKey()
              );
              return (
                <tr key={e.id}>
                  <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                    {e.name} {e.id === currentEmployee.id && <span className="text-blue-600">(You)</span>}
                  </td>
                  <td className="py-3 px-4">{e.department}</td>
                  <td className="py-3 px-4 font-mono text-slate-500">
                    {record?.checkInTime || '—'}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      label={record ? 'Present' : 'Not marked'}
                      variant={record ? 'success' : 'default'}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}
