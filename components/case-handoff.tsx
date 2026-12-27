'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CaseFacts } from './case-facts';
import { buildHandoff, type HandoffSource } from '@/lib/handoff';
import { historyDate } from '@/lib/matter-history';
import { useMissionControl } from '@/lib/store';
import type { Matter } from '@/lib/types';

type Props = {
  matter: Matter;
  today: string;
  onFollowUp: (matterId: string) => void;
  onTask: (taskId: string) => void;
  onHistory: () => void;
  onRecords: () => void;
  children?: ReactNode;
};

function SourceDialog({ source, matter, close }: { source: HandoffSource; matter: Matter; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  function dismiss() {
    ref.current?.close();
    close();
  }
  return <dialog className="handoff-dialog" aria-label="Source entry" ref={ref}
    onCancel={event => { event.preventDefault(); dismiss(); }}>
    <header>
      <div>
        <h4>{source.label}</h4>
        <p>{matter.client || matter.title}{matter.claimNumber && ' · ' + matter.claimNumber}</p>
      </div>
      <button type="button" onClick={dismiss}>Close source</button>
    </header>
    <div className="handoff-body" tabIndex={0}>
      <p><time dateTime={source.day}>{historyDate(source.day)}</time> · {source.timing}</p>
      <blockquote>{source.summary}</blockquote>
    </div>
  </dialog>;
}

function DocumentStatus({ name, status }: { name: string; status: { label: string; day?: string } }) {
  return <div>
    <dt>{name}</dt>
    <dd>{status.label}{status.day && <> · <time dateTime={status.day}>{historyDate(status.day)}</time></>}</dd>
  </div>;
}

function excerpt(text: string) {
  if (text.length <= 165) return text;
  return Array.from(text).slice(0, 162).join('') + '…';
}

export function CaseHandoff({ matter, today, onFollowUp, onTask, onHistory, onRecords, children }: Props) {
  const { selectedMatterId, activity, tasks, waitingOn, milestones, saveStatus } = useMissionControl();
  const review = useMemo(() => buildHandoff(matter, { activity, tasks, waitingOn, milestones }, today),
    [matter, activity, tasks, waitingOn, milestones, today]);
  const [selected, setSelected] = useState<{ matterId: string; sourceId: string }>();
  const opener = useRef<HTMLButtonElement | null>(null);
  if (!matter.id || selectedMatterId !== matter.id) return null;
  const { next, requests, documents, sources } = review;
  const source = selected?.matterId === matter.id ? sources.find(item => item.id === selected.sourceId) : undefined;
  const client = matter.client || matter.title;

  // last_activity is a summary field with no timestamp of its own. Keep it
  // separate from the dated sources and never use it to advance a contact date.
  const showSummary = !sources.length && Boolean(matter.lastActivity?.trim());
  return <>
    <section className="case-handoff" aria-label="Case handoff">
      <header>
        <div>
          <h4>Case handoff</h4>
          <span>{matter.stage} · Owner {review.owner}</span>
        </div>
        {review.canAdd && <button type="button" className="handoff-add"
          aria-label={'Add task for ' + client} onClick={() => onFollowUp(matter.id)}>+ Add task</button>}
      </header>
      <div className="handoff-grid">
        <div className="handoff-log">
          <div className="handoff-row">
            <h5>Recent entries</h5>
            <button type="button" onClick={onHistory}>Full history</button>
          </div>
          {sources.length ? <ol>
            {sources.map(item => <li key={item.id}>
              <button type="button" className="handoff-citation" aria-haspopup="dialog"
                aria-label={'Read ' + item.label.toLowerCase() + ' · ' + historyDate(item.day) + ' · ' + item.timing}
                onClick={event => {
                  opener.current = event.currentTarget;
                  setSelected({ matterId: matter.id, sourceId: item.id });
                }}>
                <span><b>{item.label}</b> · <time dateTime={item.day}>{historyDate(item.day)}</time> · {item.timing}</span>
                <span>{excerpt(item.summary)}</span>
              </button>
            </li>)}
          </ol> : showSummary ? <p className="handoff-summary">
            <b>Last activity · Date unknown</b>
            <span>{matter.lastActivity}</span>
          </p> : <p>No dated notes or activity to show.</p>}
          {review.otherDates > 0 && <p>Check history for entries with missing, invalid or future dates.</p>}
        </div>
        <div className="handoff-work">
          <h5>Open tasks · {next?.count ?? 0}</h5>
          {next ? <button type="button" className="handoff-task" aria-label={'Open task ' + next.task.title}
            onClick={() => onTask(next.task.id)}>
            <b>{next.task.title}</b>
            <span>{next.task.owner || 'Unassigned'} · {next.day
              ? <time dateTime={next.day}>{historyDate(next.day)}{next.time !== undefined &&
                ' · ' + new Date(next.time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time>
              : next.task.due || 'No due date'}</span>
          </button> : <p>No open task on file.</p>}
          {documents && <>
            <div className="handoff-row">
              <h5>Medical documents</h5>
              <button type="button" onClick={onRecords}>Check dates</button>
            </div>
            {saveStatus.type === 'saving' || saveStatus.type === 'error'
              ? <p role="status">Check the saved file before relying on completion dates.</p>
              : <dl>
                <DocumentStatus name="Records" status={documents.records} />
                <DocumentStatus name="Bills" status={documents.bills} />
              </dl>}
          </>}
          {!!requests.length && <div className="handoff-requests">
            <h5>Waiting on · {requests.length}</h5>
            <ul>{requests.slice(0, 2).map(request => <li key={request.id}>
              <b>{request.waitingOn || 'Party unspecified'}</b> · {request.subject || 'Request unspecified'}
              {request.next && <span>{request.next}</span>}
            </li>)}</ul>
            {requests.length > 2 && <p>See all {requests.length} requests below in Waiting On.</p>}
          </div>}
        </div>
      </div>
      {source && <SourceDialog source={source} matter={matter} close={() => {
        setSelected(undefined);
        opener.current?.focus();
      }} />}
    </section>
    {children}
    <CaseFacts matter={matter} activityInHandoff={showSummary}/>
  </>;
}
