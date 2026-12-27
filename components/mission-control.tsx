'use client';

import { ReviewLayer, ResponseReview, ReviewNotice } from '@/components/response-review';
import { ReminderStatus } from '@/components/review-reminders';
import { EntryWarning, SaveGuard, CompletionReceipt, amountHelp, useEntrySave } from '@/components/save-guard';
import { parseMoneyAmount } from '@/lib/create-verified';
import { useLeaveWarning } from '@/lib/use-guarded-rows';
import { Commitments } from '@/components/commitments';
import { ContactTimeline } from '@/components/contact-timeline';
import { requiresContactReview } from '@/lib/call-plan';
import { RecordsAging } from '@/components/records-aging';
import { CaseHandoff } from '@/components/case-handoff';
import { DraftShelf, NoteEditor, useNoteDrafts } from '@/components/note-drafts';
import { taskCreationDue } from '@/lib/task-saves';
import { MatterDirectory } from '@/components/matter-directory';
import { MatterHeading } from '@/components/matter-heading';
import { CareReview } from '@/components/care-review';
import { DeskSearch, Icon, views, type View } from '@/components/desk-search';
import { NetComparison } from '@/components/net-comparison';
import { AgendaAlerts } from '@/components/agenda-alerts';
import { Agenda } from '@/components/agenda';
import { recordedEmailDates } from '@/lib/communication-entry';
import { CommunicationEntry } from '@/components/communication-entry';
import { MatterHistory } from '@/components/matter-history';
import { Readiness } from '@/components/readiness';
import { useSignOut } from '@/components/auth-gate';
import { useMemo, useState, useRef } from 'react';
import Image from 'next/image';
import { DailyBrief, useLocalDay } from '@/components/daily-brief';
import { useAttorneyView } from '@/components/auth-gate';
import { dayGap, localDay, taskUrgencyWeight } from '@/lib/calendar-day';
import { isOpenMatter } from '@/lib/daily-brief';
import { ConfirmationDialog } from '@/components/confirmation-dialog';
import { ClientContactSummary } from '@/components/client-contact-summary';
import { useMatterDestinationFocus } from '@/lib/use-matter-destination-focus';
import { useWaitingEditorCancel } from '@/lib/use-waiting-editor-cancel';
import { buildKpis, buildLitigationDeadlines, buildSourceKpis, buildWarnings, matterTiming } from '@/lib/kpi';
import { KPIThresholds } from '@/lib/settings';
import { SaveStatusBanner } from '@/components/save-status';
import { useMissionControl } from '@/lib/store';
import { ActivityItem, Contact, Matter, Stage, Task } from '@/lib/types';

function panel(title: string, subtitle?: string) {
  return { title, subtitle };
}

const panels = {
  triage: panel('Triage Queue', 'What is late, fragile, or stuck'),
  today: panel('Today', 'Time-bound commitments and Garrick-only work'),
  pipeline: panel('Case Flow', 'Volume, drift, and stage pressure'),
  waiting: panel('Waiting On', 'External dependencies and chase cadence'),
  money: panel('Money Radar', 'Near-term fee opportunities and movement'),
  feed: panel('Command Feed', 'Operational updates across the firm'),
  detail: panel('Matter Workspace', 'Selected matter, next move, blockers, notes, and live task controls'),
};

const sections = ['Overview', 'Tasks', 'History', 'Dates & records', 'Details', 'Money'] as const;
type Section = typeof sections[number];

const stageOrder: Stage[] = ['Intake', 'Treatment', 'Demand', 'Litigation', 'Resolution'];

type DirectorySort = 'priority' | 'statute' | 'client' | 'value';

type QueueTask = Task & { matter?: Matter };

function severityClasses(severity: string) {
  if (severity === 'critical') return 'border-gam-orange/60 bg-gam-orange/10 text-gam-blue';
  if (severity === 'high') return 'border-gam-peach/70 bg-gam-peach/20 text-gam-blue';
  if (severity === 'medium') return 'border-gam-blue/15 bg-gam-sky/55 text-gam-blue';
  return 'border-gam-blue/10 bg-white/75 text-gam-blue';
}

function Card({ title, subtitle, children, className = '' }: { title: string; subtitle?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`workspace-card rounded-2xl border border-gam-blue/10 bg-white/80 p-5 shadow-glow backdrop-blur ${className}`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-[0.24em] text-gam-blue">{title}</h2>
          {subtitle ? <p className="mt-1 text-sm text-gam-blue/60">{subtitle}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function formatDateDisplay(value?: string) {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    const clean = value.slice(0, 10);
    const [year, month, day] = clean.split('-');
    return `${Number(month)}/${Number(day)}/${year}`;
  }
  return value;
}

function formatTaskDue(value: string) {
  if (!value || value === 'No due date') return value || 'No due date';
  if (localDay(value) === value) return formatDateDisplay(value);
  const parsed = parseDateLike(value);
  if (!parsed) return value;
  return parsed.toLocaleString([], { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function dateTimeFormParts(value?: string) {
  const parsed = parseDateLike(value);
  if (!parsed) return { date: '', time: '' };
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  const hour = String(parsed.getHours()).padStart(2, '0');
  const minute = String(parsed.getMinutes()).padStart(2, '0');
  return { date: `${year}-${month}-${day}`, time: `${hour}:${minute}` };
}

function parseDateLike(value?: string) {
  if (!value) return null;
  const direct = new Date(value);
  if (!Number.isNaN(direct.getTime())) return direct;
  const slash = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slash) {
    const [, mm, dd, yyyy] = slash;
    return new Date(Number(yyyy), Number(mm) - 1, Number(dd));
  }
  return null;
}

function countWaitingAgeDays(age?: string) {
  if (!age) return 0;
  const match = age.match(/(\d+)/);
  return match ? Number(match[1]) : 0;
}

function parseCurrencyAmount(value?: string) {
  if (!value) return 0;
  return Number(value.replace(/[^\d.-]/g, '')) || 0;
}

function formatCompactCurrency(value: number) {
  if (!value) return '$0';
  if (value >= 1000) {
    const compact = value / 1000;
    const rounded = Number.isInteger(compact) ? String(compact) : compact.toFixed(1).replace(/\.0$/, '');
    return `$${rounded}k`;
  }
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
}


function editEventFormValue(item: { title: string; type: string; startsAt?: string }) {
  const { date, time } = dateTimeFormParts(item.startsAt);
  return { title: item.title, kind: item.type, date, time };
}

export function MissionControl() {
  const today = useLocalDay();
  const attorney = useAttorneyView();
  const { matters, contacts, tasks, waitingOn, events, money, activity, milestones, thresholds, setThresholds, selectedMatterId, setSelectedMatterId, updateMatter, updateMatterMilestone, updateTaskStatus, createTask, createMatter, createContact, createWaitingItem, createActivity, createMoneyItem, createEvent, deleteTask, deleteEvent, deleteWaitingItem, deleteMoneyItem, deleteMatterNote, updateEvent, updateWaitingItem, updateMoneyItem, saveStatus, taskSaves, recoverTaskSave, touchState, pendingWrites, dismissCompletion, lastCompletion } = useMissionControl();

  const [activeView, setActiveView] = useState<View>('queue');
  const [section,setSection] = useState<Section>('Overview');
  const signOut = useSignOut();
  const capture = useRef<HTMLDialogElement>(null);
  const [captureMismatch,setCaptureMismatch]=useState(false);
  const [captureError,setCaptureError] = useState(false);
  const [captureNotice,setCaptureNotice] = useState('');
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const [focusStat,setFocusStat]=useState('');
  const [expandedFilters,setExpandedFilters]=useState(false);
  const [savingIntake,setSavingIntake]=useState(false);
  const [unconfirmedIntake,setUnconfirmedIntake]=useState(false);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | Stage>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Matter['priority']>('all');
  const [directorySort, setDirectorySort] = useState<DirectorySort>('priority');
  const [showNewMatter, setShowNewMatter] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskOwner, setNewTaskOwner] = useState('Garrick');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskTime, setNewTaskTime] = useState('');
  const [queueTaskMatterId, setQueueTaskMatterId] = useState('');
  const [queueTaskTitle, setQueueTaskTitle] = useState('');
  const [queueTaskOwner, setQueueTaskOwner] = useState('Garrick');
  const [queueTaskDue, setQueueTaskDue] = useState('');
  const [queueTaskTime,setQueueTaskTime]=useState('');
  const [valueDraft,setValueDraft]=useState<string>();
  const contactSave=useEntrySave(),waitingSave=useEntrySave(),moneySave=useEntrySave();
  const [matterForm, setMatterForm] = useState<{ title: string; client: string; stage: Stage; priority: Matter['priority']; status: string; owner: string; nextAction: string; blocker: string; projectedValue: string; incidentDate: string; statute: string; claimNumber: string; adjusterName: string; adjusterPhone: string; }>({ title: '', client: '', stage: 'Intake', priority: 'medium', status: '', owner: 'Garrick', nextAction: '', blocker: '', projectedValue: '', incidentDate: '', statute: '', claimNumber: '', adjusterName: '', adjusterPhone: '' });
  const [contactForm, setContactForm] = useState({ name: '', role: 'client' as Contact['role'], phone: '', email: '' });
  const [waitingForm, setWaitingForm] = useState({ subject: '', waitingOn: '', age: '', next: '' });
  const [activityForm, setActivityForm] = useState({ type: 'note' as ActivityItem['type'], summary: '' });
  const [moneyForm, setMoneyForm] = useState({ status: '', amount: '', next: '' });
  const drafts = useNoteDrafts();
  const invalidAmount=parseMoneyAmount(moneyForm.amount)===undefined;
  const invalidProjection=parseMoneyAmount(valueDraft)===undefined;
  const invalidIntake=parseMoneyAmount(matterForm.projectedValue)===undefined;
  const [eventForm, setEventForm] = useState({ title: '', kind: 'Event', date: '', time: '' });
  const [savingEvent,setSavingEvent]=useState(false);
  const [eventIssue,setEventIssue]=useState('');
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editingWaitingId, setEditingWaitingId] = useState<string | null>(null);
  const [editingMoneyId, setEditingMoneyId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ title: string; message: string; action: () => void; confirmLabel?:string } | null>(null);
  const requestMatterFocus = useMatterDestinationFocus(activeView);
  const clearContact=()=>setContactForm({name:'',role:'client',phone:'',email:''});
  const clearMoney=()=>{setEditingMoneyId(null);setMoneyForm({status:'',amount:'',next:''});};
  const clearWaiting=()=>{setEditingWaitingId(null);setWaitingForm({subject:'',waitingOn:'',age:'',next:''});};
  const unsavedForms=!!(newTaskTitle||newTaskDue||newTaskTime||activityForm.summary||eventForm.title||eventForm.date||eventForm.time||editingEventId||
    editingMoneyId||editingWaitingId||contactForm.name||contactForm.phone||contactForm.email||Object.values(moneyForm).some(Boolean)||Object.values(waitingForm).some(Boolean)||valueDraft!==undefined);
  const unsavedElsewhere=!!(queueTaskTitle||matterForm.client||matterForm.title||savingIntake||savingEvent);
  useLeaveWarning(unsavedForms||unsavedElsewhere);
  const waitingEditor = useWaitingEditorCancel(editingWaitingId, () => {
    if(waitingSave.locked)return;
    setEditingWaitingId(null);
    setWaitingForm({ subject: '', waitingOn: '', age: '', next: '' });
  });

  const filteredMatters = useMemo(() => matters.filter((matter) => {
    if (activeView !== 'directory') return !matter.archived;
    const haystack = `${matter.claimNumber ?? ''} ${matter.title} ${matter.client} ${matter.sourceType ?? ''} ${matter.owner}`.toLowerCase();
    const matchesSearch = !search || haystack.includes(search.toLowerCase());
    const matchesStage = stageFilter === 'all' || matter.stage === stageFilter;
    const matchesPriority = priorityFilter === 'all' || matter.priority === priorityFilter;
    const matchesArchived = showArchived ? true : !matter.archived;
    return matchesSearch && matchesStage && matchesPriority && matchesArchived;
  }), [activeView, matters, priorityFilter, search, showArchived, stageFilter]);

  const directoryMatters = useMemo(() => {
    const priorityOrder = { critical: 4, high: 3, medium: 2, low: 1 };
    return filteredMatters.slice().sort((a, b) => {
      if (directorySort === 'client') return a.client.localeCompare(b.client);
      if (directorySort === 'value') {
        const amount=(v:string) => v ? Number(v.replace(/[$,]/g, '')) : -1;
        return amount(b.value) - amount(a.value);
      }
      if (directorySort === 'statute') return (a.statute || '9999-12-31').localeCompare(b.statute || '9999-12-31');
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    });
  }, [directorySort, filteredMatters]);

  // A free-text status like "Closed" should not hide an outstanding team task or event.
  const queueMatters = useMemo(() => matters.filter(m => !m.archived), [matters]);
  const queueIds = useMemo(() => new Set(queueMatters.map(m => m.id)), [queueMatters]);

  const openMatters = useMemo(() => queueMatters.filter(isOpenMatter), [queueMatters]);
  const openIds = useMemo(() => new Set(openMatters.map(m => m.id)), [openMatters]);
  const captureId = openIds.has(queueTaskMatterId) ? queueTaskMatterId : '';
  const {summaryStats, urgentMatterIds} = useMemo(() => {
    const activeMatters = openMatters;
    const now = new Date();
    const weekAgo = new Date(now);
    weekAgo.setDate(weekAgo.getDate() - 7);

    const newThisWeek = activeMatters.filter((matter) => {
      const created = parseDateLike(matter.createdAt);
      return created ? created >= weekAgo : false;
    }).length;

    const overdueTasks = tasks.filter((task) => openIds.has(task.matterId) && task.status !== 'done' && taskUrgencyWeight(task.due, today) >= 100);
    const statuteRiskMatters = activeMatters.filter((matter) => {
      const statute = parseDateLike(matter.statute);
      if (!statute) return false;
      const day = localDay(matter.statute);
      return day && dayGap(today,day) <= 60;
    });

    const urgentMatterIds = new Set<string>();
    activeMatters.forEach((matter) => {
      if (matter.priority === 'critical' || matter.priority === 'high') urgentMatterIds.add(matter.id);
    });
    overdueTasks.forEach((task) => urgentMatterIds.add(task.matterId));
    statuteRiskMatters.forEach((matter) => urgentMatterIds.add(matter.id));

    const needGarrick = activeMatters.filter((matter) => urgentMatterIds.has(matter.id) && /garrick/i.test(matter.owner)).length;

    const relevantWaiting = waitingOn.filter(item=>openIds.has(item.matterId));
    const waitingCount = relevantWaiting.length;
    const waitingStale = relevantWaiting.filter(item=>countWaitingAgeDays(item.age)>7).length;
    const tracked = money.filter(item=>openIds.has(item.matterId));
    const recorded = tracked.reduce((sum,item)=>sum+parseCurrencyAmount(item.amount),0);
    const missing = tracked.filter(item=>!item.amount).length;

    return { urgentMatterIds,summaryStats:[
      { label: 'Active matters', value: String(activeMatters.length), delta: `${newThisWeek >= 0 ? '+' : ''}${newThisWeek} this week` },
      { label: 'Urgent items', value: String(urgentMatterIds.size), delta: `${needGarrick} need Garrick` },
      { label: 'Waiting on others', value: String(waitingCount), delta: `${waitingStale} stale > 7 days` },

      { label: 'Tracked amounts', value: !tracked.length ? 'No entries' : missing === tracked.length ? 'Unknown' : formatCompactCurrency(recorded), delta: missing ? missing+' missing amounts' : tracked.length+' entries · open files' },
    ]};
  }, [openMatters, openIds, money, tasks, waitingOn, today]);

  const drilldown = openMatters.flatMap(m=>{
    const shared={id:m.id,name:m.client,owner:m.owner||'Unassigned'};
    if(focusStat==='Waiting on others')return waitingOn.filter(w=>w.matterId===m.id).map(w=>({...shared,action:w.subject+' · '+(w.next||'Follow up'),age:w.age||'Age unknown'}));
    if(focusStat==='Tracked amounts')return money.filter(item=>item.matterId===m.id).map(item=>({...shared,action:item.status+' · '+(item.next||'Check status'),age:item.amount || 'Not recorded'}));
    if(!focusStat || (focusStat==='Urgent items' && !urgentMatterIds.has(m.id)))return [];
    const overdue=tasks.filter(t=>t.matterId===m.id&&t.status!=='done'&&taskUrgencyWeight(t.due,today)>=100).sort((a,b)=>a.due.localeCompare(b.due))[0];
    return [{...shared,action:overdue ? overdue.title+' · Task owner '+overdue.owner : m.nextAction||'Check next action',
      age:overdue?'Past due · '+formatTaskDue(overdue.due):m.statute?'Statute · '+formatDateDisplay(m.statute):m.priority+' priority'}];
  });
  const pipeline = useMemo(() => stageOrder.map((stage) => {
    const inStage = filteredMatters.filter((matter) => matter.stage === stage);
    const stuck = inStage.filter((matter) => Boolean(matter.blocker)).length;

    return { stage, count: inStage.length, stuck };
  }), [filteredMatters]);

  const kpis = useMemo(() => buildKpis(filteredMatters, tasks, milestones, today, activity, thresholds.staleMatterDays), [filteredMatters, tasks, milestones, today, activity, thresholds.staleMatterDays]);
  const sourceKpis = useMemo(() => buildSourceKpis(filteredMatters, milestones, today), [filteredMatters, milestones, today]);
  const warnings = useMemo(() => buildWarnings(filteredMatters, tasks, milestones, thresholds, today), [filteredMatters, tasks, milestones, thresholds, today]);
  const selectedMatter = matters.find(matter => matter.id === selectedMatterId);
  const selectedMilestone = milestones.find((m) => m.matterId === selectedMatter?.id);
  const selectedTiming = selectedMatter ? matterTiming(selectedMatter, selectedMilestone, today) : [];
  const selectedLitigationDeadlines = buildLitigationDeadlines(selectedMilestone, today);
  const selectedTasks = tasks.filter((task) => task.matterId === selectedMatter?.id && task.status !== 'done');
  const selectedWaiting = waitingOn.filter((item) => item.matterId === selectedMatter?.id);
  const selectedMoney = money.find((item) => item.matterId === selectedMatter?.id);

  const selectedContacts = contacts.filter((item) => item.matterId === selectedMatter?.id);

  const triageTasks = useMemo(() => tasks.filter((task) => task.status !== 'done' && filteredMatters.some((matter) => matter.id === task.matterId)).slice().sort((a, b) => {
    const priorityOrder = { critical: 4, high: 3, medium: 2, low: 1 };
    const pa = priorityOrder[a.priority];
    const pb = priorityOrder[b.priority];
    const urgency = taskUrgencyWeight(b.due, today) - taskUrgencyWeight(a.due, today);
    if (urgency !== 0) return urgency;
    return pb - pa;
  }), [filteredMatters, tasks, today]);

  const queueTasks = useMemo<QueueTask[]>(() => tasks
    .filter((task) => task.status !== 'done')
    .map((task) => ({ ...task, matter: matters.find((matter) => matter.id === task.matterId) }))
    .filter((task) => queueIds.has(task.matterId))
    .sort((a, b) => {
      const urgency = taskUrgencyWeight(b.due, today) - taskUrgencyWeight(a.due, today);
      if (urgency !== 0) return urgency;
      const priorityOrder = { critical: 4, high: 3, medium: 2, low: 1 };
      return priorityOrder[b.priority] - priorityOrder[a.priority];
    }), [matters, tasks, today, queueIds]);

  const closedTasks = queueTasks.filter(task=>!openIds.has(task.matterId));
  const queueOverdueTasks = useMemo(() => queueTasks.filter((task) => openIds.has(task.matterId) && taskUrgencyWeight(task.due, today) >= 100), [queueTasks, today, openIds]);
  const queueTodayTasks = useMemo(() => queueTasks.filter((task) => openIds.has(task.matterId) && taskUrgencyWeight(task.due, today) === 90), [queueTasks, today, openIds]);
  const queueGarrickTasks = useMemo(() => queueTasks.filter((task) => openIds.has(task.matterId) && /garrick/i.test(task.owner) && taskUrgencyWeight(task.due, today) < 90), [queueTasks, today, openIds]);
  const queueDougTasks = useMemo(() => queueTasks.filter((task) => openIds.has(task.matterId) && /doug/i.test(task.owner) && taskUrgencyWeight(task.due, today) < 90), [queueTasks, today, openIds]);
  const queueRiskWarnings = useMemo(() => buildWarnings(openMatters, [], milestones, thresholds, today)
    .filter(warning => warning.severity === 'high'), [openMatters, milestones, thresholds, today]);
  const queueStaleWaiting = useMemo(() => waitingOn
    .filter((item) => countWaitingAgeDays(item.age) > 7 && queueIds.has(item.matterId))
    .sort((a, b) => countWaitingAgeDays(b.age) - countWaitingAgeDays(a.age)), [queueIds, waitingOn]);
  const queueTodayEvents = useMemo(() => events
    .filter((item) => localDay(item.startsAt) === today && (!item.matterId || openIds.has(item.matterId))), [events, today, openIds]);

  const currentDay = today;
  const eventBuckets = useMemo(() => {

    const base = events.filter(item => item.matterId === selectedMatter?.id);
    const now = new Date();
    const today: typeof base = [];
    const upcoming: typeof base = [];
    const undated: typeof base = [];

    for (const event of base) {
      if (!event.startsAt) {
        undated.push(event);
        continue;
      }
      const date = new Date(event.startsAt);
      if (localDay(date) === currentDay) today.push(event);
      else if (date.getTime() > now.getTime()) upcoming.push(event);
    }

    return { today, upcoming, undated };
  }, [events, selectedMatter, currentDay]);

  function go(view: View) {
    dismissCompletion();
    setActiveView(view);
    setShowNewMatter(false);
    setCaptureNotice('');
    requestAnimationFrame(()=>{pageTitle.current?.focus({preventScroll:true});window.scrollTo(0,0);});
  }

  function openCapture(id?:string){
    setCaptureMismatch(!!queueTaskTitle.trim()&&!!id&&id!==captureId);
    if(!queueTaskTitle.trim()) {
      setQueueTaskMatterId(id && openIds.has(id)?id:'');
      setQueueTaskOwner('Garrick');
      setQueueTaskDue('');setQueueTaskTime('');
    }
    setCaptureError(false);
    setCaptureNotice('');
    capture.current?.showModal();
  }

  function selectMatter(matterId?:string, destination:Section = 'Overview', taskId?:string, focus?:string) {
    if(!matterId)return;
    const change=()=>{
      dismissCompletion();
      if(matterId!==selectedMatter?.id) {
        setNewTaskTitle('');setNewTaskTime('');setNewTaskDue('');setNewTaskOwner('Garrick');
        contactSave.reset();waitingSave.reset();moneySave.reset();setValueDraft(undefined);
        clearContact();
        setActivityForm({type:'note',summary:''});setEventIssue('');setEditingEventId(null);setEventForm({title:'',kind:'Event',date:'',time:''});
        setEditingMoneyId(null);setMoneyForm({status:'',amount:'',next:''});
        setEditingWaitingId(null);setWaitingForm({subject:'',waitingOn:'',age:'',next:''});
      }
      requestMatterFocus(taskId?'workspace-task-'+taskId:focus);setSection(destination);setShowNewMatter(false);
      setSelectedMatterId(matterId);setActiveView('mission');
      if (!taskId && !focus) requestAnimationFrame(()=>window.scrollTo(0,0));
    };
    if(unsavedForms && matterId!==selectedMatter?.id) {
      setConfirmAction({title:'Switch matters?',confirmLabel:'Discard draft and switch',message:'This will discard unsaved forms for '+(selectedMatter?.client || 'the unavailable file')+'. Unfinished matter notes will stay in this tab.',action:change});
    }else change();
  }

  async function submitTask() {
    if (!selectedMatter || !newTaskTitle.trim()) return;
    const due = newTaskDue ? (newTaskTime ? `${newTaskDue}T${newTaskTime}:00` : `${newTaskDue}T09:00:00`) : 'No due date';
    if (await createTask({ matterId: selectedMatter.id, title: newTaskTitle.trim(), owner: newTaskOwner, due, priority: 'medium', status: 'open' }, 'matter')) {
      setNewTaskTitle('');
      setNewTaskDue('');
      setNewTaskTime('');
    }
  }

  async function submitQueueTask() {
    const matterId = captureId;
    if (!matterId || !queueTaskTitle.trim() || captureMismatch) return;
    const due = queueTaskDue ? queueTaskDue+'T'+(queueTaskTime||'09:00')+':00' : 'No due date';

    setCaptureError(false);
    if (await createTask({ matterId, title: queueTaskTitle.trim(), owner: queueTaskOwner || 'Garrick', due, priority: 'medium', status: 'open' }, 'queue')) {
      setCaptureNotice('Task saved for '+queueTaskOwner+' · '+openMatters.find(m=>m.id===matterId)?.client);
      setCaptureMismatch(false);setQueueTaskTitle('');setQueueTaskMatterId('');setQueueTaskDue('');setQueueTaskTime('');capture.current?.close();
    }else setCaptureError(true);
  }

  const taskCreationBlocked = !taskSaves.ready || taskSaves.busy || taskSaves.recovery.length >= 32 || taskSaves.creation !== 'idle';
  const taskActionBlocked = (id: string) => !taskSaves.ready || taskSaves.busy || taskSaves.recovery.length >= 32 || taskSaves.recovery.some(pending => pending.id === id);
  async function readTaskSave(id: string) {
    const pending = taskSaves.recovery.find(row => row.id === id);
    if (await recoverTaskSave(id) && pending?.kind === 'create') {
      if (pending.source === 'queue') setQueueTaskTitle('');
      else if (pending.source === 'matter') { setNewTaskTitle(''); setNewTaskDue(''); setNewTaskTime(''); }
    }
  }

  async function submitMatter() {
    if (!matterForm.title.trim() || !matterForm.client.trim()) return;
    if (savingIntake || unconfirmedIntake || invalidIntake) return;
    setSavingIntake(true);
    const created = await createMatter(matterForm);
    setSavingIntake(false);
    if (!created) {setUnconfirmedIntake(true);return;}
    setSearch('');setStageFilter('all');setPriorityFilter('all');
    setMatterForm({ title: '', client: '', stage: 'Intake', priority: 'medium', status: '', owner: 'Garrick', nextAction: '', blocker: '', projectedValue: '', incidentDate: '', statute: '', claimNumber: '', adjusterName: '', adjusterPhone: '' });
    setShowNewMatter(false);
  }

  async function submitEvent() {
    if (!eventForm.title.trim() || !selectedMatter || savingEvent) return;
    if (eventForm.time && !eventForm.date) { setEventIssue('Choose a date for this time.');return; }
    let startsAt:string|undefined;
    if (eventForm.date) {
      try { startsAt = taskCreationDue(eventForm.date+'T'+(eventForm.time||'09:00')+':00'); }
      catch {setEventIssue('Check the date and time in your local time zone.');return;}
    }
    setSavingEvent(true);
    setEventIssue('');
    const data={title:eventForm.title.trim(),kind:eventForm.kind.trim()||'Event',startsAt};
    const ok=editingEventId?await updateEvent(editingEventId,data):await createEvent({matterId:selectedMatter.id,...data});
    setSavingEvent(false);
    if(!ok){setEventIssue('Save unconfirmed. Check case events and the calendar before retrying.');return;}
    setEditingEventId(null);
    setEventForm({title:'',kind:'Event',date:'',time:''});
  }

  function askConfirm(title: string, message: string, action: () => void) {
    setConfirmAction({ title, message, action });
  }

  function runConfirmedAction() {
    const pending = confirmAction;
    setConfirmAction(null);
    pending?.action();
  }

  return (
    <ReviewLayer><main className="workspace-shell" data-view={activeView}>
      <a href="#workspace-content" className="workspace-skip">Skip to workspace</a>
      {confirmAction ? (
        <ConfirmationDialog
          title={confirmAction.title} confirmLabel={confirmAction.confirmLabel}
          message={confirmAction.message}
          onCancel={() => setConfirmAction(null)}
          onConfirm={runConfirmedAction}
        />
      ) : null}
      <aside className="workspace-sidebar" aria-label="Workspace navigation">
        <div className="workspace-brand" aria-label="GAMESQ Mission Control">
          <span className="workspace-logo"><Image src="/Lettermark-RGB.png" alt="" width={84} height={84} priority /></span>
          <span><strong>GAMESQ</strong><small>Mission Control</small></span>
        </div>

        <DeskSearch open={(id,taskId)=>selectMatter(id,taskId?'Tasks':'Overview',taskId)} go={go} add={()=>openCapture()}/>
        <nav className="workspace-navigation" aria-label="Workspace views">
          {(Object.keys(views) as View[]).map(key=><button key={key} onClick={()=>go(key)} aria-pressed={activeView===key}>
            <Icon name={key}/><span>{views[key]}</span>
          </button>)}
        </nav>
        <div className="workspace-sidebar-footer"><span>GAMESQ, PLC</span><p>Good People Hire Lawyers.<br/>Be Fair to Yourself.</p></div>
        <div className="workspace-account"><span>{attorney?'Garrick':'Doug'}</span><button onClick={()=>drafts.hasDrafts||unsavedForms||unsavedElsewhere||pendingWrites
          ? setConfirmAction({title:drafts.hasDrafts?'Leave unfinished notes?':'Leave unfinished edits?',message:'Signing out will clear all drafts and any unconfirmed changes in this tab. Cancel to finish them first.',confirmLabel:'Sign out and clear drafts',action:signOut})
          : void signOut()}>Sign out</button></div>
      </aside>
      <dialog className="desk-dialog desk-capture" ref={capture} aria-label="New task">
        <header><h2>New task</h2><button type="button" aria-label="Close task" onClick={()=>capture.current?.close()}><Icon name="close"/></button></header>
        <p>Confirm the matter before saving. All tasks are shared.</p>
        {captureMismatch&&<p role="alert">This draft belongs to a different file. Close it to keep it, or clear it before adding a task on another file.</p>}
        <form onSubmit={e=>{e.preventDefault();void submitQueueTask();}} className="desk-capture-form">
         <label>Matter<select disabled={captureMismatch||taskCreationBlocked} value={captureId} onChange={(e) => setQueueTaskMatterId(e.target.value)} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Task matter"><option value="">Choose matter</option>{openMatters.map((matter) => <option key={matter.id} value={matter.id}>{matter.client} — {matter.title}</option>)}</select></label>
         <label>Next action<input disabled={taskCreationBlocked} value={queueTaskTitle} onChange={(e) => setQueueTaskTitle(e.target.value)} placeholder="Next action" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Next action" /></label>
         <label>Owner<select disabled={taskCreationBlocked} value={queueTaskOwner} onChange={(e) => setQueueTaskOwner(e.target.value)} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Task owner"><option>Garrick</option><option>Doug</option></select></label>
         <label>Due date<input disabled={taskCreationBlocked} type="date" value={queueTaskDue} onChange={(e) => {setQueueTaskDue(e.target.value);if(!e.target.value)setQueueTaskTime('');}} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Task due date" /></label>
         {queueTaskDue&&<>
           <label>Due time<input disabled={taskCreationBlocked} type="time" aria-label="Task due time" value={queueTaskTime}
             onChange={e=>setQueueTaskTime(e.target.value)}/></label>
           <span className="task-time-hint">{queueTaskTime?'Local time':'Defaults to 9 AM'} · {Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
         </>}
                <button disabled={captureMismatch || taskCreationBlocked || !captureId || !queueTaskTitle.trim()} type="submit" className="rounded-xl bg-gam-orange px-5 py-2 text-sm font-semibold text-white">Add Task</button>

        </form>
        {(captureError || taskCreationBlocked) && <p role="status">{taskSaves.busy?'Checking task…':'Save unavailable. Close to check task status before retrying.'}</p>}
        {queueTaskTitle&&<button type="button" className="desk-clear" disabled={taskCreationBlocked} onClick={()=>{setCaptureMismatch(false);setQueueTaskTitle('');setQueueTaskMatterId('');setQueueTaskDue('');setQueueTaskTime('');}}>Clear draft</button>}
      </dialog>
      <div id="workspace-content" className="workspace-content flex flex-col gap-6" tabIndex={-1}>
        <header className="workspace-header">
          <div className="workspace-header-body">
            <div>
              <p className="workspace-eyebrow">{new Date(today+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'})}</p>
              <h1 tabIndex={-1} ref={pageTitle}>{views[activeView]}</h1>
            </div>
            <div className="desk-actions">
              {activeView==='directory' && <button onClick={()=>setShowNewMatter(v=>!v)}>{showNewMatter?'Close intake':'New matter'}</button>}
              <button className="desk-primary" onClick={()=>openCapture(activeView==='mission'?selectedMatter?.id:undefined)}><Icon name="add"/>New task</button>
            </div>
          </div>
        </header>
        <DraftShelf drafts={drafts} matters={matters} editing={activeView==='mission'&&section==='History'?selectedMatter?.id:undefined}
          open={id=>selectMatter(id,'History',undefined,'matter-note-editor')}/>
        {captureNotice&&<p role="status" className="desk-success">{captureNotice}<button aria-label="Dismiss" onClick={()=>setCaptureNotice('')}><Icon name="close"/></button></p>}
        {(!lastCompletion||saveStatus.message!=='Task save verified.')&&<SaveStatusBanner status={saveStatus} />}
        <SaveGuard/>
        <CompletionReceipt/>
        <ReviewNotice/>
        {!taskSaves.ready || taskSaves.busy || taskSaves.recovery.length > 0 || taskSaves.error ? (
          <section className="workspace-card" aria-label="Task save status" role="status">
            <p>{taskSaves.error || (!taskSaves.ready ? 'Checking task save availability…' : taskSaves.busy ? 'Task save or read is pending. Task actions are temporarily unavailable.' : 'A task save needs confirmation. Read it again before another task attempt.')}</p>
            {!taskSaves.ready ? <button disabled={taskSaves.busy} type="button" className="mt-3 rounded-xl border px-4 py-2" onClick={() => void recoverTaskSave('')}>Check task recovery</button> : null}
            {taskSaves.recovery.map(pending => <div key={pending.id} className="mt-3 flex flex-wrap items-center gap-3"><span>{tasks.find(task => task.id === pending.id)?.title || 'New task'} · {pending.kind === 'create' ? 'creation' : 'status'} unconfirmed</span><button disabled={taskSaves.busy} type="button" className="rounded-xl border px-4 py-2" onClick={() => void readTaskSave(pending.id)}>Read task again</button></div>)}
          </section>
        ) : null}


        {activeView === 'queue' ? (
          <div className="space-y-6">
            <div id="team-queue" tabIndex={-1}><Commitments today={today} open={selectMatter} blocked={taskActionBlocked} agenda={()=>go('agenda')}/></div>
            {attorney && <DailyBrief today={today} onTask={openCapture} open={(id,destination)=>{
              if(destination==='Care') {
                selectMatter(id,'Overview',undefined,'care-review');
              } else if(destination==='History') {
                selectMatter(id,'History',undefined,'contact-timeline');
              } else selectMatter(id,destination);
            }}
              flags={queueOverdueTasks.length}
              dueToday={queueTodayTasks.length + queueTodayEvents.length} />}

            <Agenda today={today} open={selectMatter} add={openCapture} compact/>
            <div>
            <Card title="Daily Action Queue" subtitle="Check the firm calendar independently. Dates and tasks here depend on recorded entries.">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-4"><div className="text-xs uppercase tracking-[0.18em] text-red-300">Deadline risk</div><div className="mt-2 text-3xl font-semibold text-gam-blue">{queueRiskWarnings.length + queueOverdueTasks.length}</div><div className="mt-1 text-xs text-gam-blue/60">{queueOverdueTasks.length} overdue task{queueOverdueTasks.length === 1 ? '' : 's'}</div></div>
                <div className="rounded-2xl border border-gam-orange/20 bg-gam-orange/5 p-4"><div className="text-xs uppercase tracking-[0.18em] text-gam-orange">Due today</div><div className="mt-2 text-3xl font-semibold text-gam-blue">{queueTodayTasks.length + queueTodayEvents.length}</div><div className="mt-1 text-xs text-gam-blue/60">{queueTodayTasks.length} task{queueTodayTasks.length === 1 ? '' : 's'} · {queueTodayEvents.length} event{queueTodayEvents.length === 1 ? '' : 's'}</div></div>
                <div className="rounded-2xl border border-gam-peach/20 bg-gam-peach/10 p-4"><div className="text-xs uppercase tracking-[0.18em] text-gam-orange">Waiting too long</div><div className="mt-2 text-3xl font-semibold text-gam-blue">{queueStaleWaiting.length}</div><div className="mt-1 text-xs text-gam-blue/60">More than seven days old</div></div>
                <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/5 p-4"><div className="text-xs uppercase tracking-[0.18em] text-emerald-500">Assigned work</div><div className="mt-2 text-3xl font-semibold text-gam-blue">{queueGarrickTasks.length + queueDougTasks.length}</div><div className="mt-1 text-xs text-gam-blue/60">Upcoming and undated tasks</div></div>
              </div>
            </Card>
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <Card title="Dates to verify" subtitle="Check these flags against the official calendar.">
                <div className="space-y-3">
                  {queueRiskWarnings.map((warning, index) => <button key={`${warning.matterId}-${index}`} onClick={() => selectMatter(warning.matterId)} className="w-full rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-left"><p className="text-xs uppercase tracking-[0.18em] text-red-300">{warning.label}</p><p className="mt-1 text-sm font-semibold text-gam-blue">{warning.detail}</p></button>)}
                  {!queueRiskWarnings.length && <p className="p-4 text-sm">No high-priority date flags on open matters.</p>}
                </div>
              </Card>
              {closedTasks.length>0 && <Card title="Open tasks on closed files" subtitle="Review before marking complete. Excluded from active work.">
                <div className="space-y-2">
                  {closedTasks.map(task=><button key={task.id} type="button" className="w-full rounded-xl border border-slate-200 p-3 text-left"
                    onClick={()=>selectMatter(task.matterId,'Tasks',task.id)}>
                    <b>{task.title}</b><span className="block text-sm">{task.matter?.client} · {task.owner} · {formatDateDisplay(task.due)}</span>
                  </button>)}
                </div>
              </Card>}
              <Card title="Waiting on others" subtitle="Items that need a follow-up, escalation, or a new deadline.">
                <div className="space-y-3">
                  {queueStaleWaiting.map((item) => <button key={item.id} onClick={() => selectMatter(item.matterId)} className="w-full rounded-2xl border border-gam-peach/30 bg-gam-peach/10 p-4 text-left"><div className="flex items-center justify-between gap-3"><p className="text-sm font-semibold text-gam-blue">{item.subject}</p><span className="text-xs font-semibold text-gam-orange">{item.age}</span></div><p className="mt-1 text-xs text-gam-blue/60">Waiting on {item.waitingOn} · Next: {item.next || 'Set a follow-up step'}</p></button>)}
                  {!queueStaleWaiting.length ? <p className="rounded-xl bg-white/70 p-4 text-sm text-gam-blue/65">No waiting item is more than seven days old.</p> : null}
                </div>
              </Card>

              <Card title="Assigned work" subtitle="Upcoming and undated work. Keep case evaluation with Garrick.">
                <div className="grid gap-5 md:grid-cols-2">
                  <div><h3 className="text-xs uppercase tracking-[0.18em] text-gam-orange">Garrick</h3><div className="mt-3 space-y-3">{queueGarrickTasks.map((task) => <div key={task.id} className="flex gap-2 rounded-2xl border border-gam-blue/10 bg-white/70 p-3"><button onClick={() => selectMatter(task.matterId)} className="min-w-0 flex-1 text-left"><p className="text-sm font-semibold text-gam-blue">{task.title}</p><p className="mt-1 text-xs text-gam-blue/60">{task.matter?.client} · {formatTaskDue(task.due)}</p></button><button disabled={taskActionBlocked(task.id)} onClick={() => updateTaskStatus(task.id, 'done')} className="self-start text-xs font-semibold text-emerald-600">Done</button></div>)}{!queueGarrickTasks.length ? <p className="text-sm text-gam-blue/55">No upcoming Garrick task.</p> : null}</div></div>
                  <div><h3 className="text-xs uppercase tracking-[0.18em] text-gam-orange">Doug</h3><div className="mt-3 space-y-3">{queueDougTasks.map((task) => <div key={task.id} className="flex gap-2 rounded-2xl border border-gam-blue/10 bg-white/70 p-3"><button onClick={() => selectMatter(task.matterId)} className="min-w-0 flex-1 text-left"><p className="text-sm font-semibold text-gam-blue">{task.title}</p><p className="mt-1 text-xs text-gam-blue/60">{task.matter?.client} · {formatTaskDue(task.due)}</p></button><button disabled={taskActionBlocked(task.id)} onClick={() => updateTaskStatus(task.id, 'done')} className="self-start text-xs font-semibold text-emerald-600">Done</button></div>)}{!queueDougTasks.length ? <p className="text-sm text-gam-blue/55">No upcoming Doug task.</p> : null}</div></div>
                </div>
              </Card>
            </div>


          </div>
        ) : activeView==='agenda' ? (<>
          <Agenda today={today} open={selectMatter} add={openCapture}/>
          <details className="workspace-section"><summary>All open tasks and dependencies</summary>
<Card title={panels.triage.title} subtitle={panels.triage.subtitle}>
              {warnings.length ? <div className="mb-4 space-y-2">{warnings.map((warning, idx) => <button key={`${warning.matterId}-${idx}`} onClick={() => selectMatter(warning.matterId)} className={`w-full rounded-xl border px-3 py-2 text-left ${warning.severity === 'high' ? 'border-red-500/40 bg-red-500/10 text-red-100' : 'border-orange-500/40 bg-orange-500/10 text-orange-100'}`}><div className="text-xs uppercase tracking-[0.18em]">{warning.label}</div><div className="mt-1 text-sm">{warning.detail}</div></button>)}</div> : null}
              <div className="space-y-3">
                {triageTasks.map((task) => {
                  const matter = matters.find((item) => item.id === task.matterId);
                  return (
                    <button key={task.id} onClick={() => selectMatter(task.matterId)} className={`w-full rounded-2xl border p-4 text-left transition hover:scale-[1.01] hover:border-gam-blue/20 ${severityClasses(task.priority)} ${selectedMatterId === task.matterId ? 'ring-1 ring-gam-peach/70' : ''}`}>
                      <div className="flex items-center justify-between gap-3"><p className="text-sm font-semibold">{task.title}</p><span className="rounded-full border border-gam-blue/10 px-2 py-1 text-[10px] uppercase tracking-[0.2em] text-gam-blue/70">{task.priority}</span></div>
                      <p className="mt-2 text-sm text-gam-blue/75">{matter?.title}</p>
                      <div className="mt-3 flex items-center justify-between text-xs text-gam-blue/60"><span>Owner: {task.owner}</span><span>{formatTaskDue(task.due)}</span></div>
                    </button>
                  );
                })}
              </div>
            </Card>

<Card title={panels.waiting.title} subtitle={panels.waiting.subtitle}>
              <div className="space-y-3">
                {waitingOn
                  .filter((item) => filteredMatters.some((matter) => matter.id === item.matterId))
                  .map((item) => (
                    <button
                      key={item.id}
                      onClick={() => selectMatter(item.matterId)}
                      className="w-full rounded-2xl border border-gam-blue/10 bg-white/70 p-4 text-left transition hover:border-gam-blue/20 hover:bg-gam-sky/55"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-gam-blue">{item.subject}</p>
                        <span className="text-xs uppercase tracking-[0.18em] text-gam-peach">{item.age}</span>
                      </div>
                      <p className="mt-2 text-sm text-gam-blue/65">{matters.find((matter) => matter.id === item.matterId)?.title}</p>
                      <p className="mt-3 text-xs uppercase tracking-[0.18em] text-gam-blue/45">Next: {item.next}</p>
                    </button>
                  ))}
              </div>
            </Card>

          </details>
        </>) : activeView==='directory' ? (<>
        <section className="workspace-card desk-find" aria-label="Find matters">
<div className="workspace-filters" data-expanded={expandedFilters}>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search client, claim or matter" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Search client, claim or matter" />
            <button type="button" className="desk-filter-toggle" aria-expanded={expandedFilters} onClick={()=>setExpandedFilters(v=>!v)}>{expandedFilters?'Hide filters':'Filters'}{(stageFilter!=='all'||priorityFilter!=='all'||showArchived)?' •':''}</button>
            <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value as 'all' | Stage)} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Stage filter"><option value="all">all stages</option><option>Intake</option><option>Treatment</option><option>Demand</option><option>Litigation</option><option>Resolution</option></select>
            <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as 'all' | Matter['priority'])} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Priority filter"><option value="all">all priorities</option><option>critical</option><option>high</option><option>medium</option><option>low</option></select>
            <button onClick={() => setShowArchived((current) => !current)} className={`rounded-xl px-3 py-2 text-sm font-medium transition ${showArchived ? 'bg-white text-gam-night' : 'border border-gam-blue/10 bg-white/70 text-gam-blue/70 hover:border-gam-blue/20 hover:bg-gam-sky/55'}`}>{showArchived ? 'Hide archived matters' : 'Show archived matters'}</button>
          </div>
</section>

{showNewMatter ? (
<Card title="New Matter Intake" subtitle="Enter the client and case details." className="border-gam-peach/20">
            <fieldset disabled={savingIntake} className="workspace-new-form grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <input value={matterForm.title} onChange={(e) => setMatterForm({ ...matterForm, title: e.target.value })} placeholder="Matter title" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none placeholder:text-gam-blue/35" aria-label="Matter title" />
              <input value={matterForm.client} onChange={(e) => setMatterForm({ ...matterForm, client: e.target.value })} placeholder="Client name" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none placeholder:text-gam-blue/35" aria-label="Client name" />
              <select value={matterForm.stage} onChange={(e) => setMatterForm({ ...matterForm, stage: e.target.value as Stage })} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Matter stage"><option>Intake</option><option>Treatment</option><option>Demand</option><option>Litigation</option><option>Resolution</option></select>
              <select value={matterForm.priority} onChange={(e) => setMatterForm({ ...matterForm, priority: e.target.value as Matter['priority'] })} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Matter priority"><option>critical</option><option>high</option><option>medium</option><option>low</option></select>
              <input value={matterForm.owner} onChange={(e) => setMatterForm({ ...matterForm, owner: e.target.value })} placeholder="Owner" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Owner" />
              <input value={matterForm.status} onChange={(e) => setMatterForm({ ...matterForm, status: e.target.value })} placeholder="Status" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Status" />
              <input value={matterForm.nextAction} onChange={(e) => setMatterForm({ ...matterForm, nextAction: e.target.value })} placeholder="Next action" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Next action" />
              <input value={matterForm.blocker} onChange={(e) => setMatterForm({ ...matterForm, blocker: e.target.value })} placeholder="Blocker" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Blocker" />
              <input aria-invalid={invalidIntake} inputMode="decimal" value={matterForm.projectedValue} onChange={(e) => setMatterForm({ ...matterForm, projectedValue: e.target.value })} placeholder="Projected value" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Projected value" />
              <input value={matterForm.claimNumber} onChange={(e) => setMatterForm({ ...matterForm, claimNumber: e.target.value })} placeholder="Claim number" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Claim number" />
              <input value={matterForm.adjusterName} onChange={(e) => setMatterForm({ ...matterForm, adjusterName: e.target.value })} placeholder="Adjuster name" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Adjuster name" />
              <input value={matterForm.adjusterPhone} onChange={(e) => setMatterForm({ ...matterForm, adjusterPhone: e.target.value })} placeholder="Adjuster phone" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Adjuster phone" />
              <input type="date" value={matterForm.incidentDate} onChange={(e) => setMatterForm({ ...matterForm, incidentDate: e.target.value })} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Incident date" />
              <input type="date" value={matterForm.statute} onChange={(e) => setMatterForm({ ...matterForm, statute: e.target.value })} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Statute date" />
              {unconfirmedIntake&&<p role="alert">Creation unconfirmed. Check the directory before retrying. <button type="button" onClick={()=>setUnconfirmedIntake(false)}>I checked the directory</button></p>}
               {invalidIntake&&<p className="amount-warning" role="alert">{amountHelp}</p>}
              <button disabled={savingIntake||unconfirmedIntake||invalidIntake} onClick={submitMatter} className="rounded-xl bg-gam-orange px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110">Create Matter</button>
            </fieldset>
          </Card>
) : null}


<Card className="workspace-directory" title={directoryMatters.length+" listed"} subtitle={directoryMatters.filter(isOpenMatter).length+" open · "+directoryMatters.filter(m=>!isOpenMatter(m)).length+" closed or inactive"}>
            <div className="mb-4 flex flex-wrap gap-3">
              <select value={directorySort} onChange={(e) => setDirectorySort(e.target.value as DirectorySort)} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Sort matters">
                <option value="priority">sort: priority</option>
                <option value="statute">sort: statute</option>
                <option value="client">sort: client</option>
                <option value="value">sort: value</option>
              </select>
              <div className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue/70"><button onClick={()=>{setStageFilter('all');setPriorityFilter('all');setSearch('');setShowArchived(false);}}>Clear filters</button></div>
            </div>
            <MatterDirectory matters={directoryMatters} tasks={tasks} today={today} sort={directorySort} onOpen={selectMatter} />
          </Card>

        </>) : activeView==='mission' ? (
<div className="workspace-client-area">
<Card title={panels.detail.title} subtitle={panels.detail.subtitle} className="workspace-client-card border-gam-peach/20">
              {/* Recreate the entire file subtree for a new matter. Never reuse an editor across clients. */}
              {selectedMatter ? <div key={selectedMatter.id} className="space-y-5">
                <div className="rounded-2xl border border-gam-peach/20 bg-gam-orange/5 p-4">
                  <MatterHeading matter={selectedMatter} tasks={selectedTasks} today={today}
                    contact={()=>selectMatter(selectedMatter.id,'Overview',undefined,'client-contact-title')}
                    openTask={taskId=>selectMatter(selectedMatter.id,'Tasks',taskId)}
                    archive={() => setConfirmAction({title:selectedMatter.archived?'Restore matter?':'Archive matter?',message:selectedMatter.client+' · '+(selectedMatter.archived?'Return this matter to the directory.':'Remove this case from the active list and hide its open tasks. Verify outstanding dates first.'),confirmLabel:selectedMatter.archived?'Restore matter':'Archive matter',action:()=>void updateMatter(selectedMatter.id,{archived:!selectedMatter.archived,archivedAt:selectedMatter.archived?undefined:new Date().toISOString()})})} />
                  <nav className="workspace-matter-nav" aria-label="Matter sections">
                    {sections.map(s=><button key={s} type="button" aria-pressed={section===s} onClick={()=>setSection(s)}>{s}{s==='Tasks'?' · '+selectedTasks.length:''}</button>)}
                  </nav>
                </div>
                {section==='Overview' && <>
                  <ClientContactSummary reviewFirst={requiresContactReview(selectedMatter,activity,today)}
                    onHistory={()=>selectMatter(selectedMatter.id,'History',undefined,'contact-timeline')} contacts={selectedContacts} onAdd={()=>{setSection('Details');requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('#matter-add-contact input')?.focus());}} />

                  <CaseHandoff matter={selectedMatter} today={today} onFollowUp={openCapture}
                    onTask={taskId=>selectMatter(selectedMatter.id,'Tasks',taskId)}
                    onHistory={()=>selectMatter(selectedMatter.id,'History')}
                    onRecords={()=>selectMatter(selectedMatter.id,'Dates & records',undefined,'care-records')}/>
                  {attorney&&<CareReview matter={selectedMatter} today={today}/>}
                  <div className="workspace-case-snapshot mt-4">
                    <div className="rounded-xl border border-gam-blue/10 bg-white/75 p-3"><div className="text-[11px] uppercase tracking-[0.2em] text-gam-blue/45">Claim Number</div><div className="mt-2 text-sm font-semibold text-gam-blue">{selectedMatter.claimNumber || '—'}</div></div>
                    <div className="rounded-xl border border-gam-blue/10 bg-white/75 p-3"><div className="text-[11px] uppercase tracking-[0.2em] text-gam-blue/45">Crash Date</div><div className="mt-2 text-sm font-semibold text-gam-blue">{formatDateDisplay(selectedMatter.incidentDate)}</div></div>
                    <div className="rounded-xl border border-gam-blue/10 bg-white/75 p-3"><div className="text-[11px] uppercase tracking-[0.2em] text-gam-blue/45">Adjuster</div><div className="mt-2 text-sm font-semibold text-gam-blue">{selectedMatter.adjusterName || '—'}</div></div>
                    <div className="rounded-xl border border-gam-blue/10 bg-white/75 p-3"><div className="text-[11px] uppercase tracking-[0.2em] text-gam-blue/45">Adjuster Phone</div><div className="mt-2 text-sm font-semibold text-gam-blue">{selectedMatter.adjusterPhone || '—'}</div></div>
                  </div>

                <div className="grid gap-3 md:grid-cols-2 text-xs uppercase tracking-[0.18em] text-gam-blue/45">
                  <div className="rounded-xl border border-gam-blue/10 bg-white/70 p-3">Statute: <span className="text-gam-blue/75">{formatDateDisplay(selectedMatter.statute)}</span></div>
                  <div className="rounded-xl border border-gam-blue/10 bg-white/70 p-3">Last activity: <span className="text-gam-blue/75 normal-case tracking-normal">{selectedMatter.lastActivity}</span></div>
                </div>

                    <div><h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Open Tasks</h4><div className="mt-3 space-y-3">{selectedTasks.length ? selectedTasks.map((task) => <div key={task.id} className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4"><div className="flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-gam-blue">{task.title}</p><p className="mt-1 text-xs uppercase tracking-[0.18em] text-gam-blue/45">{task.owner} • {formatTaskDue(task.due)}</p></div><div className="flex gap-2">{task.status !== 'done' ? <button disabled={taskActionBlocked(task.id)} onClick={() => updateTaskStatus(task.id, 'done')} className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs uppercase tracking-[0.18em] text-emerald-300">Done</button> : null}{task.status === 'open' ? <button disabled={taskActionBlocked(task.id)} onClick={() => updateTaskStatus(task.id, 'in_progress')} className="rounded-full border border-sky-400/30 bg-sky-400/10 px-3 py-1 text-xs uppercase tracking-[0.18em] text-sky-200">Start</button> : null}<button disabled={taskActionBlocked(task.id)} onClick={() => { askConfirm('Delete task?', 'This task will be removed from the selected matter.', () => void deleteTask(task)); }} className="rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1 text-xs uppercase tracking-[0.18em] text-red-200">Delete</button></div></div></div>) : <p className="text-sm text-gam-blue/55">No open tasks attached to this matter yet.</p>}</div></div>

                    <div><h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Waiting On</h4><div className="mt-3 space-y-3">{selectedWaiting.length ? selectedWaiting.map((item) => <div key={item.id} className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold text-gam-blue">{item.subject}</p><p className="mt-1 text-sm text-gam-blue/65">Waiting on {item.waitingOn}</p><p className="mt-3 text-xs uppercase tracking-[0.18em] text-gam-blue/45">Age {item.age} • Next {item.next}</p></div><div className="flex gap-2"><button disabled={waitingSave.locked} onClick={(event) => { waitingEditor.openerRef.current = event.currentTarget; setEditingWaitingId(item.id); setWaitingForm({ subject: item.subject, waitingOn: item.waitingOn, age: item.age, next: item.next }); }} className="rounded-xl border border-sky-400/30 bg-sky-400/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-sky-200">Edit</button><button disabled={waitingSave.locked||editingWaitingId===item.id} onClick={() => { askConfirm('Delete waiting item?', 'This waiting item will be removed from the selected matter.', () => void deleteWaitingItem(item.id)); }} className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-red-200">Delete</button></div></div></div>) : <p className="text-sm text-gam-blue/55">Nothing outstanding.</p>}</div></div>

              {selectedMoney ? (
                <div className="mt-5 rounded-2xl border border-gam-peach/20 bg-gam-orange/5 p-4">
                  <div className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Selected matter finance</div>
                  <div className="mt-2 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-gam-blue">{selectedMatter?.title}</p>
                      <p className="mt-1 text-sm text-gam-blue/65">{selectedMoney.status}</p>
                    </div>
                    <div className="text-lg font-semibold text-emerald-300">{selectedMoney.amount}</div>
                  </div>
                </div>
              ) : null}

                </>}
                {section==='Details' && <>
                  <div className="workspace-case-fields mt-4">
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Stage</div><select value={selectedMatter.stage} onChange={(e) => updateMatter(selectedMatter.id, { stage: e.target.value as Stage })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none"><option>Intake</option><option>Treatment</option><option>Demand</option><option>Litigation</option><option>Resolution</option></select></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Priority</div><select value={selectedMatter.priority} onChange={(e) => updateMatter(selectedMatter.id, { priority: e.target.value as Matter['priority'] })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none"><option>critical</option><option>high</option><option>medium</option><option>low</option></select></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Owner</div><input value={selectedMatter.owner} onChange={(e) => updateMatter(selectedMatter.id, { owner: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="workspace-field-wide rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Status</div><input value={selectedMatter.status} onChange={(e) => updateMatter(selectedMatter.id, { status: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="workspace-field-wide rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Next Action</div><input value={selectedMatter.nextAction} onChange={(e) => updateMatter(selectedMatter.id, { nextAction: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="workspace-field-wide rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Blocker</div><input value={selectedMatter.blocker ?? ''} onChange={(e) => updateMatter(selectedMatter.id, { blocker: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" placeholder="None currently" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Claim Number</div><input value={selectedMatter.claimNumber ?? ''} onChange={(e) => updateMatter(selectedMatter.id, { claimNumber: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" placeholder="Carrier claim number" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Incident Date</div><input type="date" value={selectedMatter.incidentDate || ''} onChange={(e) => updateMatter(selectedMatter.id, { incidentDate: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="workspace-field-wide rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Adjuster Name</div><input value={selectedMatter.adjusterName ?? ''} onChange={(e) => updateMatter(selectedMatter.id, { adjusterName: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" placeholder="Assigned adjuster" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Adjuster Phone</div><input value={selectedMatter.adjusterPhone ?? ''} onChange={(e) => updateMatter(selectedMatter.id, { adjusterPhone: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" placeholder="Direct line" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Statute</div><input type="date" value={selectedMatter.statute || ''} onChange={(e) => updateMatter(selectedMatter.id, { statute: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Projected Value</div><input value={valueDraft??selectedMatter.value.replace(/[$,]/g, '')}
                      onChange={e=>setValueDraft(e.target.value)} aria-invalid={invalidProjection} inputMode="decimal"
                      onKeyDown={e=>{if(e.key==='Escape')setValueDraft(undefined);if(e.key==='Enter')e.currentTarget.blur();}}
                      onBlur={()=>{
                        if(valueDraft===undefined||invalidProjection)return;
                        const amount=parseMoneyAmount(valueDraft);
                        void updateMatter(selectedMatter.id,{value:amount==null?'':amount.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:Number.isInteger(amount)?0:2})});
                        setValueDraft(undefined);
                      }} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" />
                      {invalidProjection&&<span className="amount-warning block" role="alert">Not saved. {amountHelp}</span>}</label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Source Type</div><input value={selectedMatter.sourceType ?? ''} onChange={(e) => updateMatter(selectedMatter.id, { sourceType: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" placeholder="Referral / YouTube / Search" /></label>
                    <label className="workspace-field-wide rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Source Detail</div><input value={selectedMatter.sourceDetail ?? ''} onChange={(e) => updateMatter(selectedMatter.id, { sourceDetail: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" placeholder="Former client / Google Maps / etc." /></label>
                    <label className="workspace-field-wide rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.2em] text-gam-blue/45">Campaign</div><input value={selectedMatter.campaign ?? ''} onChange={(e) => updateMatter(selectedMatter.id, { campaign: e.target.value })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" placeholder="Campaign or content source" /></label>
                  </div>

                    <div id="matter-add-contact" tabIndex={-1} className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4"><h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Add Contact</h4><fieldset disabled={contactSave.locked} className="workspace-workflow-fields mt-3"><input value={contactForm.name} onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })} placeholder="Name" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Name" /><select value={contactForm.role} onChange={(e) => setContactForm({ ...contactForm, role: e.target.value as Contact['role'] })} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Contact role"><option value="client">client</option><option value="adjuster">adjuster</option><option value="provider">provider</option><option value="defense_counsel">defense counsel</option><option value="court">court</option><option value="witness">witness</option><option value="other">other</option></select><input value={contactForm.phone} onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })} placeholder="Phone" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Phone" /><input value={contactForm.email} onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })} placeholder="Email" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Email" /></fieldset>
                      <EntryWarning entry={contactSave} clear={clearContact}/>
                      <button disabled={contactSave.busy||!contactForm.name.trim()} onClick={()=>void contactSave.submit(
                        id=>createContact({id,matterId:selectedMatter.id,...contactForm}),clearContact
                      )} className="mt-3 rounded-xl bg-gam-orange px-4 py-2 text-sm font-semibold text-white">
                        {contactSave.busy?'Saving contact…':contactSave.failed?'Retry contact':'Add Contact'}</button></div>

                    <div><h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Contacts</h4><div className="mt-3 space-y-3">{selectedContacts.map((contact) => <div key={contact.id} className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4"><p className="text-sm font-semibold text-gam-blue">{contact.name}</p><p className="mt-1 text-xs uppercase tracking-[0.18em] text-gam-blue/45">{contact.role.replace('_', ' ')}</p>{(contact.phone || contact.email) ? <p className="mt-2 text-sm text-gam-blue/65">{contact.phone ?? contact.email}</p> : null}</div>)}</div></div>

                </>}
                {section==='Tasks' && <>
                    <div><h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Open Tasks</h4><div className="mt-3 space-y-3">{selectedTasks.length ? selectedTasks.map((task) => <div key={task.id} id={'workspace-task-'+task.id} tabIndex={-1} aria-label={task.title} className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4"><div className="flex items-center justify-between gap-3"><div><p className="text-sm font-semibold text-gam-blue">{task.title}</p><p className="mt-1 text-xs uppercase tracking-[0.18em] text-gam-blue/45">{task.owner} • {formatTaskDue(task.due)}</p></div><div className="flex gap-2">{task.status !== 'done' ? <button disabled={taskActionBlocked(task.id)} onClick={() => updateTaskStatus(task.id, 'done')} className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs uppercase tracking-[0.18em] text-emerald-300">Done</button> : null}{task.status === 'open' ? <button disabled={taskActionBlocked(task.id)} onClick={() => updateTaskStatus(task.id, 'in_progress')} className="rounded-full border border-sky-400/30 bg-sky-400/10 px-3 py-1 text-xs uppercase tracking-[0.18em] text-sky-200">Start</button> : null}<button disabled={taskActionBlocked(task.id)} onClick={() => { askConfirm('Delete task?', 'This task will be removed from the selected matter.', () => void deleteTask(task)); }} className="rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1 text-xs uppercase tracking-[0.18em] text-red-200">Delete</button></div></div></div>) : <p className="text-sm text-gam-blue/55">No open tasks attached to this matter yet.</p>}</div></div>
                    <div className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4"><h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Quick Add Task</h4><div className="workspace-task-form mt-3">
<label className="workspace-form-field workspace-field-wide"><span>Task title</span><input disabled={taskCreationBlocked} value={newTaskTitle} onChange={(e) => setNewTaskTitle(e.target.value)} placeholder="Task title" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none placeholder:text-gam-blue/35" aria-label="Task title" /></label>
<label className="workspace-form-field workspace-field-wide"><span>Owner</span><input disabled={taskCreationBlocked} value={newTaskOwner} onChange={(e) => setNewTaskOwner(e.target.value)} placeholder="Owner" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none placeholder:text-gam-blue/35" aria-label="Owner" /></label>
<label className="workspace-form-field"><span>Due date</span><input disabled={taskCreationBlocked} type="date" value={newTaskDue} onChange={(e) => setNewTaskDue(e.target.value)} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Task due date" /></label>
<label className="workspace-form-field"><span>Due time</span><input disabled={taskCreationBlocked} type="time" value={newTaskTime} onChange={(e) => setNewTaskTime(e.target.value)} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Task due time" /></label>
<button disabled={taskCreationBlocked} onClick={submitTask} className="rounded-xl bg-gam-orange px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110">Add</button>
</div></div>

                    <div><h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Waiting On</h4><div className="mt-3 space-y-3">{selectedWaiting.length ? selectedWaiting.map((item) => <div key={item.id} className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold text-gam-blue">{item.subject}</p><p className="mt-1 text-sm text-gam-blue/65">Waiting on {item.waitingOn}</p><p className="mt-3 text-xs uppercase tracking-[0.18em] text-gam-blue/45">Age {item.age} • Next {item.next}</p></div><div className="flex gap-2"><button disabled={waitingSave.locked} onClick={(event) => { waitingEditor.openerRef.current = event.currentTarget; setEditingWaitingId(item.id); setWaitingForm({ subject: item.subject, waitingOn: item.waitingOn, age: item.age, next: item.next }); }} className="rounded-xl border border-sky-400/30 bg-sky-400/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-sky-200">Edit</button><button disabled={waitingSave.locked||editingWaitingId===item.id} onClick={() => { askConfirm('Delete waiting item?', 'This waiting item will be removed from the selected matter.', () => void deleteWaitingItem(item.id)); }} className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-red-200">Delete</button></div></div></div>) : <p className="text-sm text-gam-blue/55">Nothing outstanding.</p>}</div></div>
                    <div onKeyDown={waitingEditor.onKeyDown} className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4"><h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">{editingWaitingId ? 'Edit Waiting Item' : 'Add Waiting Item'}</h4><fieldset disabled={waitingSave.locked} className="workspace-workflow-fields mt-3"><input ref={waitingEditor.subjectRef} value={waitingForm.subject} onChange={(e) => setWaitingForm({ ...waitingForm, subject: e.target.value })} placeholder="Subject" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Subject" /><input value={waitingForm.waitingOn} onChange={(e) => setWaitingForm({ ...waitingForm, waitingOn: e.target.value })} placeholder="Waiting on" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Waiting on" /><input value={waitingForm.age} onChange={(e) => setWaitingForm({ ...waitingForm, age: e.target.value })} placeholder="Age label" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Age label" /><input value={waitingForm.next} onChange={(e) => setWaitingForm({ ...waitingForm, next: e.target.value })} placeholder="Next step" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Next step" /></fieldset>
                      <EntryWarning entry={waitingSave} clear={clearWaiting}/>
                      <div className="mt-3 flex gap-2">
                        <button disabled={waitingSave.busy||!waitingForm.subject.trim()} onClick={()=>void waitingSave.submit(
                          id=>editingWaitingId?updateWaitingItem(editingWaitingId,waitingForm):createWaitingItem({id,matterId:selectedMatter.id,...waitingForm}),clearWaiting
                        )} className="rounded-xl bg-gam-orange px-4 py-2 text-sm font-semibold text-white">
                          {waitingSave.busy?'Saving…':waitingSave.failed?'Retry waiting item':editingWaitingId?'Save Waiting Item':'Add Waiting Item'}</button>
                        {editingWaitingId&&!waitingSave.locked&&<button onClick={waitingEditor.cancel} className="rounded-xl border border-gam-blue/10 bg-white/70 px-4 py-2 text-sm text-gam-blue/70">Cancel</button>}
                      </div></div>

                </>}
                {section==='History' && <div className="workspace-activity">
                  {attorney&&isOpenMatter(selectedMatter)&&<CommunicationEntry emailDates={recordedEmailDates(activity, selectedMatter.id)} matter={selectedMatter} today={today} onSave={createActivity}/>}
                  <ContactTimeline matter={selectedMatter} today={today} onFollowUp={openCapture}/>
                  {touchState==='unconfirmed' && <p className="brief-alert" role="alert">Activity save unconfirmed. Reload and check the history before trying again.</p>}
                  <MatterHistory matter={selectedMatter} onFollowUp={openCapture}/>
              <div className="mt-4 rounded-2xl border border-gam-blue/10 bg-white/70 p-4">
                <h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Add Activity</h4>
                <div className="mt-3 grid gap-3">
                  <select value={activityForm.type} onChange={(e) => setActivityForm({ ...activityForm, type: e.target.value as ActivityItem['type'] })} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Activity type">
                    <option value="note">note</option>
                    <option value="call">call</option>
                    <option value="email">email</option>
                    <option value="deadline">deadline</option>
                    <option value="demand">demand</option>
                    <option value="filing">filing</option>
                    <option value="settlement">settlement</option>
                  </select>
                  <textarea value={activityForm.summary} onChange={(e) => setActivityForm({ ...activityForm, summary: e.target.value })} placeholder="Summary" className="min-h-24 rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Summary" />
                </div>
                <button
                  disabled={!activityForm.summary.trim() || touchState!=='idle'}
                  onClick={async() => {
                    const draft=activityForm;
                    if(await createActivity({matterId:selectedMatter.id,...draft})) {
                      setActivityForm(value=>value===draft ? {type:'note',summary:''} : value);
                    }
                  }}
                  className="mt-3 rounded-xl bg-gam-orange px-4 py-2 text-sm font-semibold text-white"
                >
                  Add Activity
                </button>
              </div>

                  <NoteEditor matter={selectedMatter} drafts={drafts} confirmDiscard={action=>setConfirmAction({
                    title:'Discard this draft?',message:'This removes the unfinished note for '+selectedMatter.client+' from this tab. Saved notes will stay in the file.',
                    confirmLabel:'Discard draft',action})}/>

                    <div><h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Matter Notes</h4><div className="mt-3 space-y-3">{selectedMatter.notes.map((note) => <div key={note.id} className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4 text-sm text-gam-blue/80"><div className="flex items-start justify-between gap-3"><div>{note.body}</div><button onClick={() => { askConfirm('Delete note?', 'This note will be permanently removed from the selected matter.', () => void deleteMatterNote(note.id)); }} className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-red-200">Delete</button></div></div>)}</div></div>

                </div>}
                {section==='Dates & records' && <>
                {attorney && <ResponseReview matter={selectedMatter} response={selectedMilestone?.discoveryResponsesDueAt}/>}
                <div className="rounded-2xl border border-gam-blue/10 bg-white/70 p-4">
                  <h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Matter Milestones</h4>

                  <details className="workspace-section" open={selectedMatter.stage!=='Litigation'&&selectedMatter.stage!=='Resolution'}><summary>Intake, care &amp; demand</summary>
                  <div className="workspace-workflow-fields mt-3">
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Lead Created</div><input type="date" value={selectedMilestone?.leadCreatedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { leadCreatedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Letter of Rep Sent</div><input type="date" value={selectedMilestone?.letterOfRepSentAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { letterOfRepSentAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">2-Week Adjuster Notice</div><input type="date" value={selectedMilestone?.adjusterNotice2WeekAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { adjusterNotice2WeekAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">30-Day Adjuster Notice</div><input type="date" value={selectedMilestone?.adjusterNotice30DayAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { adjusterNotice30DayAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">60-Day Adjuster Notice</div><input type="date" value={selectedMilestone?.adjusterNotice60DayAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { adjusterNotice60DayAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">90-Day Adjuster Notice</div><input type="date" value={selectedMilestone?.adjusterNotice90DayAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { adjusterNotice90DayAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Retainer Sent</div><input type="date" value={selectedMilestone?.retainerSentAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { retainerSentAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Retainer Signed</div><input type="date" value={selectedMilestone?.retainerSignedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { retainerSignedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Records Ordered</div><input id="care-records" type="date" value={selectedMilestone?.recordsFirstOrderedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { recordsFirstOrderedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Records Received</div><input type="date" value={selectedMilestone?.recordsReceivedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { recordsReceivedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl border border-gam-orange/20 bg-gam-orange/5 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/55">All Medical Records Received</div><div className="mt-3 flex items-center gap-3"><input type="checkbox" checked={selectedMilestone?.medicalRecordsComplete ?? false} onChange={(e) => updateMatterMilestone(selectedMatter.id, { medicalRecordsComplete: e.target.checked, medicalRecordsCompleteAt: e.target.checked ? new Date().toISOString() : '' })} className="h-5 w-5 accent-gam-orange" /><span className="text-sm font-semibold text-gam-blue">{selectedMilestone?.medicalRecordsComplete ? 'Complete' : 'Not yet confirmed'}</span></div><p className="mt-2 text-xs text-gam-blue/55">{selectedMilestone?.medicalRecordsCompleteAt ? `Confirmed ${formatDateDisplay(selectedMilestone.medicalRecordsCompleteAt)}` : 'Confirm only after the complete chart is in hand.'}</p></label>
                    <label className="rounded-xl border border-gam-orange/20 bg-gam-orange/5 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/55">All Medical Bills Received</div><div className="mt-3 flex items-center gap-3"><input type="checkbox" checked={selectedMilestone?.medicalBillsComplete ?? false} onChange={(e) => updateMatterMilestone(selectedMatter.id, { medicalBillsComplete: e.target.checked, medicalBillsCompleteAt: e.target.checked ? new Date().toISOString() : '' })} className="h-5 w-5 accent-gam-orange" /><span className="text-sm font-semibold text-gam-blue">{selectedMilestone?.medicalBillsComplete ? 'Complete' : 'Not yet confirmed'}</span></div><p className="mt-2 text-xs text-gam-blue/55">{selectedMilestone?.medicalBillsCompleteAt ? `Confirmed ${formatDateDisplay(selectedMilestone.medicalBillsCompleteAt)}` : 'Confirm only after all bills are in hand.'}</p></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Demand Sent</div><input type="date" value={selectedMilestone?.demandSentAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { demandSentAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">First Offer</div><input type="date" value={selectedMilestone?.firstOfferAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { firstOfferAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                  </div>

                  </details>
                  <details className="workspace-section" open={selectedMatter.stage==='Litigation'}><summary>Litigation & deadlines</summary>
                  <div className="workspace-workflow-fields mt-3">
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Complaint Filed</div><input type="date" value={selectedMilestone?.complaintFiledAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { complaintFiledAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Service Completed</div><input type="date" value={selectedMilestone?.serviceCompletedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { serviceCompletedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Defendant Answer Received</div><input type="date" value={selectedMilestone?.defendantAnswerReceivedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { defendantAnswerReceivedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Disclosure Statement Sent</div><input type="date" value={selectedMilestone?.disclosureStatementSentAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { disclosureStatementSentAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">First Discovery Sent</div><input type="date" value={selectedMilestone?.firstDiscoverySentAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { firstDiscoverySentAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Discovery Responses Due</div>{attorney && selectedMilestone?.discoveryResponsesDueAt && <span className="text-xs text-slate-600">Editing here changes only the response. For a related task, use Move dates together above when available.</span>}<input aria-label="Discovery Responses Due" type="date" value={selectedMilestone?.discoveryResponsesDueAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { discoveryResponsesDueAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Depositions Completed</div><input type="date" value={selectedMilestone?.depositionsCompletedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { depositionsCompletedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Mediation Scheduled</div><input type="date" value={selectedMilestone?.mediationScheduledAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { mediationScheduledAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Mediation Completed</div><input type="date" value={selectedMilestone?.mediationCompletedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { mediationCompletedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Trial Date</div><input type="date" value={selectedMilestone?.trialDate?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { trialDate: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                  </div>
                  <div className="mt-5 rounded-2xl border border-gam-blue/10 bg-gam-sky/35 p-4">
                    <h5 className="text-xs uppercase tracking-[0.2em] text-gam-blue/60">Deadline Engine</h5>
                    <div className="workspace-workflow-fields mt-3">
                      {selectedLitigationDeadlines.map((deadline) => (
                        <div key={deadline.label} className={`rounded-xl border p-3 ${deadline.status === 'overdue' ? 'border-gam-orange/60 bg-gam-orange/10' : deadline.status === 'soon' ? 'border-gam-peach/70 bg-gam-peach/20' : deadline.status === 'complete' ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-gam-blue/10 bg-white/75'}`}>
                          <div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">{deadline.label}</div>
                          <div className="mt-2 text-sm font-semibold text-gam-blue">{formatDateDisplay(deadline.due)}</div>
                          <div className="mt-1 text-[11px] uppercase tracking-[0.16em] text-gam-orange">{deadline.status}</div>
                          <div className="mt-2 text-xs text-gam-blue/60">{deadline.detail}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  </details>
                  <details className="workspace-section" open={selectedMatter.stage==='Resolution'}><summary>Settlement & payment</summary>
                  <div className="workspace-workflow-fields mt-3">
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Settlement Reached</div><input type="date" value={selectedMilestone?.settlementReachedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { settlementReachedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Settlement Paperwork Received</div><input type="date" value={selectedMilestone?.settlementPaperworkReceivedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { settlementPaperworkReceivedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Settlement Paperwork Sent Back</div><input type="date" value={selectedMilestone?.settlementPaperworkSentAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { settlementPaperworkSentAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Settlement Check Received</div><input type="date" value={selectedMilestone?.settlementCheckReceivedAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { settlementCheckReceivedAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                    <label className="rounded-xl bg-white/70 p-3"><div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">Client Check Sent</div><input type="date" value={selectedMilestone?.clientCheckSentAt?.slice(0, 10) ?? ''} onChange={(e) => updateMatterMilestone(selectedMatter.id, { clientCheckSentAt: e.target.value || undefined })} className="mt-2 w-full border-0 bg-transparent text-sm text-gam-blue outline-none" /></label>
                  </div>

                  </details>
                </div>

<Card className="workspace-calendar" title="Case events" subtitle="Only events attached to this matter appear here.">
              {(['today','upcoming','undated'] as const).map(group=><div className="event-block" key={group}>
                <h4>{group==='today'?'Today':group==='upcoming'?'Upcoming':'Undated'}</h4>
                {!eventBuckets[group].length && <p>No {group==='undated'?'undated ':group==='upcoming'?'upcoming ':''}events{group==='today'?' today':''}.</p>}
                {eventBuckets[group].map(item=><div key={item.id} className="event-row" tabIndex={-1} id={"case-event-"+item.id}>
                  <span><strong>{item.title}</strong><small>{item.time||'Date not set'} · {item.type}</small></span>
                  <button disabled={savingEvent} onClick={()=>{
                    setEventIssue('');setEditingEventId(item.id);setEventForm(editEventFormValue(item));
                    requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('#event-editor input')?.focus());
                  }}>Edit</button>
                  <button disabled={savingEvent} onClick={()=>askConfirm('Delete event?',item.title+' will be removed from this matter.',()=>{
                    if(editingEventId===item.id){setEditingEventId(null);setEventForm({title:'',kind:'Event',date:'',time:''});}
                    void deleteEvent(item.id);
                  })}>Delete</button>
                </div>)}
              </div>)}
              <fieldset disabled={savingEvent} id="event-editor" className="mt-4 rounded-2xl border border-gam-blue/10 bg-white/70 p-4">
                <h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">{editingEventId?'Edit event':'Add event'}</h4>
                <p className="desk-sub">Times are local. A date without a time uses 9 AM. Undated events stay in this file.</p>
                {eventIssue&&<p role="alert">{eventIssue}</p>}
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <input value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} placeholder="Event title" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Event title" />
                  <input value={eventForm.kind} onChange={(e) => setEventForm({ ...eventForm, kind: e.target.value })} placeholder="Type" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Type" />
                  <input type="date" value={eventForm.date} onChange={(e) => setEventForm({ ...eventForm, date: e.target.value })} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Event date" />
                  <input type="time" value={eventForm.time} onChange={(e) => setEventForm({ ...eventForm, time: e.target.value })} className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Event time" />
                </div>
                <div className="mt-3 flex gap-2"><button onClick={submitEvent} className="rounded-xl bg-gam-orange px-4 py-2 text-sm font-semibold text-white">{editingEventId ? 'Save Event' : 'Add Event'}</button>{editingEventId ? <button onClick={() => { setEventIssue(''); setEditingEventId(null); setEventForm({ title: '', kind: 'Event', date: '', time: '' }); }} className="rounded-xl border border-gam-blue/10 bg-white/70 px-4 py-2 text-sm text-gam-blue/70">Cancel</button> : null}</div>
              </fieldset>
            </Card>

                <div className="workspace-workflow-fields">
                  {selectedTiming.map((item) => (
                    <div key={item.label} className="rounded-xl border border-gam-blue/10 bg-white/70 p-3">
                      <div className="text-xs uppercase tracking-[0.18em] text-gam-blue/45">{item.label}</div>
                      <div className="mt-2 text-lg font-semibold text-gam-blue">{item.display}</div>
                    </div>
                  ))}
                </div>

                </>}
                {section==='Money' && <>
                  {attorney&&<NetComparison/>}
<Card title="Matter payments" subtitle="Track amounts, status and next steps.">
              <div className="space-y-3">
                {money
                  .filter((row) => row.matterId === selectedMatter.id)
                  .map((row) => (
                    <div key={row.id} className="flex items-center gap-2">
                      <button
                        onClick={() => selectMatter(row.matterId)}
                        className="flex-1 rounded-2xl border border-emerald-400/20 bg-emerald-400/5 p-4 text-left transition hover:border-emerald-300/40 hover:bg-emerald-400/10"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm font-semibold text-gam-blue">{matters.find((matter) => matter.id === row.matterId)?.title}</p>
                          <span className="text-sm font-semibold text-emerald-300">{row.amount}</span>
                        </div>
                        <p className="mt-2 text-sm text-gam-blue/65">{row.status}</p>
                        <p className="mt-3 text-xs uppercase tracking-[0.18em] text-gam-blue/45">Next: {row.next}</p>
                      </button>
                      <button disabled={moneySave.locked}
                        onClick={() => {
                          setEditingMoneyId(row.id);
                          setMoneyForm({ status: row.status, amount: row.amount.replace(/[$,]/g, ''), next: row.next });
                        }}
                        className="rounded-xl border border-sky-400/30 bg-sky-400/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-sky-200"
                      >
                        Edit
                      </button>
                      <button disabled={moneySave.locked||editingMoneyId===row.id}
                        onClick={() => {
                          askConfirm('Delete money item?', 'This money item will be removed from Money Radar.', () => void deleteMoneyItem(row.id));
                        }}
                        className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs uppercase tracking-[0.18em] text-red-200"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
              </div>

              

              <div className="mt-4 rounded-2xl border border-gam-blue/10 bg-white/70 p-4">
                <h4 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">{editingMoneyId ? 'Edit Money Item' : 'Add Money Item'}</h4>
                <fieldset disabled={moneySave.locked} className="mt-3 grid min-w-0 gap-3">
                  <input value={moneyForm.status} onChange={(e) => setMoneyForm({ ...moneyForm, status: e.target.value })} placeholder="Status" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Status" />
                  <input inputMode="decimal" aria-invalid={invalidAmount} value={moneyForm.amount} onChange={(e) => setMoneyForm({ ...moneyForm, amount: e.target.value })} placeholder="Amount" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Amount" />
                  <input value={moneyForm.next} onChange={(e) => setMoneyForm({ ...moneyForm, next: e.target.value })} placeholder="Next step" className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue outline-none" aria-label="Next step" />
                </fieldset>
                {invalidAmount&&<p role="alert" className="amount-warning">{amountHelp}</p>}
                <EntryWarning entry={moneySave} clear={clearMoney}/>
                <div className="mt-3 flex gap-2">
                  <button disabled={moneySave.busy||invalidAmount||!moneyForm.status.trim()}
                    onClick={()=>void moneySave.submit(
                      id=>editingMoneyId?updateMoneyItem(editingMoneyId,moneyForm):createMoneyItem({id,matterId:selectedMatter.id,...moneyForm}),clearMoney
                    )} className="rounded-xl bg-gam-orange px-4 py-2 text-sm font-semibold text-white">
                    {moneySave.busy?'Saving…':moneySave.failed?'Retry money item':editingMoneyId?'Save Money Item':'Add Money Item'}
                  </button>
                  {editingMoneyId&&!moneySave.locked&&<button onClick={clearMoney} className="rounded-xl border border-gam-blue/10 bg-white/70 px-4 py-2 text-sm text-gam-blue/70">Cancel</button>}
                </div>
              </div>
            </Card>

                </>}
              </div> : <div className="p-4">
                {selectedMatterId ? <p role="alert">This file is unavailable. Its forms are paused. Check access or choose another matter.</p> :
                  <p>Choose a file from Matters to begin.</p>}
                <button type="button" className="mt-3 rounded-xl border px-4 py-3" onClick={()=>go('directory')}>Browse matters</button>
              </div>}
            </Card>
          </div>
        ) : (
          <>
<section className="workspace-analytics space-y-6" aria-labelledby="workspace-analytics-title">
<h2 id="workspace-analytics-title" className="text-xl font-semibold text-gam-blue">Open matters</h2>
<div className="workspace-summary"><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
    {summaryStats.map(stat=><button key={stat.label} type="button" aria-pressed={stat.label===focusStat} onClick={()=>setFocusStat(stat.label===focusStat?'':stat.label)}>
      <span>{stat.label}</span><b>{stat.value}</b><small>{stat.delta}</small>
    </button>)}
</div></div>
{focusStat&&<Card title={focusStat} subtitle="Select a row to open the file."><div className="desk-payments">
  {drilldown.map((row,i)=><button key={row.id+i} onClick={()=>selectMatter(row.id)}><b>{row.name} · {row.owner}</b><span>{row.action}</span><strong>{row.age}</strong></button>)}
  {drilldown.length===0&&<p>No matching entries on open matters.</p>}</div></Card>}
{attorney && <Readiness today={today} open={selectMatter} onTask={id=>openCapture(id)}/>}
{attorney && <RecordsAging today={today} open={id=>selectMatter(id,'Dates & records',undefined,'care-records')} onTask={id=>openCapture(id)}/>}
<Card title="Payment follow-up" subtitle="Recorded line items across unarchived matters. These are not cash receipts.">
<div className="desk-payments">{money.filter(item=>queueIds.has(item.matterId)).map(item=>
  <button key={item.id} onClick={()=>selectMatter(item.matterId)}><b>{matters.find(m=>m.id===item.matterId)?.client}</b><span>{item.status} · {item.next||'Check status'}</span><strong>{item.amount || 'Not recorded'}</strong></button>)}
  {!money.some(item=>queueIds.has(item.matterId))&&<p>No payment entries on unarchived matters.</p>}</div>
</Card>
<div className="workspace-analytics-details">
<Card title={panels.pipeline.title} subtitle={panels.pipeline.subtitle}>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                {pipeline.map((stage) => (
                  <button key={stage.stage} onClick={()=>{setStageFilter(stage.stage);setSearch('');setPriorityFilter('all');setShowArchived(false);go('directory');}} className="rounded-2xl border border-gam-blue/10 bg-white/[0.04] p-4 text-left transition hover:border-gam-blue/20 hover:bg-gam-sky/60">
                    <div className="flex items-center justify-between"><h3 className="text-base font-semibold text-gam-blue">{stage.stage}</h3><span className="text-2xl font-semibold text-gam-sky">{stage.count}</span></div>

                    <p className="mt-1 text-sm text-gam-blue/65">{stage.stuck} with recorded blockers</p>
                  </button>
                ))}
              </div>
            </Card>
<div className="workspace-card">
                <h3 className="text-xs uppercase tracking-[0.22em] text-gam-blue/45">Source Performance</h3>
                <div className="mt-3 space-y-3">
                  {sourceKpis.length ? (
                    sourceKpis.map((source) => (
                      <div key={source.source} className="rounded-xl border border-gam-blue/10 bg-white/70 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="text-sm font-semibold text-gam-blue">{source.source}</div>
                          <div className="text-sm font-semibold text-emerald-300">${source.pipelineValue.toLocaleString()}</div>
                        </div>
                        <div className="mt-2 text-xs text-gam-blue/60">
                          {source.matterCount} matters • Lead→Sign {source.avgLeadToSign !== null ? `${source.avgLeadToSign}d` : '—'} • File Age {source.avgFileAge !== null ? `${source.avgFileAge}d` : '—'}
                        </div>
                        <div className="mt-1 text-xs text-gam-blue/45">
                          Records→Demand {source.avgRecordsToDemand !== null ? `${source.avgRecordsToDemand}d` : '—'} • Demand→Offer {source.avgDemandToOffer !== null ? `${source.avgDemandToOffer}d` : '—'}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-sm text-gam-blue/55">No source data yet.</div>
                  )}
                </div>

</div></div>
<details className="workspace-section"><summary>Cycle times and performance</summary>
<div className="workspace-kpis grid gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
          {kpis.map((kpi) => (
            <div key={kpi.label} className="rounded-2xl border border-gam-blue/10 bg-gradient-to-br from-white/95 to-gam-sky/65 p-4 shadow-glow">
              <div className="text-xs uppercase tracking-[0.18em] text-gam-blue/55">{kpi.label}</div>
              <div className="mt-2 text-2xl font-semibold text-gam-blue">{kpi.value}</div>
              <div className="mt-2 text-xs text-gam-blue/60">{kpi.detail}</div>
            </div>
          ))}
        </div>

</details><details className="workspace-section"><summary>Review thresholds</summary>
<Card title="KPI Thresholds" subtitle="Adjust the thresholds used to flag risk">
<div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <label className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue">Unsigned retainer days<input type="number" value={thresholds.unsignedRetainerDays} onChange={(e) => setThresholds({ ...thresholds, unsignedRetainerDays: Number(e.target.value) || 0 })} className="mt-2 w-full border-0 bg-transparent text-gam-blue outline-none" /></label>
            <label className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue">Records → demand days<input type="number" value={thresholds.recordsToDemandDays} onChange={(e) => setThresholds({ ...thresholds, recordsToDemandDays: Number(e.target.value) || 0 })} className="mt-2 w-full border-0 bg-transparent text-gam-blue outline-none" /></label>
            <label className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue">Demand without offer days<input type="number" value={thresholds.demandWithoutOfferDays} onChange={(e) => setThresholds({ ...thresholds, demandWithoutOfferDays: Number(e.target.value) || 0 })} className="mt-2 w-full border-0 bg-transparent text-gam-blue outline-none" /></label>
            <label className="rounded-xl border border-gam-blue/10 bg-white/70 px-3 py-2 text-sm text-gam-blue">Days since logged activity<input type="number" value={thresholds.staleMatterDays} onChange={(e) => setThresholds({ ...thresholds, staleMatterDays: Number(e.target.value) || 0 })} className="mt-2 w-full border-0 bg-transparent text-gam-blue outline-none" /></label>
          </div>
</Card>

</details>
</section>
          </>
        )}
        <div id="agenda-reminders" tabIndex={-1} hidden={activeView!=='agenda'}>
          {activeView==='agenda' && <ReminderStatus/>}
          <AgendaAlerts today={today} visible={activeView==='agenda'}/>
        </div>
      </div>
    </main></ReviewLayer>
  );
}
