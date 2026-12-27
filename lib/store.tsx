'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAutosave, useGuardedRows, useLeaveWarning } from './use-guarded-rows';
import { useReviewMoves } from './use-review-moves';
import type { MatterIntake } from './intake-receipt';
import type { WaitingFields } from './request-age';
import type { ReviewPair } from './review-shift';
import { localDay } from './calendar-day';
import { touchLabels, touchText, isOpenMatter, type TouchKind } from './daily-brief';
import { useAttorneyView } from '@/components/auth-gate';
import { saveTouch, fetchAppSettings, createContactRecord, createEventRecord, createMatterNoteRecord, createMatterRecord, createMoneyItemRecord, createTaskRecord, createWaitingItemRecord, deleteEventRecord, deleteMatterNoteRecord, deleteMoneyItemRecord, deleteTaskRecord, deleteWaitingItemRecord, fetchActivity, fetchContacts, fetchEvents, fetchMatterMilestones, fetchMatters, fetchMoneyItems, fetchTasks, fetchTaskRecord, fetchWaitingItems, updateEventRecord, updateMatterRecord, updateMoneyItemRecord, updateTaskRecord, updateTaskPlanRecord, updateWaitingItemRecord, upsertAppSetting, upsertMatterMilestoneRecord } from '@/lib/db';
import { defaultThresholds, KPIThresholds } from '@/lib/settings';
import { ActivityItem, Contact, EventItem, Matter, MatterMilestone, MoneyItem, Task, TaskStatus, WaitingItem } from '@/lib/types';
import type { SaveStatus } from '@/components/save-status';
import { supabase } from '@/lib/supabase';
import { TaskSaves, taskKey, initialTaskSaveView, type TaskSaveView } from '@/lib/task-saves';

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
  saveTaskPlan: (before: Task, after: Task) => Promise<boolean>;
  createTask: (task: Omit<Task, 'id'>, source: 'matter' | 'queue' | 'brief') => Promise<Task|false>;
  taskSaves: TaskSaveView;
  lastCompletion?:{task:Task;before:TaskStatus};
  dismissCompletion:()=>void;
  undoCompletion:()=>Promise<void>;
  applyTeamTasks: (expected:Task[], fresh:Task[])=>boolean;
  pendingWrites: boolean;
  confirmedEdit?:string;
  failedMatters: string[];
  failedMilestones: string[];
  retrySave: (id:string,kind:'matter'|'milestone')=>void;
  refreshIssue: boolean;
  retryRefresh: ()=>Promise<void>;
  reviewMoves: ReturnType<typeof useReviewMoves>;
  recoverTaskSave: (id: string) => Promise<boolean>;
  createMatter: (input: MatterIntake) => Promise<boolean>;
  createContact: (input: { id: string; matterId: string; name: string; role: Contact['role']; phone?: string; email?: string }) => Promise<boolean>;
  createWaitingItem: (input: { id: string; matterId: string; subject: string; waitingOn: string; age?: string; next?: string }) => Promise<boolean>;
  createActivity: (input: { matterId: string; type: ActivityItem['type']; summary: string }) => Promise<boolean>;
  createMoneyItem: (input: { id: string; matterId: string; status: string; amount?: string; next?: string }) => Promise<boolean>;
  createMatterNote: (input: { id: string; matterId: string; body: string }) => Promise<boolean>;
  createEvent: (input: { matterId?: string; title: string; kind: string; startsAt?: string }) => Promise<boolean>;
  deleteTask: (task: Task) => Promise<void>;
  deleteEvent: (eventId: string) => Promise<void>;
  deleteWaitingItem: (waitingItemId: string) => Promise<void>;
  deleteMoneyItem: (moneyItemId: string) => Promise<void>;
  deleteMatterNote: (noteId: string) => Promise<void>;
  updateEvent: (eventId: string, input: { title: string; kind: string; startsAt?: string }) => Promise<boolean>;
  updateWaitingItem: (before: WaitingItem, input: WaitingFields) => Promise<boolean>;
  updateMoneyItem: (moneyItemId: string, input: { status: string; amount?: string; next?: string }) => Promise<boolean>;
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
  const [refreshIssue,setRefreshIssue]=useState(false);
  const readRun=useRef(0);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [touchState, setTouchState] = useState<'idle' | 'saving' | 'unconfirmed'>('idle');
  const touchBusy = useRef(false);
  const touchVersion = useRef(0);
  const [matters, setMatters, readMatters] = useGuardedRows<Matter[]>([]);
  const [contacts, setContacts, readContacts] = useGuardedRows<Contact[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [waitingOn, setWaitingOn, readWaitingOn] = useGuardedRows<WaitingItem[]>([]);
  const [events, setEvents, readEvents] = useGuardedRows<EventItem[]>([]);
  const [money, setMoney, readMoney] = useGuardedRows<MoneyItem[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [milestones, setMilestones, readMilestones] = useGuardedRows<MatterMilestone[]>([]);
  const [thresholds, setThresholdsState, readThresholds] = useGuardedRows<KPIThresholds>(defaultThresholds);
  const [selectedMatterId, setSelectedMatterId] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ type: 'idle' });
  const [taskSaves, setTaskSaves] = useState<TaskSaveView>(initialTaskSaveView);
  const [lastCompletion,setLastCompletion]=useState<{task:Task;before:TaskStatus}>();
  const dismissCompletion=useCallback(()=>setLastCompletion(undefined),[]);
  const taskController = useRef<TaskSaves | null>(null);
  const taskRows = useRef(tasks);
  const taskReadGeneration = useRef(0);
  const deletingTasks=useRef(new Set<string>());
  const {state:matterState,busy:matterBusy,save:saveMatter,retry:retryMatter}=useAutosave<Matter>(updateMatterRecord);
  const {state:milestoneState,busy:milestoneBusy,save:saveMilestone,retry:retryMilestone}=useAutosave<MatterMilestone>(upsertMatterMilestoneRecord);
  const pendingWrites=!!(matterState.pending.length||milestoneState.pending.length||matterState.failed.length||milestoneState.failed.length);
  useLeaveWarning(pendingWrites);
  const [confirmation,setConfirmation]=useState<{text:string}>();
  useEffect(()=>{
    if(!confirmation)return;
    const timer=window.setTimeout(()=>setConfirmation(value=>value===confirmation?undefined:value),2200);
    return ()=>clearTimeout(timer);
  },[confirmation]);
  const observeEdit=useCallback(async(kind:'matter'|'milestone',batch:Promise<boolean>|undefined)=>{
    setConfirmation(undefined);
    if(await batch && !matterBusy() && !milestoneBusy()) {
      setConfirmation({text:kind==='matter'?'Matter changes saved.':'Milestone saved.'});
    }
  },[matterBusy,milestoneBusy]);
  taskRows.current = tasks;

  const acceptReview = useCallback(({task,response}:ReviewPair)=>{
    taskReadGeneration.current++;
    const replace = (rows:Task[])=>rows.map(row=>row.id===task.id?task:row);
    taskRows.current=replace(taskRows.current);
    setTasks(replace);
    setMilestones(current=>current.map(row=>row.matterId===task.matterId
      ? {...row,discoveryResponsesDueAt:response}:row));
  },[setMilestones]);
  const canMove=useCallback((task:Task)=>!milestoneBusy(task.matterId)&&!deletingTasks.current.has(task.id)
    &&!!taskController.current&&!taskController.current.blocked(task.id),[milestoneBusy]);
  const reviewMoves=useReviewMoves(isAttorney,acceptReview,canMove);
  const applyTeamTasks=useCallback((expected:Task[],fresh:Task[])=>{
    if(taskRows.current!==expected||!taskController.current||taskController.current.blocked()||
      taskSaves.recovery.length||deletingTasks.current.size||reviewMoves.notice||reviewMoves.busy)return false;
    taskReadGeneration.current++;
    taskRows.current=fresh;
    setTasks(rows=>rows===expected?fresh:rows);
    return true;
  },[taskSaves.recovery,reviewMoves.notice,reviewMoves.busy]);

  const pulseStatus = useCallback((status: SaveStatus) => {
    setSaveStatus(status);
    if (status.type === 'success' || status.type === 'error') {
      window.setTimeout(() => setSaveStatus(current=>current===status ? { type:'idle' } : current), 2500);
    }
  }, []);

  useEffect(() => {
    const controller = new TaskSaves({
      identity: async (attorneyOnly) => {
        const { data, error } = await supabase.auth.getSession();
        const id = data.session?.user.id;
        const project = process.env.NEXT_PUBLIC_SUPABASE_URL;
        if (error || typeof id !== 'string' || !id || !project) throw new Error('Task session unavailable.');
        if (attorneyOnly && data.session?.user.email?.toLowerCase() !== 'garrick@gamesqlaw.com') return '';
        // Namespace only. This is not an authorization check; RLS is unchanged.
        return `mc-task-save-v1:${project}:${id}`;
      },
      storage: () => window.sessionStorage,
      create: createTaskRecord,
      update: (before, status) => updateTaskRecord(before.id, status, before),
      plan: updateTaskPlanRecord,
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
    const ticket=++readRun.current;
    const taskGeneration = taskReadGeneration.current;
    const acceptMatters=matterBusy()?undefined:readMatters();
    const acceptMilestones=milestoneBusy()?undefined:readMilestones();
    const acceptContacts=readContacts(),acceptEvents=readEvents(),acceptMoney=readMoney();
    const acceptWaiting=readWaitingOn(),acceptThresholds=readThresholds();
    const version = touchVersion.current;
    const [mattersData, contactsData, tasksData, waitingData, eventsData, moneyData, activityData, milestoneData, appSettings] = await Promise.all([
      fetchMatters(), fetchContacts(), fetchTasks(), fetchWaitingItems(), fetchEvents(), fetchMoneyItems(), fetchActivity(), fetchMatterMilestones(), fetchAppSettings(),
    ]);
    if(ticket!==readRun.current)return;
    if(!matterBusy())acceptMatters?.(mattersData);
    setSelectedMatterId((current) => {
      // Never silently retarget an editor when a refresh no longer has the selected file.
      if (current) return current;
      return mattersData[0]?.id ?? '';
    });
    acceptContacts(contactsData);
    if (taskGeneration === taskReadGeneration.current && !deletingTasks.current.size) { taskRows.current=tasksData; setTasks(tasksData); }
    acceptWaiting(waitingData);
    acceptEvents(sortEventsByStart(eventsData));
    acceptMoney(moneyData);
    if (version === touchVersion.current) setActivity(activityData);
    if(!milestoneBusy())acceptMilestones?.(milestoneData);
    const thresholdSetting = appSettings.find((row: { key: string; value: KPIThresholds }) => row.key === 'kpi_thresholds');
    if (thresholdSetting?.value) acceptThresholds({ ...defaultThresholds, ...thresholdSetting.value });
    setRefreshIssue(false);
  }, [matterBusy,milestoneBusy,readMatters,readContacts,readEvents,readMoney,readWaitingOn,readMilestones,readThresholds]);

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

  // A failed refresh must keep the mounted workspace, including private drafts.
  const reloadAfterFailure = useCallback(async () => {
    const attempt=readRun.current+1;
    try { await refreshData(); }
    catch { if(attempt===readRun.current)setRefreshIssue(true); }
  }, [refreshData]);

  const setThresholds = useCallback((thresholds: KPIThresholds) => {
    setThresholdsState(thresholds);
    pulseStatus({ type: 'saving', message: 'Saving threshold settings…' });
    void upsertAppSetting('kpi_thresholds', thresholds)
      .then(() => pulseStatus({ type: 'success', message: 'Threshold settings saved.' }))
      .catch(() => pulseStatus({ type: 'error', message: 'Threshold settings failed to save.' }));
  }, [pulseStatus,setThresholdsState]);

  const value = useMemo<MissionControlContextValue>(() => ({
    matters, contacts, tasks, waitingOn, events, money, activity, milestones, thresholds, setThresholds, selectedMatterId, setSelectedMatterId, hydrated, saveStatus, taskSaves, reviewMoves,
    lastCompletion,dismissCompletion,
    undoCompletion:async()=>{
      if(!lastCompletion)return;
      const {task,before}=lastCompletion;
      const current=taskRows.current.find(t=>t.id===task.id);
      if(!current||current.status!=='done'||taskKey(current)!==taskKey(task)) {
        dismissCompletion();
        pulseStatus({type:'error',message:'This task changed. Review the latest task list.'});
        return;
      }
      if(reviewMoves.blocked(task.id)||deletingTasks.current.has(task.id)||!taskController.current||taskController.current.blocked(task.id))return;
      taskReadGeneration.current++;
      const restored=await taskController.current.update(task,before);
      setLastCompletion(value=>value===lastCompletion?undefined:value);
      if(restored)pulseStatus({type:'success',message:'Task restored to its previous status.'});
    },
    touchState,applyTeamTasks,pendingWrites,confirmedEdit:confirmation?.text,failedMatters:matterState.failed,failedMilestones:milestoneState.failed,
    refreshIssue,retryRefresh:reloadAfterFailure,
    retrySave:(id,kind)=>{void observeEdit(kind,(kind==='matter'?retryMatter:retryMilestone)(id));},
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
      await observeEdit('matter',saveMatter(matterId,updates));
    },
    updateMatterMilestone: async (matterId, updates) => {
      if (reviewMoves.notice?.matterId===matterId && 'discoveryResponsesDueAt' in updates) {
        pulseStatus({type:'error',message:'Verify the pending date change before editing this date.'});
        return;
      }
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
      await observeEdit('milestone',saveMilestone(matterId,normalizedUpdates));
    },
    updateTaskStatus: async (taskId, status) => {
      if (reviewMoves.blocked(taskId)) {
        pulseStatus({type:'error',message:'Verify the pending date change before completing this task.'});
        return;
      }
      const task = taskRows.current.find(row => row.id === taskId);
      if (!task || deletingTasks.current.has(taskId) || task.status === status || !taskController.current || taskController.current.blocked(taskId)) return;
      taskReadGeneration.current += 1;
      dismissCompletion();
      if(await taskController.current.update(task, status) && status==='done') {
        // Remember only the last verified completion, in this signed-in tab.
        setLastCompletion({task:{...task,status},before:task.status});
      }
    },
    saveTaskPlan: async (before, after) => {
      const controller = taskController.current;
      const file = matters.find(matter => matter.id === before.matterId);
      const current = taskRows.current.find(task => task.id === before.id);
      if (!isAttorney || !file || !isOpenMatter(file) || !current || pendingWrites || refreshIssue ||
          !reviewMoves.available || reviewMoves.blocked(before.id) || deletingTasks.current.has(before.id) ||
          !controller || controller.blocked(before.id)) return false;
      try {
        if (taskKey(current) !== taskKey(before)) return false;
      } catch { return false; }
      taskReadGeneration.current++;
      return controller.plan(before, after);
    },
    createTask: async (task, source) => {
      if (!taskController.current || taskController.current.blocked()) return false;
      taskReadGeneration.current += 1;
      return taskController.current.create(task, source);
    },
    createMatter: async (input) => {
      pulseStatus({ type: 'saving', message: 'Creating matter…' });
      try {
        const data = await createMatterRecord(input);
        if (data.id !== input.id) throw new Error('Unverified matter');
        const { projectedValue, ...fields } = input;
        const saved: Matter = {
          ...fields, value: formatCurrency(projectedValue),
          incidentDate: input.incidentDate || '', statute: input.statute || '',
          lastActivity: 'Matter created in Mission Control', archived: false,
          createdAt: data.created_at ?? undefined, notes: [],
        };
        // A refresh during recovery may already have loaded the file, including
        // its notes. Preserve every field from that read instead of replacing it.
        setMatters(current => current.some(m => m.id === data.id) ? current : [saved, ...current]);
        setSelectedMatterId(current => current || data.id);
        pulseStatus({ type: 'success', message: 'Matter created.' });
        return true;
      } catch {
        pulseStatus({ type: 'error', message: 'Matter save unconfirmed. Return to Matters to check the intake.' });
        return false;
      }
    },
    createContact: async (input) => {
      if(!matters.some(row=>row.id===input.matterId))return false;
      pulseStatus({ type:'saving', message:'Saving contact…' });
      try {
        const id=await createContactRecord(input);
        setContacts(current=>[{...input,id},...current.filter(c=>c.id!==id)]);
        pulseStatus({ type:'success', message:'Contact saved.' });
        return true;
      } catch { pulseStatus({type:'error',message:'Contact save unconfirmed. Check the matter.'}); return false; }
    },
    createWaitingItem: async (input) => {
      if(!matters.some(row=>row.id===input.matterId))return false;
      pulseStatus({type:'saving',message:'Saving waiting item…'});
      try {
        const id=await createWaitingItemRecord(input);
        setWaitingOn(current=>[{...input,id,age:input.age||'',next:input.next||''},...current.filter(r=>r.id!==id)]);
        pulseStatus({type:'success',message:'Waiting item saved.'});
        return true;
      } catch { pulseStatus({type:'error',message:'Waiting item unconfirmed. Check the matter.'}); return false; }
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
      if(!matters.some(row=>row.id===input.matterId))return false;
      pulseStatus({type:'saving',message:'Saving money item…'});
      try {
        const id=await createMoneyItemRecord(input);
        setMoney(current=>[{...input,id,amount:formatCurrency(input.amount),next:input.next||''},...current.filter(item=>item.id!==id)]);
        pulseStatus({type:'success',message:'Money item saved.'});
        return true;
      } catch { pulseStatus({type:'error',message:'Money entry unconfirmed. Check the matter.'}); return false; }
    },
    createMatterNote: async (input) => {
      pulseStatus({ type:'saving', message:'Saving note…' });
      try {
        const note = await createMatterNoteRecord(input);
        setMatters(current => current.map(matter => matter.id === input.matterId
          ? {...matter,notes:[note,...matter.notes.filter(n=>n.id!==note.id)]}
          : matter));
        pulseStatus({ type:'success',message:'Note saved.' });
        return true;
      } catch {
        pulseStatus({ type:'error',message:'Save unconfirmed. The note is still in your drafts.' });
        return false;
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
    deleteTask: async (task) => {
      const taskId=task.id;
      if (reviewMoves.blocked(taskId)) {
        pulseStatus({type:'error',message:'Verify the pending date change before deleting this task.'});
        return;
      }
      if (!taskController.current || taskController.current.blocked(taskId) || deletingTasks.current.has(taskId)) return;
      deletingTasks.current.add(taskId);
      taskReadGeneration.current++;
      pulseStatus({type:'saving', message:'Deleting task…'});
      try {
        await deleteTaskRecord(task);
        const without=(rows:Task[])=>rows.filter(row=>row.id!==taskId);
        taskRows.current=without(taskRows.current);
        setTasks(without);
        pulseStatus({type:'success',message:'Task deleted.'});
      } catch {
        pulseStatus({type:'error',message:'Task deletion unconfirmed. Check the latest task details.'});
        deletingTasks.current.delete(taskId);
        taskReadGeneration.current++;
        void reloadAfterFailure();
        return;
      }
      deletingTasks.current.delete(taskId);
      taskReadGeneration.current++;
    },
    deleteEvent: async (id) => {
      const row=events.find(item=>item.id===id);
      if(!row)return;
      pulseStatus({type:'saving',message:'Deleting event…'});
      try {
        await deleteEventRecord(id,row.matterId);
        setEvents(current=>current.filter(event=>event.id!==id));
        pulseStatus({type:'success',message:'Event deleted.'});
      } catch {void reloadAfterFailure();pulseStatus({type:'error',message:'Event deletion unconfirmed. Check the calendar.'});}
    },
    deleteWaitingItem: async (id) => {
      const row=waitingOn.find(item=>item.id===id);
      if(!row)return;
      pulseStatus({type:'saving',message:'Deleting waiting item…'});
      try {
        await deleteWaitingItemRecord(id,row.matterId);
        setWaitingOn(current=>current.filter(item=>item.id!==id));
        pulseStatus({type:'success',message:'Waiting item deleted.'});
      } catch {void reloadAfterFailure();pulseStatus({type:'error',message:'Waiting item deletion unconfirmed.'});}
    },
    deleteMoneyItem: async (id) => {
      const row=money.find(item=>item.id===id);
      if(!row)return;
      pulseStatus({type:'saving',message:'Deleting money item…'});
      try {
        await deleteMoneyItemRecord(id,row.matterId);
        setMoney(current=>current.filter(item=>item.id!==id));
        pulseStatus({type:'success',message:'Money item deleted.'});
      } catch {void reloadAfterFailure();pulseStatus({type:'error',message:'Money item deletion unconfirmed.'});}
    },
    deleteMatterNote: async (id) => {
      const row=matters.find(m=>m.notes.some(note=>note.id===id));
      if(!row)return;
      pulseStatus({type:'saving',message:'Deleting note…'});
      try {
        await deleteMatterNoteRecord(id,row.id);
        setMatters(current=>current.map(m=>m.id===row.id ? {...m,notes:m.notes.filter(n=>n.id!==id)}:m));
        pulseStatus({type:'success',message:'Note deleted.'});
      } catch {void reloadAfterFailure();pulseStatus({type:'error',message:'Note deletion unconfirmed.'});}
    },
    updateEvent: async (eventId,input) => {
      pulseStatus({type:'saving',message:'Saving event changes…'});
      try {
        const row=events.find(event=>event.id===eventId);
        if(!row || row.matterId!==selectedMatterId)throw new Error('The selected event changed.');
        await updateEventRecord(eventId,input,row.matterId);
        setEvents((current) => sortEventsByStart(current.map((event) => event.id === eventId ? { ...event, title: input.title, type: input.kind, startsAt: input.startsAt, time: formatEventTime(input.startsAt) } : event)));
        pulseStatus({type:'success',message:'Event updated.'});
        return true;
      } catch {void reloadAfterFailure(); pulseStatus({type:'error',message:'Event update unconfirmed. Check the calendar.'});return false;}
    },
    updateWaitingItem: async (before,input) => {
      const { id, matterId } = before;
      if(matterId!==selectedMatterId || !waitingOn.some(item=>item.id===id && item.matterId===matterId))return false;
      pulseStatus({type:'saving',message:'Saving waiting item changes…'});
      try {
        await updateWaitingItemRecord(before,input);
        setWaitingOn(current=>current.map(item=>item.id===id && item.matterId===matterId ? {...item,...input}:item));
        pulseStatus({type:'success',message:'Waiting item updated.'});
        return true;
      } catch {
        void reloadAfterFailure();
        pulseStatus({type:'error',message:'Waiting item update unconfirmed. Check the saved item before retrying.'});
        return false;
      }
    },
    updateMoneyItem: async (id,input) => {
      const row=money.find(item=>item.id===id);
      if(!row || row.matterId!==selectedMatterId)return false;
      pulseStatus({type:'saving',message:'Saving money item changes…'});
      try {
        await updateMoneyItemRecord(id,input,row.matterId);
        setMoney(current=>current.map(item=>item.id===id ? {...item,...input,amount:formatCurrency(input.amount),next:input.next||''}:item));
        pulseStatus({type:'success',message:'Money item updated.'});
        return true;
      } catch {pulseStatus({type:'error',message:'Money item update unconfirmed.'});return false;}
    },
  }), [lastCompletion,dismissCompletion,confirmation,observeEdit,applyTeamTasks,matterState.failed,milestoneState.failed,pendingWrites,refreshIssue,retryMatter,retryMilestone,saveMatter,saveMilestone,setContacts,setEvents,setMatters,setMilestones,setMoney,setWaitingOn,activity, contacts, events, hydrated, isAttorney, touchState, matters, milestones, money, pulseStatus, reloadAfterFailure, saveStatus, selectedMatterId, setThresholds, taskSaves, reviewMoves, tasks, thresholds, waitingOn]);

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
