import { dayGap } from './calendar-day';
import { isRecordId } from './create-verified';
import type { FileReview } from './file-check';
import { checkProgress, type CheckSession, type ReviewFacts } from './file-review';
import { isOpenMatter } from './open-matter';

// Optional same-tab navigation aid. Access still comes from the signed-in workspace.
// Nothing in a bookmark authorizes a read, makes a case edit or serves as a review log.
export const REVIEW_BOOKMARK_KEY = 'mission-control.review-bookmark.v1';
const limit = 1000;
const maxLength = 144 * 1024;
const hash = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
type Slot = [string, string]; // file fingerprint and either a disposition or a facts fingerprint

function fingerprint(viewerId: string, firmDay: string, salt: string) {
  if (!isRecordId(viewerId) || dayGap(firmDay, firmDay) !== 0) throw Error('Check review account and date.');
  return async (kind: 'file' | 'facts' | 'list', ...fields: unknown[]) => {
    const text = JSON.stringify([REVIEW_BOOKMARK_KEY, salt, viewerId, firmDay, kind, ...fields]);
    const result = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(result), n => n.toString(16).padStart(2, '0')).join('');
  };
}

export async function saveReviewBookmark(session: CheckSession, viewerId: string, firmDay: string): Promise<string> {
  const { ids, current, reviewed, deferred } = session;
  const members = new Set(ids);
  if (!ids.length || ids.length > limit || ids.length !== members.size ||
    ids.some((id, i) => !isRecordId(id) && id !== 'unavailable-' + i) ||
    (current !== undefined && !members.has(current)) ||
    [...reviewed.keys()].some(id => !members.has(id) || deferred.has(id)) ||
    [...deferred].some(id => !members.has(id))) throw Error('Check the review list.');

  const salt = crypto.randomUUID().replace(/-/g, '');
  const digest = fingerprint(viewerId, firmDay, salt);
  const cursor = current === undefined ? -1 : ids.indexOf(current);
  const slots = await Promise.all(ids.map(async (id): Promise<Slot> => {
    const facts = reviewed.get(id);
    const mark = facts ? await digest('facts', id, facts) : deferred.has(id) ? 'aside' : 'pending';
    return [await digest('file', id), mark];
  }));
  const check = await digest('list', cursor, slots);
  return JSON.stringify([1, salt, cursor, slots, check]);
}

// A changed row must stay visibly due for another check. No real review identity
// can equal an empty string because reviewFacts always encodes it as a JSON array.
const changed: ReviewFacts = { identity: '', stage: '', contact: '', plan: '', calendar: '' };

export async function restoreReviewBookmark(raw: string, files: FileReview[], viewerId: string, firmDay: string): Promise<CheckSession | undefined> {
  try {
    if (typeof raw !== 'string' || raw.length > maxLength) return;
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value.length !== 5) return;
    const [version, salt, cursor, slots, check] = value;
    if (version !== 1 || typeof salt !== 'string' || !/^[0-9a-f]{32}$/.test(salt) || !hash(check) ||
      !Array.isArray(slots) || !slots.length || slots.length > limit ||
      !Number.isInteger(cursor) || cursor < -1 || cursor >= slots.length ||
      slots.some(s => !Array.isArray(s) || s.length !== 2 || !hash(s[0]) ||
        (s[1] !== 'aside' && s[1] !== 'pending' && !hash(s[1]))) ||
      new Set(slots.map(s => s[0])).size !== slots.length) return;
    const digest = fingerprint(viewerId, firmDay, salt);
    if (await digest('list', cursor, slots) !== check) return;

    // Only match currently open files. Keep a neutral slot if access or status changed.
    const open = new Map<string, FileReview>();
    for (let i = 0; i < files.length; i += 64) {
      await Promise.all(files.slice(i, i + 64).map(async file => {
        const { matter } = file.row;
        if (!isOpenMatter(matter)) return;
        if (!isRecordId(matter.id)) throw Error('Check file ID.');
        const key = await digest('file', matter.id);
        if (open.has(key)) throw Error('Ambiguous file ID.');
        open.set(key, file);
      }));
    }
    const reviewed = new Map<string, ReviewFacts>();
    const deferred = new Set<string>();
    const ids = await Promise.all(slots.map(async ([key, mark]: Slot, i: number) => {
      const file = open.get(key);
      if (!file) return 'unavailable-' + i;
      const id = file.row.matter.id;
      if (mark === 'aside') deferred.add(id);
      else if (mark !== 'pending') {
        const { facts } = checkProgress(file);
        const matches = facts && await digest('facts', id, facts) === mark;
        reviewed.set(id, matches ? facts : changed);
      }
      return id;
    }));
    return { ids, current: ids[cursor], label: 'Saved review', reviewed, deferred, paused: true };
  } catch {
    return;
  }
}
