'use client';

import { useMemo, useRef, useState } from 'react';
import { useMissionControl } from '@/lib/store';
import type { Matter } from '@/lib/types';
import { buildMatterHistory, dateFilters, filterHistory, historyDate, historyTypes, type DateFilter, type TypeFilter } from '@/lib/matter-history';
import { useLocalDay } from './daily-brief';

type Props = { matter: Matter; onFollowUp: (id: string) => void };
const pageSize = 10;

export function MatterHistory({ matter, onFollowUp }: Props) {
  // A new selection must not inherit another client's search terms or filters.
  return <HistoryList key={matter.id} matter={matter} onFollowUp={onFollowUp} />;
}

function HistoryList({ matter, onFollowUp }: Props) {
  const { activity, tasks, events, milestones } = useMissionControl();
  const today = useLocalDay();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<TypeFilter>('All types');
  const [range, setRange] = useState<DateFilter>('All dates');
  const [limit, setLimit] = useState(pageSize);
  const search = useRef<HTMLInputElement>(null);
  const entries = useMemo(() => buildMatterHistory(matter, { activity, tasks, events, milestones }),
    [matter, activity, tasks, events, milestones]);
  const { visible, counts } = useMemo(() => filterHistory(entries, today, query, type, range),
    [entries, today, query, type, range]);
  const shown = visible.slice(0, limit);
  const filtered = query || type !== 'All types' || range !== 'All dates';
  function clear() {
    setQuery('');
    setRange('All dates');
    setType('All types');
    setLimit(pageSize);
    search.current?.focus();
  }

  return (
    <section className="matter-history" aria-label="Matter history">
      <div className="history-search">
        <label>
          <svg aria-hidden="true" width="17" height="17" fill="none" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.7">
            <circle cx="8.5" cy="8.5" r="6"/><path d="m13 13 5 5"/>
          </svg>
          <input type="search" ref={search} autoComplete="off" placeholder="Search history" aria-label="Search matter history"
            value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} />
        </label>
        <select aria-label="Filter history by type" value={type} onChange={event => {
          setType(event.target.value as TypeFilter);
          setLimit(pageSize);
        }}>
          {['All types', 'Communications', ...historyTypes].map(name => <option key={name}>{name}</option>)}
        </select>
      </div>
      <div className="history-ranges" role="group" aria-label="Filter history by date">
        {dateFilters.map((name, index) => <button type="button" key={name} aria-pressed={range === name}
          onClick={() => { setRange(name); setLimit(pageSize); }}>
          {name} <span>{counts[index]}</span>
        </button>)}
      </div>
      <div className="history-count">
        <span role="status">{visible.length ? `Showing ${shown.length} of ${visible.length} ${visible.length === 1 ? 'entry' : 'entries'}` : 'No matching entries'}</span>
        {filtered && <button type="button" onClick={clear}>Clear filters</button>}
      </div>
      <ol className="history-log">
        {shown.map((entry, index) => {
          const { day } = entry;
          const date = historyDate(day);
          return (
            <li key={entry.id}>
              {(!index || day !== shown[index - 1].day) && (
                <h4>
                  {day && day > today && <span>Future · </span>}
                  {day === today && <span>Today · </span>}
                  {day ? <time dateTime={day}>{date}</time> : date}
                </h4>
              )}
              <div className="history-row">
                <div className="history-meta"><strong>{entry.label}</strong><span>{entry.timing}</span></div>
                <p>{entry.summary}</p>
                {entry.detail && <small>{entry.detail}</small>}
                <button type="button" className="history-task" onClick={() => onFollowUp(matter.id)}
                  aria-label={`Add task for ${matter.client} from ${entry.label}, ${date}, ${entry.summary.slice(0, 75)}`}>
                  <span aria-hidden="true">+</span> Add task
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      {visible.length > shown.length && (
        <button type="button" className="history-more" onClick={() => setLimit(limit + pageSize)}>
          Show {Math.min(pageSize, visible.length - shown.length)} more
        </button>
      )}
    </section>
  );
}
