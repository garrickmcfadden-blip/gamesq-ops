'use client';

import { useMemo, useState } from 'react';
import { localDay } from '@/lib/calendar-day';
import { buildContactTimeline, type ContactMetric } from '@/lib/contact-timeline';
import { historyDate } from '@/lib/matter-history';
import { isOpenMatter } from '@/lib/open-matter';
import { useMissionControl } from '@/lib/store';
import type { ActivityItem, Matter } from '@/lib/types';

const metrics: [ContactMetric, string][] = [
  ['reached', 'Client conversation'],
  ['attempted', 'Client attempt'],
  ['clientInbound', 'Incoming from client'],
  ['sent', 'Carrier update'],
];

function LogSource({ source }: { source: ActivityItem }) {
  const day = localDay(source.createdAt);
  const stamp = source.createdAt?.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
  const time = day && stamp.length > 10 && new Date(stamp).toLocaleTimeString('en-US',
    { hour: 'numeric', minute: '2-digit' });
  return <details className="contact-source">
    <summary>Source entry</summary>
    <div>
      <p>{day ? <>Logged <time dateTime={day}>{historyDate(day)}{time && ' · ' + time}</time></> : 'Log date unknown'}</p>
      <blockquote>{source.summary}</blockquote>
    </div>
  </details>;
}

type Props = { matter: Matter; today: string; onFollowUp: (matterId: string) => void };

export function ContactTimeline({ matter, today, onFollowUp }: Props) {
  const { selectedMatterId, activity } = useMissionControl();
  const timeline = useMemo(() => buildContactTimeline(activity, matter.id, today), [activity, matter.id, today]);
  const [choice, setChoice] = useState<{ id: string; day: string }>();
  if (!matter.id || matter.id !== selectedMatterId) return null;
  const { days, latest, review, valid } = timeline;
  const selectedDay = choice?.id === matter.id ? choice.day : latest.reached;
  const current = days.find(group => group.day === selectedDay) ?? days[0];
  const choose = (day: string) => setChoice({ id: matter.id, day });
  const client = matter.client || matter.title;
  return <section className="contact-timeline" aria-label="Contact timeline" id="contact-timeline" tabIndex={-1}>
    <header>
      <div>
        <h4>Contact timeline</h4>
        <p>Reported dates for {client}</p>
      </div>
      {isOpenMatter(matter) && <button type="button" className="contact-followup"
        onClick={() => onFollowUp(matter.id)} aria-label={'Set follow-up task for ' + client}>+ Follow-up task</button>}
    </header>
    {!valid ? <p role="alert">Check the current date before reviewing contacts.</p> : <>
      <div className="contact-metrics" role="group" aria-label="Latest reported dates">
        {metrics.map(([key, label]) => {
          const day = latest[key];
          return <button type="button" key={key} disabled={!day} data-kind={key}
            aria-pressed={!!day && current?.day === day} onClick={() => day && choose(day)}>
            <span>{label}</span>
            {day ? <time dateTime={day}>{historyDate(day)}</time> : <span>Unconfirmed</span>}
          </button>;
        })}
      </div>
      {current && <div className="contact-report" key={current.day}>
        <div className="contact-day">
          <h5>Entries for <time dateTime={current.day}>{historyDate(current.day)}</time></h5>
          {days.length > 1 && <select aria-label="Choose a reported contact date" value={current.day}
            onChange={event => choose(event.target.value)}>
            {days.map(group => <option key={group.day} value={group.day}>{historyDate(group.day)}</option>)}
          </select>}
        </div>
        {current.warning && <p className="contact-warning">{current.warning}</p>}
        <ul aria-label="Entries on the reported date">
          {current.entries.map(entry => <li key={entry.source.id}>
            <div>
              <strong>{entry.label}</strong>
              {!entry.outcome && <span>{entry.party || 'Party unconfirmed'}</span>}
              {entry.detail && <p>{entry.detail}</p>}
            </div>
            <LogSource source={entry.source} />
          </li>)}
        </ul>
      </div>}
      {!current && <p>No dated contact entries to show.</p>}
      {review.length > 0 && <details className="contact-review">
        <summary>Check {review.length} {review.length === 1 ? 'entry' : 'entries'} excluded from the dates above</summary>
        <ul>{review.map(({ source, reason }) => <li key={source.id}>
          <div>{reason}</div><LogSource source={source} />
        </li>)}</ul>
      </details>}
      <p className="contact-help">Only a recorded conversation counts as completed. Check the original entries for promises before assigning follow-up.</p>
    </>}
  </section>;
}
