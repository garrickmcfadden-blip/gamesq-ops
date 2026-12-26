'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMissionControl } from '@/lib/store';
import { localDay } from '@/lib/calendar-day';
import { buildBrief, reminders, touchLabels, type BriefRow, type Reminder, type TouchKind } from '@/lib/daily-brief';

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

const lanes = [
  ['attention', 'Needs attention'], ['contact', 'Client calls'],
  ['review', 'Attorney review'], ['promises', 'My dated tasks'], ['all', 'All open'],
] as const;
type Lane = typeof lanes[number][0];
const matches = (r: BriefRow, lane: Lane, today: string) =>
  lane === 'all' || r.reasons.some(reason => lane === 'attention'
    ? reason.lane !== 'promises' || (!!reason.day && reason.day <= today)
    : reason.lane === lane);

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

function Actions({ row, lane, today, open, notify }: {
  lane: Lane;
  row: BriefRow;
  today: string;
  open: (id: string) => void;
  notify: (message: string) => void;
}) {
  const { taskSaves, createTask, recordTouch, touchState, contacts } = useMissionControl();
  const { matter, history } = row;
  const [kind, setKind] = useState<TouchKind | ''>('');
  const [date, setDate] = useState(today);
  const [due, setDue] = useState('');
  const [reminder, setReminder] = useState<Reminder>(() =>
    row.reasons.find(r => r.lane === lane)?.reminder ??
    row.reasons.find(r => r.lane !== 'promises')?.reminder ?? 'Client check-in');
  const pending = taskSaves.busy || touchState === 'saving';
  const duplicate = !!kind && !!history[kind] && history[kind]! >= date;
  const existing = row.tasks.find(t => t.title.toLowerCase() === reminder.toLowerCase() && localDay(t.due) === due);
  const savingBlocked = pending || !taskSaves.ready || taskSaves.creation !== 'idle' || taskSaves.recovery.length >= 32;
  const clientContacts = contacts.filter(c => c.matterId === matter.id && c.role === 'client');
  const phone = clientContacts.length === 1 ? clientContacts[0].phone?.trim() : undefined;
  const number = phone?.replace(/[\s().-]/g, '');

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

  return <div className="brief-expanded">
    <div className="brief-answer">
      <p className="brief-kicker">{matter.stage} · Garrick</p>
      <p className="brief-prompt">{row.prompt}</p>
      <p><b>Next action</b> {matter.nextAction || 'Verify the next step.'}</p>
      {matter.blocker && <p><b>Waiting on</b> {matter.blocker}</p>}
      <details className="brief-consider">
        <summary>Questions for this stage</summary>
        {reviewQuestions[matter.stage]?.map(question => <p key={question}>{question}</p>)}
      </details>
      <div className="brief-links">
        <button type="button" onClick={() => open(matter.id)}>Open matter ↗</button>
        {phone && number && /^\+?\d{7,15}$/.test(number) && <a href={'tel:' + number}>{phone}</a>}
      </div>
    </div>
    <div className="brief-detail">
      <dl>
        <div><dt>Last conversation</dt><dd>{fmt(history.reached)}</dd></div>
        <div><dt>Last attempt</dt><dd>{fmt(history.attempted)}</dd></div>
        <div><dt>Carrier update</dt><dd>{fmt(row.carrier)}</dd></div>
      </dl>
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

export function DailyBrief({ today, open, flags, dueToday }: {
  today: string;
  open: (id: string) => void;
  flags: number;
  dueToday: number;
}) {
  const { matters, milestones, activity, tasks, thresholds, touchState } = useMissionControl();
  const [lane, setLane] = useState<Lane>('attention');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(6);
  const [selected, setSelected] = useState('');
  const [notice, setNotice] = useState('');
  const rows = useMemo(() => buildBrief(matters,milestones,activity,tasks,today,thresholds.demandWithoutOfferDays),
    [matters,milestones,activity,tasks,today,thresholds.demandWithoutOfferDays]);
  const filtered = rows.filter(r => matches(r, lane, today) && (r.matter.client + ' ' + r.matter.title).toLowerCase().includes(query.trim().toLowerCase()));
  const shown = filtered.slice(0, limit);
  const current = rows.find(r => r.matter.id === selected);
  // Keep the active record in place while its newly saved activity changes filters.
  if (current && !shown.includes(current)) shown.unshift(current);
  const reset = () => { setLimit(6); setSelected(''); setNotice(''); };
  return <section aria-labelledby="brief-heading" className="daily-brief">
    <div className="brief-top">
      <div><p className="brief-kicker">Garrick’s brief &nbsp; / &nbsp; {fmt(today)}</p>
      <h2 id="brief-heading">Who needs you today?</h2></div>
      <a href="#team-queue"><strong>{flags} high priority · {dueToday} due today</strong><br/>Go to tasks &amp; deadlines ↓</a>
    </div>
    <div className="brief-tabs" role="group" aria-label="Filter by follow-up">
      {lanes.map(([id,title]) => <button key={id} type="button" aria-pressed={lane===id} onClick={() => { reset();setLane(id);setQuery(''); }}>
        {title} <strong>{rows.filter(r=>matches(r, id, today)).length}</strong>
      </button>)}
    </div>
    <div className="brief-tools">
      <p>{lane==='all' ? 'All open matters, including those with no current flag.' :
        lane==='promises' ? 'Matters with dated tasks assigned to you, including future dates.' :
        lane==='contact' ? 'Confirm first contact or verify the last conversation. Check in every 14 days.' :
        lane==='review' ? 'Verify offers, calendar dates, records, bills and carrier follow-up.' :
        'One row per open matter. Due commitments and recorded offers come first.'}</p>
      <input type="search" value={query} placeholder="Find a client or matter" aria-label="Search brief" onChange={e => {reset();setQuery(e.target.value);}}/>
    </div>
    <div role="status">{notice && <p className="brief-notice">{notice}</p>}</div>
    {touchState==='unconfirmed' && <p className="brief-alert" role="alert">Activity save unconfirmed. Reload and check the activity log before logging again.</p>}
    {shown.map(row => {
      const {matter, reasons} = row;
      const expanded = selected===matter.id;
      const relevant = reasons.filter(r => lane==='attention'||lane==='all'||r.lane===lane);
      const primary = relevant[0] || reasons[0];
      const pinned = !filtered.includes(row);
      return <article className="brief-row" key={matter.id}>
        <button type="button" className="brief-line" onClick={() => {setSelected(expanded?'':matter.id);setNotice('');}} aria-expanded={expanded}>
          <span className="brief-client"><b>{matter.client}</b><small>{matter.stage} · {matter.title}</small></span>
          <span className="brief-reason">
            <b>{pinned ? 'Updated · outside this filter' : primary?.label || 'No current flag'}</b>
            <small>{primary?.day && !pinned ? fmt(primary.day) + ' · ' : ''}{row.nextContact ? (row.nextContact <= today ? 'Check-in due ' : 'Next check-in ') + fmt(row.nextContact) : row.history.reached ? 'Last conversation ' + fmt(row.history.reached) : 'Conversation date unconfirmed'}
            {reasons.length > 1 && !pinned ? ' · +' + (reasons.length - 1) + ' more' : ''}</small>
          </span>
          <span className="brief-action">{expanded?'Close −':'Review +'}</span>
        </button>
        {expanded && <Actions row={row} lane={lane} today={today} open={open} notify={setNotice}/>}
      </article>;
    })}
    {!shown.length && <p className="brief-empty">{query ? 'No matching matters in this view.' : 'No open matters match this filter. Check the task list and calendar separately.'}</p>}
    <div className="brief-foot">
      {filtered.length>limit && <button type="button" onClick={()=>setLimit(n=>n+12)}>Show more ({filtered.length-limit})</button>}
      <details><summary>How the reminders work</summary>
        <p>Only dated conversation entries count as client contact. Older notes, attempts and carrier calls do not establish a conversation. The 14-day cadence is an internal target. Carrier review starts 14 days after the last recorded update, representation letter or signing. Review new evidence before deciding whether to send anything.</p>
        <p>First offers stay visible until settlement or payment is recorded. Verify the latest offer and any expiration independently. Dates come from saved entries. Check the official calendar for every deadline. Closed and archived matters are excluded here.</p>
      </details>
    </div>
  </section>;
}
