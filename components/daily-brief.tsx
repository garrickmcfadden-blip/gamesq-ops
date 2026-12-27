'use client';
import { CarrierReview } from '@/components/carrier-review';
import { CallPlan } from '@/components/call-plan';
import { requiresContactReview } from '@/lib/call-plan';

import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { latestInboundSinceAttempt } from '@/lib/communication-entry';
import { useMissionControl } from '@/lib/store';
import { dayGap, localDay } from '@/lib/calendar-day';
import { FileCheck, type CheckView } from './file-check';
import type { IdentityCheck } from '@/lib/file-identity';
import { useRestoreReview } from './review-position';
import { checkFiles } from '@/lib/file-check';
import type { Contact, EventItem, Matter } from '@/lib/types';
import { buildBrief, clientCallList, nextWeekdayAfter, type CallView, reminders, touchLabels, type BriefRow, type Reminder, type TouchKind } from '@/lib/daily-brief';

export function useLocalDay() {
  const [day, setDay] = useState(() => localDay(new Date())!);
  useEffect(() => {
    const tick = () => setDay(localDay(new Date())!);
    const timer = window.setInterval(tick, 30000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return day;
}

const fmt = (day?: string) => day ? new Date(day+'T12:00:00Z').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
}) : 'Unknown';

function clientPhone(contacts: Contact[], id: string) {
  const linked = contacts.filter(c => c.matterId === id && c.role === 'client');
  const phone = linked.length === 1 ? linked[0].phone?.trim() : undefined;
  const number = phone?.replace(/[\s().-]/g, '');
  return number && /^\+?\d{7,15}$/.test(number) ? { phone, number } : undefined;
}

function shortTitle(title: string, client: string) {
  const name = client.trim().toLowerCase();
  const text = title?.trim() || '';
  if (!name || !text.toLowerCase().startsWith(name)) return text;
  const rest = text.slice(name.length);
  return /^[\s:|·–—-]/.test(rest) || !rest ? rest.replace(/^[\s:|·–—-]+/, '') : text;
}

function todaysItems(row: BriefRow, events: EventItem[], today: string) {
  const items = [
    ...row.tasks.map(t => ({ key: 'task-' + t.id, at: t.due, label: t.title, kind: 'Task' })),
    ...events.filter(e => e.matterId === row.matter.id)
      .map(e => ({ key: 'event-' + e.id, at: e.startsAt, label: e.title, kind: 'Event' })),
  ];
  return items.flatMap(item => {
    if (!item.at || localDay(item.at) !== today) return [];
    const stamp = item.at.length > 10 ? Date.parse(item.at.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')) : undefined;
    const time = stamp === undefined ? '' : new Date(stamp).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return [{ ...item, stamp, time }];
  }).sort((a,b) => (a.stamp ?? Infinity) - (b.stamp ?? Infinity));
}

const lanes = [
  ['attention', 'Needs attention'], ['contact', 'Client calls'],
  ['review', 'Attorney review'], ['promises', 'My dated tasks'], ['all', 'All open'],
] as const;
type Lane = typeof lanes[number][0];
const matches = (r: BriefRow, lane: Lane, today: string) =>
  lane === 'all' || r.reasons.some(reason => lane === 'attention'
    ? reason.lane !== 'promises' || (!!reason.day && reason.day <= today)
    : reason.lane === lane);

// Only a task or the firm's contact cadence supports a "late" label.
// An offer date records receipt. A calendar date needs verification.
function timing(reason: BriefRow['reasons'][number] | undefined, today: string) {
  if (!reason) return { label: 'No flag', tone: 'quiet' };
  const { day, lane, reminder } = reason;
  const distance = day && dayGap(today, day);
  if (reminder === 'Check treatment plan') return {label:'Care update',tone:'today'};
  if (typeof distance === 'number') {
    if (lane === 'promises' || (lane === 'contact' && reminder === 'Client check-in')) {
      if (distance < 0) return { label: Math.abs(distance) + (distance === -1 ? ' day late' : ' days late'), tone: 'late' };
      if (distance === 0) return { label: 'Due today', tone: 'today' };
      return { label: distance === 1 ? 'Tomorrow' : 'In ' + distance + ' days', tone: 'future' };
    }
    if (reminder === 'Confirm calendar dates') {
      if (distance <= 0) return { label: distance === 0 ? 'Today' : 'Past date', tone: 'late' };
      return { label: distance === 1 ? 'Tomorrow' : 'In ' + distance + ' days', tone: distance <= 3 ? 'today' : 'future' };
    }
  }
  if (reminder === 'Review offer terms') return { label: 'Offer received', tone: 'today' };
  if (reminder === 'Follow up on client payment') return { label: 'Check received', tone: 'today' };
  if (reminder === 'Return client call') return { label: reason.label === 'Confirm first contact' ? 'First contact' : 'Last attempt', tone: 'today' };
  if (reminder === 'Review carrier update' && day) return { label: reason.label.startsWith('Demand sent') ? 'Demand sent' : 'Last update', tone: 'quiet' };
  return { label: 'Verify', tone: 'quiet' };
}

function moveInBrief(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const buttons = event.currentTarget.closest('.daily-brief')?.querySelectorAll<HTMLButtonElement>('.brief-line');
  if (!buttons?.length) return;
  const index = Array.from(buttons).indexOf(event.currentTarget);
  const destination = event.key === 'ArrowDown' ? Math.min(index + 1, buttons.length - 1)
    : event.key === 'ArrowUp' ? Math.max(index - 1, 0)
    : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : undefined;
  if (destination === undefined) return;
  event.preventDefault();
  buttons[destination].focus();
}

const reviewQuestions = {
  Intake: [
    'Where did this happen? What do both vehicles and the scene show? What evidence could disappear today?',
    'Which coverages have we confirmed in writing? Explain the fee, likely costs and what help would actually add.',
  ],
  Treatment: [
    'What was ordinary for this person before the crash? What now takes longer, requires help or causes pain afterward?',
    'What has the client told their own clinician? Which new report or itemized bill would change the carrier’s understanding?',
  ],
  Demand: [
    'Are the records and bills complete separately? Can I trace each important claim to a dated source?',
    'What is the strongest alternative explanation? What still needs verification before I send anything?',
  ],
  Litigation: [
    'What could disprove my working theory? What would the other side show a jury first?',
    'Which deposition could add new information? What are the likely costs, risks and net benefit for this client?',
  ],
  Resolution: [
    'Which obligations or deductions still need confirmation? Has the client seen what they will receive?',
    'What did we promise about payment and timing? Who will confirm that the client received the funds?',
  ],
};

function Actions({ row, initial, inbound, today, open, onTask, notify }: {
  inbound?: {day:string; label:string};
  initial?: Reminder;
  row: BriefRow;
  today: string;
  onTask: (id:string) => void;
  open: (id: string, section?: 'History'|'Care'|'Tasks'|'Dates & records') => void;
  notify: (message: string) => void;
}) {
  const { taskSaves, createTask, recordTouch, touchState, contacts, activity } = useMissionControl();
  const { matter, history } = row;
  const [kind, setKind] = useState<TouchKind | ''>('');
  const [date, setDate] = useState(today);
  const [due, setDue] = useState('');
  const [reminder, setReminder] = useState<Reminder>(() =>
    initial ??
    row.reasons.find(r => r.lane !== 'promises')?.reminder ?? 'Client check-in');
  const pending = taskSaves.busy || touchState === 'saving';
  const duplicate = !!kind && !!history[kind] && history[kind]! >= date;
  const existing = row.tasks.find(t => t.title.toLowerCase() === reminder.toLowerCase() && localDay(t.due) === due);
  const savingBlocked = pending || !taskSaves.ready || taskSaves.creation !== 'idle' || taskSaves.recovery.length >= 32;
  const call = clientPhone(contacts || [], matter.id);
  const suggested = nextWeekdayAfter(today);
  const retry = row.unansweredSince && row.tasks
    .filter(t => t.title.trim().toLowerCase() === 'return client call')
    .map(t => localDay(t.due)).filter((day): day is string => !!day && day >= today).sort()[0];

  async function saveLog() {
    if (!kind || pending || duplicate || !date || date > today) return;
    const ok = await recordTouch(matter.id, kind, date);
    notify(ok ? matter.client + ' · ' + touchLabels[kind] + ' on ' + fmt(date) + '. Saved to activity.'
      : 'Entry not confirmed. Check the activity log before trying again.');
    if (ok) setKind('');
  }

  async function schedule() {
    if (savingBlocked || existing || !due || due < today) return;
    const ok = await createTask({
      matterId: matter.id, owner: 'Garrick', due: due + 'T09:00:00',
      title: reminder, status: 'open', priority: 'medium',
    }, 'brief');
    notify(ok ? matter.client + ' · ' + reminder + ' saved for Garrick on ' + fmt(due) + '.'
      : 'Task unconfirmed. Check task save status above before trying again.');
    if (ok) setDue('');
  }

  return <div className="brief-expanded" id={'brief-detail-'+matter.id}>
    <div className="brief-answer">
      <p className="brief-kicker">{matter.stage} · Garrick</p>
      <p className="brief-prompt">{row.prompt}</p>
      <p><b>Next action</b> {matter.nextAction || 'Verify the next step.'}</p>
      {matter.blocker && <p><b>Waiting on</b> {matter.blocker}</p>}
      {row.care && <div className="brief-care" data-attention={!!row.care.alert && row.care.alert!=='unknown'}>
        <p><b>{row.care.label}{row.care.day && ' · '+fmt(row.care.day)}</b>{row.care.detail}</p>
        <button type="button" onClick={()=>open(matter.id,'Care')}>Review treatment follow-up <span aria-hidden="true">›</span></button>
      </div>}
      <details className="brief-consider">
        <summary>Questions for this stage</summary>
        {reviewQuestions[matter.stage]?.map(question => <p key={question}>{question}</p>)}
      </details>
      {row.receipt&&<CarrierReview key={'review-'+matter.id} row={row} today={today} open={open}/>}
      <CallPlan key={matter.id} row={row} today={today} onTask={onTask} onHistory={()=>open(matter.id,'History')}/>
      <div className="brief-links">
        <button type="button" onClick={() => open(matter.id)}>Open matter</button>
        {call && !inbound && !requiresContactReview(matter,activity,today) && <a href={'tel:' + call.number}>{call.phone}</a>}
      </div>
    </div>
    <div className="brief-detail">
      {!history.reached && !history.attempted && !row.carrier ?
        <p className="brief-unknown">Conversation, attempt and carrier update dates are unknown.</p> : <dl>
        <div><dt>Last conversation</dt><dd>{fmt(history.reached)}</dd></div>
        <div><dt>Last attempt</dt><dd>{fmt(history.attempted)}</dd></div>
        <div><dt>Carrier update</dt><dd>{fmt(row.carrier)}</dd></div>
      </dl>}
      {row.reasons.length > 0 && <ul>{row.reasons.map((reason,i) =>
        <li key={i}>{reason.label}{reason.day && ' · ' + fmt(reason.day)}</li>)}</ul>}
      <div className="brief-controls">
        <label>Activity to record
          <select disabled={pending} value={kind} onChange={e => setKind(e.target.value as TouchKind | '')}>
            <option value="">Choose what happened</option>
            {Object.entries(touchLabels).map(([key,text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </label>
        <label>Actual date<input type="date" max={today} disabled={pending} value={date} onChange={e => setDate(e.target.value)}/></label>
        <button type="button" disabled={!kind || !date || date > today || duplicate || pending || touchState !== 'idle'} onClick={saveLog}>Log activity</button>
      </div>
      {duplicate && <p role="status">This activity already has an entry on this date or later.</p>}
      <div className="brief-controls">
        <label>Reminder for Garrick
          <select disabled={pending} value={reminder} onChange={e => setReminder(e.target.value as Reminder)}>
            {reminders.map(title => <option key={title}>{title}</option>)}
          </select>
        </label>
        <label>Due at 9 AM local<input type="date" disabled={pending} min={today} value={due} onChange={e => setDue(e.target.value)}/></label>
        <button type="button" disabled={!due || due < today || !!existing || savingBlocked} onClick={schedule}>Set reminder</button>
      </div>
      {row.unansweredSince && <div className="brief-retry">
        {inbound ? <>
          <p>{inbound.label} logged · {fmt(inbound.day)}. Check the entry before calling again.</p>
          <button type="button" className="brief-prefill" onClick={()=>open(matter.id,'History')}>Review contact history</button>
        </> : <p>Last attempt on {fmt(row.unansweredSince)}. No conversation recorded since.</p>}
        {retry ? <p>Return client call already scheduled for {fmt(retry)}.</p>
          : <button type="button" className="brief-prefill" disabled={pending}
            onClick={() => { setReminder('Return client call'); setDue(suggested); }}>
            Try next weekday · {fmt(suggested)}
          </button>}
      </div>}
      {row.nextContact && row.nextContact >= today && (!due || due !== row.nextContact || reminder !== 'Client check-in') &&
        <button type="button" className="brief-prefill" disabled={pending}
          onClick={() => { setReminder('Client check-in'); setDue(row.nextContact!); }}>
          Use next check-in date · {fmt(row.nextContact)}
        </button>}
      {existing && <p role="status">That reminder is already open for this day.</p>}
      <small>Dates and labels go to the shared activity log or task list. Nothing is sent to clients or carriers. Logging activity leaves tasks open.</small>
    </div>
  </div>;
}

export function DailyBrief({ identities, today, open, onTask, flags, dueToday, checkView, setCheckView, scheduleNext }: {
  today: string;
  onTask: (id:string) => void;
  open: (id: string, section?: 'History'|'Care'|'Tasks'|'Dates & records'|'Details', focus?:string) => void;
  identities: ReadonlyMap<string,IdentityCheck>;
  checkView: CheckView;
  setCheckView: (view:CheckView)=>void;
  scheduleNext: (matter:Matter)=>void;
  flags: number;
  dueToday: number;
}) {
  const { matters, milestones, activity, tasks, thresholds, touchState, events, contacts, waitingOn } = useMissionControl();
  const [lane, setLane] = useState<Lane>('attention');
  const [view, setView] = useState<CallView>('now');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(6);
  const [selected, setSelected] = useState('');
  const [notice, setNotice] = useState('');
  const rows = useMemo(() => buildBrief(matters,milestones,activity,tasks,today,thresholds.demandWithoutOfferDays,events,{contacts,waitingOn}),
    [matters,milestones,activity,tasks,today,thresholds.demandWithoutOfferDays,events,contacts,waitingOn]);
  const files = useMemo(()=>checkFiles(rows,tasks,milestones,today,activity,identities),[rows,tasks,milestones,today,activity,identities]);
  useRestoreReview(checkView,setCheckView,files,today);
  const callLists = useMemo(() => ({
    now: clientCallList(rows, 'now', today),
    retry: clientCallList(rows, 'retry', today),
    week: clientCallList(rows, 'week', today),
  }), [rows, today]);
  const inLane = lane === 'contact' ? callLists[view] : rows.filter(r => matches(r, lane, today));
  const filtered = inLane.filter(r => (r.matter.client + ' ' + r.matter.title).toLowerCase().includes(query.trim().toLowerCase()));
  const shown = filtered.slice(0, limit);
  const current = rows.find(r => r.matter.id === selected);
  // Keep the active record in place while its newly saved activity changes filters.
  if (current && !shown.includes(current)) shown.unshift(current);
  const reset = () => { setLimit(6); setSelected(''); setNotice(''); };
  return <section aria-labelledby="brief-heading" className="daily-brief">
    <div className="brief-top">
      <div><p className="brief-kicker">Garrick’s brief</p>
      <h2 id="brief-heading">Who needs you today?</h2></div>
      <a className="brief-jump" href="#team-queue">
        <span><strong>{flags}</strong> overdue</span>
        <span><strong>{dueToday}</strong> due today</span>
        <span className="brief-jump-text">Team totals ↑</span>
      </a>
    </div>
    <div className="brief-tabs" role="group" aria-label="Filter by follow-up">
      {lanes.map(([id,title]) => <button key={id} type="button" aria-pressed={!checkView.active && lane===id} onClick={() => { setCheckView({...checkView,active:false});reset();setLane(id);setView('now');setQuery(''); }}>
        {title} <strong>{id === 'contact' ? new Set([...callLists.now, ...callLists.week]).size :
          rows.filter(r=>matches(r, id, today)).length}</strong>
      </button>)}
      <button type="button" aria-pressed={checkView.active} onClick={()=>{reset();setCheckView({...checkView,active:true});}}>
        File check <strong>{files.filter(file=>file.count).length} flagged</strong>
      </button>
    </div>
    {checkView.active ? <FileCheck identities={identities} files={files} view={checkView} change={setCheckView} today={today} open={open} schedule={scheduleNext}/> : <>
    {lane === 'contact' && <div className="brief-call-views" role="group" aria-label="Client call lists">
      {([['now','Follow up'],['retry','Not reached'],['week','Next 7 days']] as const).map(([id,label]) =>
        <button key={id} type="button" aria-pressed={view===id}
          onClick={() => {reset();setView(id);setQuery('');}}>{label} <b>{callLists[id].length}</b></button>)}
    </div>}
    <div className="brief-tools">
      <p>{lane==='all' ? 'All open matters, including those with no current flag.' :
        lane==='promises' ? 'Matters with dated tasks assigned to you, including future dates.' :
        lane==='contact' && view==='retry' ? 'Attempts without a conversation on or after that date, oldest first. Check history before retrying.' :
        lane==='contact' && view==='week' ? 'Upcoming two-week check-ins, starting tomorrow. Open a row to schedule a reminder.' :
        lane==='contact' ? 'Confirm first contact or verify the last conversation. Routine check-ins are every 14 days.' :
        lane==='review' ? 'Verify offers, calendar dates, records, bills and carrier follow-up.' :
        'Review commitments and offers first. Confirm any unknown call dates.'}</p>
      <input type="search" value={query} placeholder="Find a client or matter" aria-label="Search brief" onChange={e => {reset();setQuery(e.target.value);}}/>
    </div>
    <div role="status">{notice && <p className="brief-notice">{notice}</p>}</div>
    {touchState==='unconfirmed' && <p className="brief-alert" role="alert">Activity save unconfirmed. Reload and check the activity log before logging again.</p>}
    <span className="sr-only" role="status">{filtered.length} matching {filtered.length === 1 ? 'matter' : 'matters'}.</span>
    {shown.length > 0 && <div className="brief-headings" aria-hidden="true">
      <span>Timing</span><span>Client &amp; matter</span><span>What needs attention</span><span>Last contact / next call</span>
    </div>}
    {shown.map(row => {
      const {matter, reasons} = row;
      const expanded = selected===matter.id;
      const inbound = latestInboundSinceAttempt(activity, matter.id, row.unansweredSince, today);
      const relevant = reasons.filter(r => lane==='attention'||lane==='all'||r.lane===lane);
      const primary: BriefRow['reasons'][number] | undefined =
        lane === 'contact' && view === 'week' && row.nextContact
          ? {lane:'contact', label:'Two-week check-in', day:row.nextContact, reminder:'Client check-in',rank:7}
          : (lane === 'contact' && view === 'retry' && relevant.find(r => r.reminder === 'Return client call')) || relevant[0] || reasons[0];
      const extra = reasons.length - (primary && reasons.includes(primary) ? 1 : 0);
      const pinned = !filtered.includes(row);
      const indicator = pinned ? {label:'Updated', tone:'quiet'} : timing(primary, today);
      const knownContact = row.nextContact || row.history.reached;
      const datedTask = reasons.find(r=>r.lane==='promises' && r.day && r.day<=today);
      const overdueContact = row.nextContact && row.nextContact <= today;
      const call = clientPhone(contacts || [], matter.id);
      const title = shortTitle(matter.title, matter.client);
      const schedule = todaysItems(row, events || [], today);
      const discovery = localDay(milestones.find(m => m.matterId === matter.id)?.discoveryResponsesDueAt?.slice(0, 10));
      const showDiscovery = discovery && primary?.label !== 'Discovery response date · check calendar' &&
        (schedule.length > 0 || reasons.some(r => r.label.startsWith('Discovery response date')));
      return <article className="brief-row" key={matter.id}>
        <button type="button" className="brief-line" onKeyDown={moveInBrief}
          onClick={() => { setSelected(expanded?'':matter.id); setNotice(''); }}
          aria-expanded={expanded} aria-controls={expanded ? 'brief-detail-'+matter.id : undefined}>
          <span className="brief-timing" data-tone={indicator.tone}>
            <b>{indicator.label}</b>
            {primary?.day && !pinned && <small><time dateTime={primary.day}>{fmt(primary.day)}</time></small>}
          </span>
          <span className="brief-client">
            <b>{matter.client}</b>
            <small>{matter.stage}{title && ' · ' + title}{matter.owner && ' · ' + matter.owner}</small>
          </span>
          <span className="brief-reason">
            {datedTask && datedTask!==primary && !pinned && datedTask.day!==today &&
              <small className="brief-commitment">Open task · {datedTask.label} · {fmt(datedTask.day)}</small>}
            <b>{pinned ? 'Updated · outside this filter' : primary?.label || (schedule.length ? 'Today’s schedule' : 'No current flag')}</b>
            {schedule.map(item => <small className="brief-schedule" key={item.key}>
              <strong>{item.kind === 'Task' ? 'Task due today' : 'Event today'}{item.time && ' ' + item.time}</strong>
              {!((item.kind === 'Task' && primary?.lane === 'promises' && primary.day === today && primary.label === item.label && !pinned) || (primary?.eventId && item.key==='event-'+primary.eventId))
                && ' · ' + (shortTitle(item.label, matter.client) || item.label)}
            </small>)}
            {showDiscovery && <small className="brief-discovery">Recorded discovery response date · <time dateTime={discovery}>{fmt(discovery)}</time></small>}
            {inbound && <small className="brief-unanswered"><strong>{inbound.label} · {fmt(inbound.day)}</strong> · Check history first</small>}
            {!inbound && row.unansweredSince && !pinned && primary?.reminder !== 'Return client call' &&
              <small className="brief-unanswered">Last attempt · {fmt(row.unansweredSince)}</small>}
            {extra > 0 && !pinned && <small>+{extra} more {extra === 1 ? 'item' : 'items'}</small>}
          </span>
          <span className="brief-contact" data-due={!!overdueContact}>
            {knownContact ? <><b>{row.nextContact ? overdueContact ? 'Check-in due' : 'Next check-in · 14 days' : 'Last conversation'}</b>
              <small><time dateTime={knownContact}>{fmt(knownContact)}</time></small></>
              : row.history.attempted ? <><b>Last attempt</b><small>{fmt(row.history.attempted)}</small></>
              : <span>Unconfirmed</span>}
          </span>
          <span className="brief-action">{expanded?'Close':'Review'}<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></span>
        </button>
        {call && !inbound && !requiresContactReview(matter,activity,today) && <a className="brief-call" href={'tel:' + call.number}
          aria-label={'Call ' + matter.client + ' at ' + call.phone} title={'Call ' + call.phone}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            <path d="M5 3h3l2 5-2 2a15 15 0 0 0 6 6l2-2 5 2v3c0 1.3-1 2.2-2.3 2C10.6 20 4 13.4 3 5.3 2.8 4 3.7 3 5 3Z"/>
          </svg>
        </a>}
        {expanded && <Actions row={row} onTask={onTask} inbound={inbound} initial={primary?.lane === 'promises' ? undefined : primary?.reminder} today={today} open={open} notify={setNotice}/>}
      </article>;
    })}
    {!shown.length && <p className="brief-empty">{query ? 'No matching matters in this view.' : 'No open matters match this filter. Check the task list and calendar separately.'}</p>}
    <div className="brief-foot">
      {filtered.length>limit && <button type="button" onClick={()=>setLimit(n=>n+12)}>Show more ({filtered.length-limit})</button>}
      <details><summary>How the reminders work</summary>
        <p>Use the up and down arrows on a matter row to move through the list. Press Enter to open or close the row. Timing refers to the item shown, not every date on the matter.</p>
        <p>Only dated conversation entries count as client contact. Older notes, attempts and carrier calls do not establish a conversation. The 14-day cadence is an internal target. Carrier review starts 14 days after the last recorded update, representation letter or signing. Review new evidence before deciding whether to send anything.</p>
        <p>First offers stay visible until settlement or payment is recorded. Verify the latest offer and any expiration independently. Dates come from saved entries. Check the official calendar for every deadline. Closed and archived matters are excluded here.</p>
      </details>
    </div>
    </>}
  </section>;
}
