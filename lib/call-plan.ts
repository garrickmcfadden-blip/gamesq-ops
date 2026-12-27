import { localDay } from './calendar-day';
import { isOpenMatter } from './open-matter';
import type { ActivityItem, Matter, MissionControlSeed } from './types';

// These cues only choose notes to show verbatim and pause shortcut dialing.
// They never authorize contact, fill in a preference, or determine attendance.
const channel = /\b(?:call(?:s|ing)?|phone|text(?:s|ing)?|sms|e-?mail(?:s)?|voicemail|contact(?:ed)?|messages?|reach)\b/i;
const direction = /\b(?:no|not|never|don['’]t|only|after|before|between|prefer\w*|avoid|stop|hold|pause|instead|except|until|restrict\w*)\b/i;
const promise = /\b(?:promis(?:e|ed)|ask about|remember to ask|check in on)\b/i;
export const contactCue = (body: string) => channel.test(body) && direction.test(body);

// Style the original sentences in place. A note timestamp never supplies a
// promise date. Keep the separator with its sentence so the quote is lossless.
export function callNoteSections(body: string) {
  const sections: { promise: boolean; lines: { text: string; contact: boolean }[] }[] = [];
  for (const text of body.split(/(?<=[.!?]\s)|(?<=\n)/u)) {
    const contact = contactCue(text);
    const highlight = !contact && promise.test(text);
    const last = sections.at(-1);
    const line = { text, contact };
    if (last?.promise === highlight) last.lines.push(line);
    else sections.push({ promise: highlight, lines: [line] });
  }
  // A restriction may span sentences. Keep the entire caution together
  // whenever no single sentence contains both the channel and instruction.
  if (contactCue(body) && !sections.some(s => s.lines.some(line => line.contact))) {
    return [{ promise: false, lines: [{ text: body, contact: false }] }];
  }
  return sections;
}

export const preferenceLabels = {
  phone: 'Calls only',
  noText: 'No texts',
  noCalls: 'No calls',
  email: 'Email only',
  text: 'Texts only',
  hold: 'Pause all contact',
  review: 'Recheck contact instructions',
} as const;
export type Preference = keyof typeof preferenceLabels;
const prefix = 'Contact preference · ';
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
type SavedPreference = { id: string; kind: Preference; after: string; day: string; logged: number };
type Sources = Pick<MissionControlSeed, 'activity' | 'tasks' | 'waitingOn'>;

function preferenceSummary(kind: Preference, after: string, day: string) {
  return prefix + preferenceLabels[kind] + (after ? ' · After ' + after : '') + ' · Saved ' + day;
}

export function preferenceEntry(matter: Matter, kind: Preference | '', after: string, day: string) {
  if (!matter.id || !isOpenMatter(matter) || !kind || !Object.hasOwn(preferenceLabels, kind) ||
      !day || localDay(day) !== day || (after && (kind !== 'phone' || !time.test(after)))) return;
  return { matterId: matter.id, type: 'note' as const, summary: preferenceSummary(kind, after, day) };
}

function isPreference(a: ActivityItem, id: string) {
  return a.matterId === id && a.type === 'note' && !!a.id && !a.id.startsWith('activity-') && a.summary?.startsWith(prefix);
}

export function requiresContactReview(matter: Matter, activity: readonly ActivityItem[], today: string) {
  return !today || localDay(today) !== today ||
    matter.notes?.some(n => n.matterId === matter.id && contactCue(n.body)) ||
    activity.some(a => isPreference(a, matter.id));
}

function readPreference(activity: readonly ActivityItem[], matterId: string, today: string) {
  let latest: SavedPreference | undefined;
  let unclear = false;
  for (const item of activity) {
    if (!isPreference(item, matterId)) continue;
    const [, label, clock] = item.summary.split(' · ');
    const kind = (Object.keys(preferenceLabels) as Preference[]).find(k => preferenceLabels[k] === label);
    const after = clock?.startsWith('After ') ? clock.slice(6) : '';
    const day = item.summary.slice(-10);
    const loggedDay = localDay(item.createdAt);
    const logged = Date.parse(item.createdAt);
    if (!kind || !localDay(day) || day > today || !loggedDay || loggedDay > today || !Number.isFinite(logged) ||
        (after && (kind !== 'phone' || !time.test(after))) || item.summary !== preferenceSummary(kind, after, day)) {
      unclear = true;
      continue;
    }
    if (latest?.logged === logged && (latest.kind !== kind || latest.after !== after)) unclear = true;
    if (!latest || logged > latest.logged) latest = { id: item.id, kind, after, day, logged };
  }
  return { preference: unclear ? undefined : latest, unclear };
}

export function buildCallPlan(matter: Matter, { activity, tasks, waitingOn }: Sources, today: string) {
  const belongs = (item: { matterId: string }) => item.matterId === matter.id;
  const notes = matter.notes.filter(n => belongs(n) && n.id && !n.id.startsWith('note-') && n.body?.trim())
    .map(n => {
      const day = localDay(n.createdAt);
      const dated = day && day <= today;
      return { id: n.id, body: n.body, day: dated ? day : undefined, logged: dated ? Date.parse(n.createdAt!) : 0,
        contact: contactCue(n.body), promise: promise.test(n.body) };
    }).sort((a,b) => b.logged - a.logged || a.id.localeCompare(b.id));
  // Keep a promise or contact instruction in view even after newer entries.
  const selected = [...new Set([notes.find(n => n.contact), notes.find(n => n.promise), ...notes]
    .filter((note): note is typeof notes[number] => !!note))].slice(0, 3);
  const requests = waitingOn.filter(item => belongs(item) && item.subject?.trim());
  const delegated = tasks.filter(task => belongs(task) && task.status !== 'done' && task.owner?.trim().toLowerCase() === 'doug')
    .flatMap(task => {
      const day = localDay(task.due);
      return day ? [{ id: task.id, title: task.title, day }] : [];
    }).sort((a,b) => a.day.localeCompare(b.day));
  return {
    ...readPreference(activity, matter.id, today), notes: selected, otherNotes: notes.length - selected.length,
    requests, delegated, review: requiresContactReview(matter, activity, today),
  };
}
