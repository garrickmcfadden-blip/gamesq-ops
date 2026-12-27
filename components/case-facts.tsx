import { localDay } from '@/lib/calendar-day';
import type { Matter } from '@/lib/types';

const calendarDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

function FieldValue({ value }: { value?: string }) {
  return value?.trim() ? <bdi>{value}</bdi> : <span className="case-facts-empty">Not recorded</span>;
}

function FileDate({ value }: { value: string }) {
  // These are recorded calendar days. Keep the original day in every time zone.
  if (!localDay(value)) return <FieldValue value={value}/>;
  const day = value.slice(0, 10);
  return <time dateTime={day}>{calendarDate.format(new Date(day + 'T00:00:00Z'))}</time>;
}

export function CaseFacts({ matter, activityInHandoff }: { matter: Matter; activityInHandoff: boolean }) {
  const hasAdjuster = Boolean(matter.adjusterName?.trim() || matter.adjusterPhone?.trim());
  return <section className="workspace-case-snapshot case-facts" aria-label="Case facts">
    <dl className="case-facts-key">
      <div className="case-facts-claim">
        <dt>
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor"
            strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
            <path d="M4 2h8l4 4v12H4zM12 2v5h4M7 10h6M7 13h4"/>
          </svg>
          Claim number
        </dt>
        <dd><FieldValue value={matter.claimNumber}/></dd>
      </div>
      <div><dt>Crash date</dt><dd><FileDate value={matter.incidentDate}/></dd></div>
      <div><dt>Recorded statute</dt><dd><FileDate value={matter.statute}/></dd></div>
    </dl>
    <dl className="case-facts-context" data-adjuster-only={activityInHandoff}>
      <div>
        <dt>{hasAdjuster ? 'Adjuster' : 'Adjuster & phone'}</dt>
        <dd><FieldValue value={matter.adjusterName}/></dd>
      </div>
      {hasAdjuster && <div><dt>Adjuster phone</dt><dd><FieldValue value={matter.adjusterPhone}/></dd></div>}
      {!activityInHandoff && <div><dt>Last activity</dt><dd><FieldValue value={matter.lastActivity}/></dd></div>}
    </dl>
  </section>;
}
