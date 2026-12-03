'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { Bot, Minimize2, Send, Sparkles, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { MOCK_EMPLOYEE_MEETINGS } from '@/data/mock/employeeWorkspace';
import { getLocalDateKey, readOfficeAttendanceRecords } from '@/lib/attendance';
import { getPaidLeaveStatus, readLeaveRequests } from '@/lib/leave';

type Message = {
  id: number;
  role: 'assistant' | 'user';
  content: string;
};

const suggestedQuestions = [
  'What tasks are due today?',
  'Show my pending tasks.',
  'How many leaves do I have?',
  'What meetings do I have today?',
];

export default function EmployeeMintAssistant() {
  const { currentEmployee, tasks } = useApp();
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<Message[]>([
    { id: 0, role: 'assistant', content: `Hi ${currentEmployee.name.split(' ')[0]}! I’m Mint, your demo workplace assistant. Ask me about your tasks, leave, meetings, or attendance.` },
  ]);
  const nextMessageId = useRef(1);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const isTyping = target instanceof HTMLElement
        && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (event.key === '/' && !event.repeat && !isTyping) {
        event.preventDefault();
        setIsOpen(true);
      }
      if (event.key === 'Escape') setIsOpen(false);
    };

    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const getResponse = (question: string) => {
    const normalized = question.toLowerCase();
    const employeeTasks = tasks.filter((task) => task.assignedToId === currentEmployee.id);
    const pendingTasks = employeeTasks.filter((task) => task.status !== 'Approved');
    const today = getLocalDateKey();

    if (normalized.includes('leave')) {
      try {
        const leaveStatus = getPaidLeaveStatus(
          currentEmployee.joiningDate,
          currentEmployee.id,
          readLeaveRequests()
        );
        return `You have ${leaveStatus.remainingDays} paid leave days available, with ${leaveStatus.pendingPaidDays} paid day${leaveStatus.pendingPaidDays === 1 ? '' : 's'} pending.`;
      } catch {
        return 'I couldn’t read your leave summary from this browser session. Please open My Leave to check the latest information.';
      }
    }

    if (normalized.includes('attendance') || normalized.includes('check in') || normalized.includes('check-in')) {
      try {
        const records = readOfficeAttendanceRecords().filter((record) => record.employeeId === currentEmployee.id);
        const startOfWeek = new Date();
        startOfWeek.setDate(startOfWeek.getDate() - ((startOfWeek.getDay() + 6) % 7));
        const startKey = getLocalDateKey(startOfWeek);
        const presentDays = records.filter((record) => record.date >= startKey && record.date <= today).length;
        const todayRecord = records.find((record) => record.date === today);
        return `You have ${presentDays} attendance day${presentDays === 1 ? '' : 's'} recorded this week. Today’s status is ${todayRecord ? todayRecord.checkOutTime ? 'checked out' : 'checked in' : 'not checked in'}.`;
      } catch {
        return 'I couldn’t read your attendance summary from this browser session. Please open My Attendance to check the latest information.';
      }
    }

    if (normalized.includes('meeting') || normalized.includes('calendar')) {
      const meetingsToday = MOCK_EMPLOYEE_MEETINGS
        .filter((meeting) => meeting.attendeeIds.includes(currentEmployee.id) && meeting.startsAt.slice(0, 10) === today);
      return meetingsToday.length
        ? `You have ${meetingsToday.length} meeting${meetingsToday.length === 1 ? '' : 's'} today: ${meetingsToday.map((meeting) => `${meeting.title} at ${meeting.time}`).join('; ')}.`
        : 'You have no meetings scheduled for today.';
    }

    if (normalized.includes('due today') || normalized.includes('due today?')) {
      const dueToday = pendingTasks.filter((task) => task.dueDate === today);
      return dueToday.length
        ? `You have ${dueToday.length} task${dueToday.length === 1 ? '' : 's'} due today: ${dueToday.map((task) => task.title).join('; ')}.`
        : 'You have no pending tasks due today.';
    }

    if (normalized.includes('deadline') || normalized.includes('due')) {
      const upcoming = pendingTasks
        .filter((task) => task.dueDate >= today)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 3);
      return upcoming.length
        ? `Your next deadlines are: ${upcoming.map((task) => `${task.title} (${task.dueDate})`).join('; ')}.`
        : 'You have no upcoming task deadlines.';
    }

    if (normalized.includes('task') || normalized.includes('work')) {
      return pendingTasks.length
        ? `You have ${pendingTasks.length} pending task${pendingTasks.length === 1 ? '' : 's'}: ${pendingTasks.slice(0, 4).map((task) => task.title).join('; ')}.`
        : 'You have no pending tasks. Nice work!';
    }

    return 'I can help with your pending tasks, due dates, leave balance, today’s meetings, and weekly attendance. Try one of the suggested questions.';
  };

  const sendMessage = (content: string) => {
    const question = content.trim();
    if (!question) return;

    const userMessage: Message = { id: nextMessageId.current++, role: 'user', content: question };
    const assistantMessage: Message = {
      id: nextMessageId.current++,
      role: 'assistant',
      content: getResponse(question),
    };
    setMessages((current) => [...current, userMessage, assistantMessage]);
    setDraft('');
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    sendMessage(draft);
  };

  return (
    <>
      {isOpen && (
        <section
          aria-label="Mint employee assistant"
          className="fixed bottom-20 right-4 z-50 flex h-[min(34rem,calc(100vh-7rem))] w-[min(23rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/20 dark:border-slate-700 dark:bg-slate-900 sm:bottom-24 sm:right-6"
        >
          <header className="flex items-center justify-between bg-gradient-to-r from-violet-700 to-blue-700 px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/15"><Bot className="h-5 w-5" /></span>
              <div>
                <h2 className="text-sm font-bold">Mint</h2>
                <p className="text-[10px] text-violet-100">Demo employee assistant</p>
              </div>
            </div>
            <button type="button" onClick={() => setIsOpen(false)} aria-label="Close Mint assistant" className="rounded-lg p-2 transition hover:bg-white/15">
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {messages.map((message) => (
              <div key={message.id} className={`max-w-[90%] rounded-2xl px-3 py-2.5 text-xs leading-5 ${
                message.role === 'user'
                  ? 'ml-auto rounded-br-md bg-violet-700 text-white'
                  : 'rounded-bl-md bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}>
                {message.content}
              </div>
            ))}
            {messages.length === 1 && (
              <div className="space-y-2 pt-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Suggested questions</p>
                {suggestedQuestions.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => sendMessage(question)}
                    className="block w-full rounded-xl border border-slate-200 px-3 py-2 text-left text-[11px] font-medium text-slate-600 transition hover:border-violet-300 hover:bg-violet-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-violet-950/30"
                  >
                    {question}
                  </button>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-slate-100 p-3 dark:border-slate-800">
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ask Mint something..."
              aria-label="Message Mint"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-violet-950"
            />
            <button type="submit" disabled={!draft.trim()} aria-label="Send message" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-violet-700 text-white transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50">
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-label={isOpen ? 'Minimize Mint assistant' : 'Open Mint assistant'}
        aria-expanded={isOpen}
        className="fixed bottom-4 right-4 z-50 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-violet-600 to-blue-600 text-white shadow-lg shadow-violet-800/30 transition hover:scale-105 focus:outline-none focus:ring-4 focus:ring-violet-200 dark:focus:ring-violet-900 sm:bottom-6 sm:right-6"
      >
        {isOpen ? <Minimize2 className="h-5 w-5" /> : <Sparkles className="h-6 w-6" />}
      </button>
    </>
  );
}
