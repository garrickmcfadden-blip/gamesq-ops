import { localDay } from './calendar-day';
import { claimKey, nameKey } from './intake-matches';
import { isOpenMatter } from './open-matter';
import type { Matter } from './types';

export type IdentityCheck = {
  matter: Matter;
  fileRef: string;
  open: boolean;
  day?: string;
  missing: string[];
  byName: number;
  byClaim: number;
  overlap: number;
  openOverlap: number;
};

export type IdentityPeer = Pick<IdentityCheck,'matter'|'fileRef'|'open'|'day'> & {
  byName: boolean;
  byClaim: boolean;
  crash: 'same' | 'different' | 'unknown';
};

// Use intake's exact matching rules after setting aside obvious placeholders.
// Preserve the original spelling and punctuation for comparison on screen.
const placeholders = new Set([
  'unknown','pending','tbd','tba','none','notavailable','notapplicable',
  'notrecorded','notprovided','notyetassigned','tobedetermined','unconfirmed',
]);
export function identityName(client?: string) {
  const name = client?.trim() || '';
  const normalized = name.normalize('NFKC').toLowerCase();
  // "Na" can be a person's name. Require the explicit placeholder punctuation.
  return !nameKey(name) || placeholders.has(claimKey(name)) || /^n\s*[./]\s*a\.?$/.test(normalized) ? '' : name;
}
export function identityClaim(claimNumber?: string) {
  const value = claimNumber?.trim() || '';
  const key = claimKey(value);
  return !key || key === 'na' || placeholders.has(key) ? '' : value;
}

function crashDay(value?: string) {
  // Incident dates are entered calendar days. Validate the entire input first.
  return value && localDay(value) && value >= '0001-01-01' ? value.slice(0,10) : undefined;
}
const formatter = new Intl.DateTimeFormat('en-US', { month:'short', day:'numeric', year:'numeric', timeZone:'UTC' });
export function prettyCrash(incidentDate?: string) {
  const day = crashDay(incidentDate);
  return day ? formatter.format(new Date(day+'T12:00:00Z')) : 'Date unknown';
}

export function identityLabel(matter: Matter, check?: IdentityCheck) {
  const client = identityName(matter.client);
  const claim = identityClaim(matter.claimNumber);
  const title = matter.title?.trim();
  return [client || 'Name missing', prettyCrash(matter.incidentDate), claim ? 'Claim '+claim : 'Claim missing',
    check?.matter.id === matter.id && 'File '+check.fileRef,
    title && title !== client && title !== claim && title].filter(Boolean).join(' · ');
}

// In a task row the client and task title are already adjacent.
export function taskFileDetails(check?:IdentityCheck) {
  if (!check?.overlap) return '';
  const claim=identityClaim(check.matter.claimNumber);
  return ['Crash '+(check.day ? prettyCrash(check.day) : 'date unknown'),
    claim ? 'Claim '+claim : 'Claim missing', 'File '+check.fileRef].join(' · ');
}

// These display references are derived from IDs only. Use full matter IDs
// for every route and write. Extend colliding suffixes independent of order.
function fileReferences(ids: Iterable<string>) {
  const refs = new Map<string,string>();
  const pending = new Map<string,string[]>();
  for (const id of ids) {
    const suffix = id.toUpperCase().slice(-6);
    const group = pending.get(suffix) ?? [];
    group.push(id);
    pending.set(suffix,group);
  }
  for (const [suffix,group] of pending) {
    if (group.length === 1) { refs.set(group[0],suffix); continue; }
    const width=[8,10,12].find(n=>new Set(group.map(id=>id.toUpperCase().slice(-n))).size===group.length);
    if (width) {
      for (const id of group) refs.set(id,id.toUpperCase().slice(-width));
    } else {
      // Keep a stable order without exposing the rest of any ID.
      group.sort().forEach((id,i)=>refs.set(id,suffix+'·'+(i+1)));
    }
  }
  return refs;
}

type Counts = { all:number; open:number };
function count(groups: Map<string,Counts>, key:string, open:boolean) {
  if (!key) return;
  const group = groups.get(key) ?? {all:0,open:0};
  group.all++;
  if (open) group.open++;
  groups.set(key,group);
  return group;
}

export function identityIndex(matters: readonly Matter[]): Map<string,IdentityCheck> {
  const unique = new Map(matters.filter(m=>m.id?.trim()).map(m=>[m.id,m]));
  const refs = fileReferences(unique.keys());
  const names = new Map<string,Counts>(), claims = new Map<string,Counts>(), both = new Map<string,Counts>();
  const rows = Array.from(unique.values(),matter=>{
    const name = nameKey(identityName(matter.client));
    const claim = claimKey(identityClaim(matter.claimNumber));
    const day = crashDay(matter.incidentDate);
    const open = isOpenMatter(matter);
    const missing = [];
    if (!name) missing.push('client name');
    if (!day) missing.push('crash date');
    if (!claim) missing.push('claim number');
    return {matter,open,day,missing,
      names:count(names,name,open),claims:count(claims,claim,open),
      both:count(both,name && claim ? JSON.stringify([name,claim]) : '',open)};
  });
  // Count the union using the intersection once. No pair lists are built
  // for directory rows. Only an explicit comparison needs the peer details.
  const index = new Map<string,IdentityCheck>();
  for (const row of rows) {
    const { matter,open,day,missing }=row;
    const byName = row.names ? row.names.all-1 : 0;
    const byClaim = row.claims ? row.claims.all-1 : 0;
    const overlap = byName + byClaim - (row.both ? row.both.all-1 : 0);
    const openOverlap = (row.names?.open ?? 0)+(row.claims?.open ?? 0)-(row.both?.open ?? 0)
      - Number(open && !!(row.names || row.claims));
    index.set(matter.id,{matter,open,day,missing,byName,byClaim,overlap,openOverlap,fileRef:refs.get(matter.id)!});
  }
  return index;
}

export function identityPeers(index: ReadonlyMap<string,IdentityCheck>, id: string): IdentityPeer[] {
  const current=index.get(id);
  if (!current?.overlap) return [];
  const name=nameKey(identityName(current.matter.client));
  const claim=claimKey(identityClaim(current.matter.claimNumber));
  const peers: IdentityPeer[]=[];
  for (const {matter,open,day,fileRef} of index.values()) {
    if (matter.id===id) continue;
    const byName=!!name && name===nameKey(identityName(matter.client));
    const byClaim=!!claim && claim===claimKey(identityClaim(matter.claimNumber));
    if (!byName && !byClaim) continue;
    const crash=!current.day || !day ? 'unknown' : current.day===day ? 'same' : 'different';
    peers.push({matter,open,day,fileRef,byName,byClaim,crash});
  }
  return peers.sort((a,b)=>Number(b.byClaim)-Number(a.byClaim) || Number(b.byName)-Number(a.byName) ||
    Number(b.open)-Number(a.open) || a.matter.id.localeCompare(b.matter.id));
}
