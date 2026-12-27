'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { localDay } from './calendar-day';
import { touchLabels, touchText, isOpenMatter, type TouchKind } from './daily-brief';
import { useAttorneyView } from '@/components/auth-gate';
import { saveTouch, fetchAppSettings, createContactRecord, createEventRecord, createMatterNoteRecord, createMatterRecord, createMoneyItemRecord, createTaskRecord, createWaitingItemRecord, deleteEventRecord, deleteMatterNoteRecord, deleteMoneyItemRecord, deleteTaskRecord, deleteWaitingItemRecord, fetchActivity, fetchContacts, fetchEvents, fetchMatterMilestones, fetchMatters, fetchMoneyItems, fetchTasks, fetchTaskRecord, fetchWaitingItems, updateEventRecord, updateMatterRecord, updateMoneyItemRecord, updateTaskRecord, updateWaitingItemRecord, upsertAppSetting, upsertMatterMilestoneRecord } from '@/lib/db';
import { defaultThresholds, KPIThresholds } from '@/lib/settings';
import { ActivityItem, Contact, EventItem, Matter, MatterMilestone, MoneyItem, Task, TaskStatus, WaitingItem } from '@/lib/types';
import type { SaveStatus } from '@/components/save-status';
import { supabase } from '@/lib/supabase';
import { TaskSaves, initialTaskSaveView, type TaskSaveView } from '@/lib/task-saves';

interface MissionControlContextValue {
  matters: Matter[];
  contacts: Contact[];
  tasks: Task[];
  waitingOn: WaitingItem[];
  events: EventItem[];
  money: MoneyItem[];
  activity: ActivityItem[];
  milestones: MatterMilestone[];
  thresholds: KPIThresholds;
  setThresholds: (thresholds: KPIThresholds) => void;
  selectedMatterId: string;
  setSelectedMatterId: (matterId: string) => void;
  updateMatter: (matterId: string, updates: Partial<Matter>) => Promise<void>;
  updateMatterMilestone: (matterId: string, updates: Partial<MatterMilestone>) => Promise<void>;
  updateTaskStatus: (taskId: string, status: TaskStatus) => Promise<void>;
  createTask: (task: Omit<Task, 'id'>, source: 'matter' | 'queue' | 'brief') => Promise<boolean>;
  taskSaves: TaskSaveView;
  recoverTaskSave: (id: string) => Promise<boolean>;
  createMatter: (input: {
    title: string;
    client: string;
    stage: Matter['stage'];
    priority: Matter['priority'];
    status: string;
    owner: string;
    nextAction: string;
    blocker?: string;
    projectedValue?: string;
    incidentDate?: string;
    statute?: string;
    claimNumber?: string;
    adjusterName?: string;
    adjusterPhone?: string;
  }) => Promise<boolean>;
  createContact: (input: { matterId: string; name: string; role: Contact['role']; phone?: string; email?: string }) => Promise<void>;
  createWaitingItem: (input: { matterId: string; subject: string; waitingOn: string; age?: string; next?: string }) => Promise<void>;
  createActivity: (input: { matterId: string; type: ActivityItem['type']; summary: string }) => Promise<boolean>;
  createMoneyItem: (input: { matterId: string; status: string; amount?: string; next?: string }) => Promise<void>;
  createMatterNote: (input: { matterId: string; body: string }) => Promise<void>;
  createEvent: (input: { matterId?: string; title: string; kind: string; startsAt?: string }) => Promise<boolean>;
  deleteTask: (taskId: string) => Promise<void>;
  deleteEvent: (eventId: string) => Promise<void>;
  deleteWaitingItem: (waitingItemId: string) => Promise<void>;
  deleteMoneyItem: (moneyItemId: string) => Promise<void>;
  deleteMatterNote: (noteId: string) => Promise<void>;
  updateEvent: (eventId: string, input: { title: string; kind: string; startsAt?: string }) => Promise<boolean>;
  updateWaitingItem: (waitingItemId: string, input: { subject: string; waitingOn: string; age?: string; next?: string }) => Promise<void>;
  updateMoneyItem: (moneyItemId: string, input: { status: string; amount?: string; next?: string }) => Promise<void>;
  hydrated: boolean;
  recordTouch: (matterId: string, kind: TouchKind, day: string) => Promise<boolean>;
  touchState: 'idle' | 'saving' | 'unconfirmed';
  saveStatus: SaveStatus;
}

const MissionControlContext = createContext<MissionControlContextValue | null>(null);

function formatCurrency(value?: string) {
  const clean = value?.replace(/[$,]/g, '').trim();
  if (!clean || !Number.isFinite(Number(clean))) return '';
  return new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',minimumFractionDigits:Number.isInteger(Number(clean)) ? 0 : 2,maximumFractionDigits:2}).format(Number(clean));
}

function formatEventTime(startsAt?: string) {
  if (!startsAt) return '';
  return new Date(startsAt).toLocaleString([], { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function sortEventsByStart(events: EventItem[]) {
  return events.slice().sort((a, b) => {
    const av = a.startsAt ? new Date(a.startsAt).getTime() : Number.MAX_SAFE_INTEGER;
    const bv = b.startsAt ? new Date(b.startsAt).getTime() : Number.MAX_SAFE_INTEGER;
    return av - bv;
  });
}

export function MissionControlProvider({ children }: { children: React.ReactNode }) {
  const isAttorney = useAttorneyView();
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [touchState, setTouchState] = useState<'idle' | 'saving' | 'unconfirmed'>('idle');
  const touchBusy = useRef(false);
  const touchVersion = useRef(0);
  const [matters, setMatters] = useState<Matter[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [waitingOn, setWaitingOn] = useState<WaitingItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [money, setMoney] = useState<MoneyItem[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [milestones, setMilestones] = useState<MatterMilestone[]>([]);
  const [thresholds, setThresholdsState] = useState<KPIThresholds>(defaultThresholds);
  const [selectedMatterId, setSelectedMatterId] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ type: 'idle' });
  const [taskSaves, setTaskSaves] = useState<TaskSaveView>(initialTaskSaveView);
  const taskController = useRef<TaskSaves | null>(null);
  const taskRows = useRef(tasks);
  const taskReadGeneration = useRef(0);
  taskRows.current = tasks;

  const pulseStatus = useCallback((status: SaveStatus) => {
    setSaveStatus(status);
    if (status.type === 'success' || status.type === 'error') {
      window.setTimeout(() => setSaveStatus({ type: 'idle' }), 2500);
    }
  }, []);

  useEffect(() => {
    const controller = new TaskSaves({
      identity: async () => {
        const { data, error } = await supabase.auth.getSession();
        const id = data.session?.user.id;
        const project = process.env.NEXT_PUBLIC_SUPABASE_URL;
        if (error || typeof id !== 'string' || !id || !project) throw new Error('Task session unavailable.');
        // Namespace only. This is not an authorization check; RLS is unchanged.
        return `mc-task-save-v1:${project}:${id}`;
      },
      storage: () => window.sessionStorage,
      create: createTaskRecord,
      update: (before, status) => updateTaskRecord(before.id, status, before),
      read: fetchTaskRecord,
      onTask: (saved) => {
        taskReadGeneration.current += 1;
        taskRows.current = taskRows.current.some(task => task.id === saved.id) ? taskRows.current.map(task => task.id === saved.id ? saved : task) : [saved, ...taskRows.current];
        setTasks(current => current.some(task => task.id === saved.id) ? current.map(task => task.id === saved.id ? saved : task) : [saved, ...current]);
      },
      onView: setTaskSaves,
      onStatus: pulseStatus,
    });
    taskController.current = controller;
    void controller.initialize();
    return () => { controller.stop(); if (taskController.current === controller) taskController.current = null; };
  }, [pulseStatus]);

  const refreshData = useCallback(async () => {
    const taskGeneration = taskReadGeneration.current;
    const version = touchVersion.current;
    const [mattersData, contactsData, tasksData, waitingData, eventsData, moneyData, activityData, milestoneData, appSettings] = await Promise.all([
      fetchMatters(), fetchContacts(), fetchTasks(), fetchWaitingItems(), fetchEvents(), fetchMoneyItems(), fetchActivity(), fetchMatterMilestones(), fetchAppSettings(),
    ]);
    setMatters(mattersData);
    setSelectedMatterId((current) => {
      if (current && mattersData.some((matter) => matter.id === current)) return current;
      return mattersData[0]?.id ?? '';
    });
    setContacts(contactsData);
    if (taskGeneration === taskReadGeneration.current) setTasks(tasksData);
    setWaitingOn(waitingData);
    setEvents(sortEventsByStart(eventsData));
    setMoney(moneyData);
    if (version === touchVersion.current) setActivity(activityData);
    setMilestones(milestoneData);
    const thresholdSetting = appSettings.find((row: { key: string; value: KPIThresholds }) => row.key === 'kpi_thresholds');
    if (thresholdSetting?.value) setThresholdsState({ ...defaultThresholds, ...thresholdSetting.value });
  }, []);

  useEffect(() => {
    let active = true;
    async function hydrate() {
      try {
        if (!active) return;
        await refreshData();
        if (active) setHydrated(true);
      } catch (error) {
        if (active) pulseStatus({ type: 'error', message: error instanceof Error ? error.message : 'Mission Control failed to load.' });
        if (active) setLoadFailed(true);
      }
    }
    hydrate();
    return () => { active = false; };
  }, [pulseStatus, refreshData, loadAttempt]);

  // A failed optimistic edit followed by a failed read leaves the queue unreliable.
  const reloadAfterFailure = useCallback(async () => {
    try {
      await refreshData();
    } catch {
      setLoadFailed(true);
      setHydrated(false);
    }
  }, [refreshData]);

  const setThresholds = useCallback((thresholds: KPIThresholds) => {
    setThresholdsState(thresholds);
    pulseStatus({ type: 'saving', message: 'Saving threshold settings…' });
    void upsertAppSetting('kpi_thresholds', thresholds)
      .then(() => pulseStatus({ type: 'success', message: 'Threshold settings saved.' }))
      .catch(() => pulseStatus({ type: 'error', message: 'Threshold settings failed to save.' }));
  }, [pulseStatus]);

  const value = useMemo<MissionControlContextValue>(() => ({
    matters, contacts, tasks, waitingOn, events, money, activity, milestones, thresholds, setThresholds, selectedMatterId, setSelectedMatterId, hydrated, saveStatus, taskSaves,
    touchState,
    recordTouch: async (matterId, kind, day) => {
      if (!isAttorney || touchBusy.current || !Object.hasOwn(touchLabels, kind) ||
          !matters.some(m => m.id === matterId && isOpenMatter(m)) ||
          !day || localDay(day) !== day || day > localDay(new Date())!) return false;
      const summary = touchText(kind, day);
      if (activity.some(a => a.matterId === matterId && a.type === 'note' && a.summary === summary)) return false;
      touchBusy.current = true;
      setTouchState('saving');
      try {
        const saved = await saveTouch(matterId, summary);
        touchVersion.current++;
        setActivity(current => [saved, ...current.filter(item => item.id !== saved.id)]);
        setTouchState('idle');
        touchBusy.current = false;
        return true;
      } catch {
        // A lost response is ambiguous. Do not retry on the user's behalf.
        setTouchState('unconfirmed');
        return false;
      }
    },
    recoverTaskSave: async (id) => {
      const controller = taskController.current;
      if (!controller) return false;
      if (!taskSaves.ready) await controller.initialize();
      if (id && !taskSaves.busy) taskReadGeneration.current += 1;
      return id ? controller.recover(id) : false;
    },
    updateMatter: async (matterId, updates) => {
      setMatters((current) => current.map((matter) => (matter.id === matterId ? { ...matter, ...updates } : matter)));
      pulseStatus({ type: 'saving', message: 'Saving matter changes…' });
      try {
        await updateMatterRecord(matterId, updates);
        pulseStatus({ type: 'success', message: 'Matter changes saved.' });
      } catch {
        void reloadAfterFailure();
        pulseStatus({ type: 'error', message: 'Matter changes failed to save.' });
      }
    },
    updateMatterMilestone: async (matterId, updates) => {
      // Date inputs send undefined when cleared. Preserve that intent as an
      // empty value so the database layer writes NULL instead of retaining the
      // prior milestone date.
      const normalizedUpdates = Object.fromEntries(
        Object.entries(updates).map(([key, value]) => [key, value === undefined ? '' : value]),
      ) as Partial<MatterMilestone>;
      setMilestones((current) => {
        const existing = current.find((m) => m.matterId === matterId);
        if (existing) return current.map((m) => m.matterId === matterId ? { ...m, ...normalizedUpdates } : m);
        return [...current, { matterId, ...normalizedUpdates }];
      });
      pulseStatus({ type: 'saving', message: 'Saving milestone…' });
      try {
        await upsertMatterMilestoneRecord(matterId, normalizedUpdates);
        pulseStatus({ type: 'success', message: 'Milestone saved.' });
      } catch {
        void reloadAfterFailure();
        pulseStatus({ type: 'error', message: 'Milestone failed to save.' });
      }
    },
    updateTaskStatus: async (taskId, status) => {
      const task = taskRows.current.find(row => row.id === taskId);
      if (!task || task.status === status || !taskController.current || taskController.current.blocked(taskId)) return;
      taskReadGeneration.current += 1;
      await taskController.current.update(task, status);
    },
    createTask: async (task, source) => {
      if (!taskController.current || taskController.current.blocked()) return false;
      taskReadGeneration.current += 1;
      return taskController.current.create(task, source);
    },
    createMatter: async (input) => {
      const optimisticId = `matter-${crypto.randomUUID()}`;
      const optimisticMatter: Matter = {
        id: optimisticId, title: input.title, client: input.client, stage: input.stage, priority: input.priority, status: input.status,
        owner: input.owner, lastActivity: 'Matter created in Mission Control', nextAction: input.nextAction, blocker: input.blocker,
        claimNumber: input.claimNumber, adjusterName: input.adjusterName, adjusterPhone: input.adjusterPhone,
        value: formatCurrency(input.projectedValue), incidentDate: input.incidentDate || '', statute: input.statute || '', sourceType: undefined, sourceDetail: undefined, campaign: undefined, archived: false, archivedAt: undefined, createdAt: new Date().toISOString(), notes: [],
      };
      pulseStatus({ type: 'saving', message: 'Creating matter…' });
      try {
        const data = await createMatterRecord(input);
        if(!data?.id)throw new Error('No saved matter ID');
        const saved = { ...optimisticMatter, id:data.id, createdAt:new Date().toISOString() };
        setMatters(current=>[saved,...current.filter(m=>m.id!==data.id)]);
        pulseStatus({ type: 'success', message: 'Matter created.' });
        return true;
      } catch {
        void reloadAfterFailure();
        pulseStatus({ type: 'error', message: 'Matter creation was not confirmed.' });
        return false;
      }
    },
    createContact: async (input) => {
      pulseStatus({ type:'saving', message:'Saving contact…' });
      try {
        const id=await createContactRecord(input);
        setContacts(current=>[{...input,id},...current.filter(c=>c.id!==id)]);
        pulseStatus({ type:'success', message:'Contact saved.' });
      } catch { void reloadAfterFailure(); pulseStatus({type:'error',message:'Contact save unconfirmed. Check the matter.'}); }
    },
    createWaitingItem: async (input) => {
      pulseStatus({type:'saving',message:'Saving waiting item…'});
      try {
        const id=await createWaitingItemRecord(input);
        setWaitingOn(current=>[{...input,id,age:input.age||'',next:input.next||''},...current.filter(r=>r.id!==id)]);
        pulseStatus({type:'success',message:'Waiting item saved.'});
      } catch { void reloadAfterFailure(); pulseStatus({type:'error',message:'Waiting item unconfirmed. Check the matter.'}); }
    },
    createActivity: async (input) => {
      if(!input.summary.trim() || !matters.some(m=>m.id===input.matterId) || touchBusy.current) return false;
      touchBusy.current=true;
      setTouchState('saving');
      pulseStatus({type:'saving',message:'Saving activity…'});
      try {
        const saved=await saveTouch(input.matterId,input.summary,input.type);
        touchVersion.current++;
        setActivity(current=>[saved,...current.filter(row=>row.id!==saved.id)]);
        pulseStatus({type:'success',message:'Activity saved.'});
        touchBusy.current=false;
        setTouchState('idle');
        return true;
      } catch {
        setTouchState('unconfirmed');
        pulseStatus({type:'error',message:'Activity save unconfirmed. Reload and verify the history.'});
        return false;
      }
    },
    createMoneyItem: async (input) => {
      pulseStatus({type:'saving',message:'Saving money item…'});
      try {
        const id=await createMoneyItemRecord(input);
        setMoney(current=>[{...input,id,amount:formatCurrency(input.amount),next:input.next||''},...current.filter(item=>item.id!==id)]);
        pulseStatus({type:'success',message:'Money item saved.'});
      } catch { void reloadAfterFailure(); pulseStatus({type:'error',message:'Money entry unconfirmed. Check the matter.'}); }
    },
    createMatterNote: async (input) => {
      const optimisticNote = { id: `note-${crypto.randomUUID()}`, matterId: input.matterId, body: input.body, createdAt: new Date().toISOString() };
      setMatters((current) => current.map((matter) => matter.id === input.matterId ? { ...matter, notes: [optimisticNote, ...matter.notes] } : matter));
      pulseStatus({ type: 'saving', message: 'Saving note…' });
      try {
        const savedNote = await createMatterNoteRecord(input);
        setMatters((current) => current.map((matter) => matter.id === input.matterId ? { ...matter, notes: matter.notes.map((note) => note.id === optimisticNote.id ? savedNote : note) } : matter));
        pulseStatus({ type: 'success', message: 'Note saved.' });
      } catch {
        setMatters((current) => current.map((matter) => matter.id === input.matterId ? { ...matter, notes: matter.notes.filter((note) => note.id !== optimisticNote.id) } : matter));
        pulseStatus({ type: 'error', message: 'Note failed to save.' });
      }
    },
    createEvent: async (input) => {
      pulseStatus({type:'saving',message:'Saving event…'});
      try {
        const id=await createEventRecord(input);
        const event:EventItem={id,matterId:input.matterId,title:input.title,type:input.kind,time:formatEventTime(input.startsAt),startsAt:input.startsAt};
        setEvents(current=>sortEventsByStart([event,...current.filter(e=>e.id!==id)]));
        pulseStatus({type:'success',message:'Event saved.'});
        return true;
      } catch { void reloadAfterFailure(); pulseStatus({type:'error',message:'Event unconfirmed. Check the calendar.'}); return false; }
    },
    deleteTask: async (taskId) => {
      if (!taskController.current || taskController.current.blocked(taskId)) return;
      setTasks((current) => current.filter((task) => task.id !== taskId));
      pulseStatus({ type: 'saving', message: 'Deleting task…' });
      try { await deleteTaskRecord(taskId); pulseStatus({ type: 'success', message: 'Task deleted.' }); } catch { void reloadAfterFailure(); pulseStatus({ type: 'error', message: 'Task failed to delete.' }); }
    },
    deleteEvent: async (eventId) => {
      setEvents((current) => current.filter((event) => event.id !== eventId));
      pulseStatus({ type: 'saving', message: 'Deleting event…' });
      try { await deleteEventRecord(eventId); pulseStatus({ type: 'success', message: 'Event deleted.' }); } catch { void reloadAfterFailure(); pulseStatus({ type: 'error', message: 'Event failed to delete.' }); }
    },
    deleteWaitingItem: async (waitingItemId) => {
      setWaitingOn((current) => current.filter((item) => item.id !== waitingItemId));
      pulseStatus({ type: 'saving', message: 'Deleting waiting item…' });
      try { await deleteWaitingItemRecord(waitingItemId); pulseStatus({ type: 'success', message: 'Waiting item deleted.' }); } catch { void reloadAfterFailure(); pulseStatus({ type: 'error', message: 'Waiting item failed to delete.' }); }
    },
    deleteMoneyItem: async (moneyItemId) => {
      setMoney((current) => current.filter((item) => item.id !== moneyItemId));
      pulseStatus({ type: 'saving', message: 'Deleting money item…' });
      try { await deleteMoneyItemRecord(moneyItemId); pulseStatus({ type: 'success', message: 'Money item deleted.' }); } catch { void reloadAfterFailure(); pulseStatus({ type: 'error', message: 'Money item failed to delete.' }); }
    },
    deleteMatterNote: async (noteId) => {
      const existingMatter = matters.find((matter) => matter.notes.some((note) => note.id === noteId));
      const existingNote = existingMatter?.notes.find((note) => note.id === noteId);
      setMatters((current) => current.map((matter) => ({ ...matter, notes: matter.notes.filter((note) => note.id !== noteId) })));
      pulseStatus({ type: 'saving', message: 'Deleting note…' });
      try {
        await deleteMatterNoteRecord(noteId);
        pulseStatus({ type: 'success', message: 'Note deleted.' });
      } catch {
        if (existingMatter && existingNote) {
          setMatters((current) => current.map((matter) => matter.id === existingMatter.id ? { ...matter, notes: [existingNote, ...matter.notes] } : matter));
        }
        pulseStatus({ type: 'error', message: 'Note failed to delete.' });
      }
    },
    updateEvent: async (eventId,input) => {
      pulseStatus({type:'saving',message:'Saving event changes…'});
      try {
        await updateEventRecord(eventId,input);
        setEvents((current) => sortEventsByStart(current.map((event) => event.id === eventId ? { ...event, title: input.title, type: input.kind, startsAt: input.startsAt, time: formatEventTime(input.startsAt) } : event)));
        pulseStatus({type:'success',message:'Event updated.'});
        return true;
      } catch {void reloadAfterFailure(); pulseStatus({type:'error',message:'Event update unconfirmed. Check the calendar.'});return false;}
    },
    updateWaitingItem: async (waitingItemId, input) => {
      setWaitingOn((current) => current.map((item) => item.id === waitingItemId ? { ...item, subject: input.subject, waitingOn: input.waitingOn, age: input.age || '', next: input.next || '' } : item));
      pulseStatus({ type: 'saving', message: 'Saving waiting item changes…' });
      try { await updateWaitingItemRecord(waitingItemId, input); pulseStatus({ type: 'success', message: 'Waiting item updated.' }); } catch { void reloadAfterFailure(); pulseStatus({ type: 'error', message: 'Waiting item failed to update.' }); }
    },
    updateMoneyItem: async (moneyItemId, input) => {
      setMoney((current) => current.map((item) => item.id === moneyItemId ? { ...item, status: input.status, amount: formatCurrency(input.amount), next: input.next || '' } : item));
      pulseStatus({ type: 'saving', message: 'Saving money item changes…' });
      try { await updateMoneyItemRecord(moneyItemId, input); pulseStatus({ type: 'success', message: 'Money item updated.' }); } catch { void reloadAfterFailure(); pulseStatus({ type: 'error', message: 'Money item failed to update.' }); }
    },
  }), [activity, contacts, events, hydrated, isAttorney, touchState, matters, milestones, money, pulseStatus, reloadAfterFailure, saveStatus, selectedMatterId, setThresholds, taskSaves, tasks, thresholds, waitingOn]);

  if (!hydrated) return (
    <main className="mx-auto mt-24 max-w-lg rounded-2xl bg-white p-8 text-gam-blue">
      <h1 className="text-2xl font-semibold">Mission Control</h1>
      {loadFailed ? <div role="alert">
        <p className="my-4">Could not load the workspace. Tasks, deadlines and follow-ups are unavailable. Check your calendar directly.</p>
        <button type="button" className="rounded-lg bg-gam-blue px-4 py-3 text-white" onClick={() => { setLoadFailed(false); setLoadAttempt(n => n + 1); }}>Retry loading</button>
      </div> : <p role="status" className="mt-4">Loading matters, tasks and follow-ups…</p>}
    </main>
  );
  return <MissionControlContext.Provider value={value}>{children}</MissionControlContext.Provider>;
}

export function useMissionControl() {
  const context = useContext(MissionControlContext);
  if (!context) throw new Error('useMissionControl must be used within MissionControlProvider');
  return context;
}
