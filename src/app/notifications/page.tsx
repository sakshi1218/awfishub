'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';

export default function NotificationsPage() {
  const { currentEmployee, notifications, markNotificationRead, markAllNotificationsRead } = useApp();
  const [cat, setCat] = useState('ALL');
  const isStaff = currentEmployee.role === 'STAFF';

  const userNotifications = notifications.filter(
    (notification) =>
      (!notification.userId || notification.userId === currentEmployee.id) &&
      !(isStaff && notification.category === 'Finance')
  );
  const filtered = userNotifications.filter((n) => cat === 'ALL' || n.category === cat);
  const unread = userNotifications.filter((n) => !n.isRead).length;
  const categories = ['ALL', 'Task Assignment', 'Task Transfer', 'Approval', 'Follow-up', 'Finance', 'Asset']
    .filter((category) => !isStaff || category !== 'Finance');

  return (
    <div className="notifications-workspace space-y-6">
      <PageHeader
        title={isStaff ? 'My Notifications' : 'Notification Center'}
        subtitle={isStaff ? 'Updates for your employee workspace.' : 'Task assignments, transfers, approvals, follow-up reminders, asset returns, and recurring bill alerts.'}
        icon={Bell}
        badge={`${unread} Unread`}
        actions={
          <button onClick={() => markAllNotificationsRead(isStaff ? currentEmployee.id : undefined)} className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold flex items-center gap-2 transition hover:bg-primary-hover">
            <CheckCheck className="w-4 h-4" /> Mark All Read
          </button>
        }
      />

      <div className="flex flex-wrap gap-2">
        {categories.map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
              cat === c
                ? 'bg-primary text-primary-foreground'
                : 'bg-card border border-border text-muted-foreground hover:bg-muted'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((n) => (
          <div
            key={n.id}
            onClick={() => markNotificationRead(n.id)}
            className={`cursor-pointer p-5 rounded-2xl border transition-colors flex flex-wrap justify-between items-center gap-4 text-sm ${
              n.isRead
                ? 'bg-card border-border'
                : 'bg-card border-border border-l-4 border-l-primary shadow-sm'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${n.isRead ? 'bg-muted text-muted-foreground' : 'bg-accent text-[#526c1f] dark:text-primary'}`}>
                  {n.category}
                </span>
                <span className="font-semibold text-foreground">{n.title}</span>
              </div>
              <p className="mt-1 text-muted-foreground">{n.message}</p>
              <span className="mt-1 block text-xs text-muted-foreground">{n.timestamp}</span>
            </div>
            <Link href={n.targetUrl} className="px-4 py-2.5 rounded-lg bg-muted font-semibold text-[#526c1f] transition hover:bg-accent dark:text-primary">
              Open →
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}
