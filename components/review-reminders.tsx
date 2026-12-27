'use client';

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { fetchTaskRecord } from '@/lib/db';
import { isOpenMatter } from '@/lib/open-matter';
import { createReviewReminders, reviewTime, watching, type ReminderPhase, type ReviewReceipt } from '@/lib/review-reminders';
import { useMissionControl } from '@/lib/store';
import type { Task } from '@/lib/types';

type Context = {
  receipts: ReviewReceipt[];
  enable: (task: Task) => void;
  disable: (id: string) => void;
};
const ReviewContext = createContext<Context | null>(null);
const emptyIds: readonly string[] = [];

export function ReviewReminders({ children, pendingTaskIds = emptyIds }: {
  children: ReactNode; pendingTaskIds?: readonly string[];
}) {
  const { tasks, matters, taskSaves } = useMissionControl();
  const session = useRef<ReturnType<typeof createReviewReminders>>();
  const [receipts, setReceipts] = useState<ReviewReceipt[]>([]);

  useEffect(() => {
    const controller = createReviewReminders({
      api: window.isSecureContext ? window.Notification : undefined,
      online: () => navigator.onLine !== false,
      read: fetchTaskRecord,
      changed: setReceipts,
    });
    session.current = controller;
    return () => { controller.dispose(); session.current = undefined; };
  }, []);

  useEffect(() => {
    const open = new Set(matters.filter(isOpenMatter).map(matter => matter.id));
    const busy = new Set([...pendingTaskIds, ...Object.keys(taskSaves.updates), ...taskSaves.recovery.map(r => r.id)]);
    session.current?.sync(tasks.filter(task => open.has(task.matterId)), busy);
  }, [tasks, matters, taskSaves, pendingTaskIds]);

  useEffect(() => {
    if (!receipts.some(r => watching(r.state))) return;
    const check = () => { void session.current?.tick(); };
    // A wake event and a timer can arrive together. The controller
    // takes ownership of a single check before querying the saved task.
    const timer = window.setInterval(check, 10_000);
    const delay = Math.min(...receipts.filter(r => r.state === 'armed').map(r => r.at)) - Date.now();
    const exact = delay < 2_147_483_647 ? window.setTimeout(check, Math.max(0, delay)) : undefined;
    const events = ['focus', 'online', 'offline'];
    for (const name of events) window.addEventListener(name, check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(exact);
      for (const name of events) window.removeEventListener(name, check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [receipts]);

  return <ReviewContext.Provider value={{
    receipts, enable: task => { void session.current?.enable(task); }, disable: id => session.current?.disable(id),
  }}>{children}</ReviewContext.Provider>;
}

const status: Record<ReminderPhase, string> = {
  asking: 'Waiting for notification permission.',
  armed: 'On for this tab',
  offline: 'Offline. Reconnect before the reminder time.',
  waiting: 'Waiting for the task change to be verified.',
  checking: 'Checking the saved task before notifying you.',
  pending: 'Waiting for the browser to confirm display.',
  delivered: 'Browser confirmed display',
  unverified: 'Delivery unverified. Check the task and calendar directly.',
  failed: 'Notification failed. Check the task and your browser settings.',
  blocked: 'Notifications blocked. Check site permissions.',
  dismissed: 'Notification permission was not granted.',
  unsupported: 'Browser notifications are unavailable on this device.',
  expired: 'The reminder time passed. No alert was sent.',
  changed: 'The task changed or is unavailable. Check the saved task before enabling again.',
};

function Clock({ instant }: { instant: number }) {
  const date = new Date(instant);
  return <time dateTime={date.toISOString()}>{date.toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  })}</time>;
}

function Receipt({ entry }: { entry: ReviewReceipt }) {
  return <div role="status" className="review-receipt">
    <strong>{status[entry.state]}</strong>
    {' · '}<Clock instant={entry.shown ?? entry.at}/>
  </div>;
}

const limits = 'Keep this tab open and signed in. Reloading ends reminders. Each alert expires after one minute. Browser delivery can fail. Verify your calendar separately.';

export function ReviewReminder({ task }: { task: Task }) {
  const context = useContext(ReviewContext);
  const help = useId();
  if (!context) return null;
  const timing = reviewTime(task.due);
  const entry = context.receipts.find(r => r.id === task.id);
  const active = entry && watching(entry.state);
  const future = timing && timing.at > Date.now() && task.status !== 'done';
  return <div className="review-reminder" data-task-id={task.id} data-state={entry?.state || 'off'}>
    {entry && <Receipt entry={entry}/>}
    {!active && future && <div>One day before · <Clock instant={timing.at}/></div>}
    {!active && !future && !entry && <div>{timing ? 'Reminder time has passed or this task is complete.'
      : 'Check the task date and local time. A one-day reminder is unavailable.'}</div>}
    {active ? <button type="button" onClick={() => context.disable(task.id)}>Turn off review reminder</button>
      : future && <button type="button" aria-describedby={help} onClick={() => context.enable(task)}>Remind me one day before</button>}
    {(active || future) && <small id={help}>Generic notification only. {limits}</small>}
  </div>;
}

export function ReminderStatus() {
  const context = useContext(ReviewContext);
  const { tasks, matters } = useMissionControl();
  if (!context?.receipts.length) return null;
  return <section className="review-reminder-status" aria-label="Review reminders">
    <h3>Review reminders</h3>
    {context.receipts.map(entry => {
      const task = tasks.find(item => item.id === entry.id);
      const matter = task && matters.find(item => item.id === task.matterId);
      return <div className="review-reminder-row" key={entry.id} data-task-id={entry.id} data-state={entry.state}>
        <div>
          <b>{matter && task ? matter.client + ' · ' + task.title : 'Review task'}</b>
          <Receipt entry={entry}/>
        </div>
        {watching(entry.state) && <button type="button" onClick={() => context.disable(entry.id)}>Turn off review reminder</button>}
      </div>;
    })}
    <small>{limits}</small>
  </section>;
}
